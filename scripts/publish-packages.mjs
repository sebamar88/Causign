// Release policy: build once, verify the archives, publish those exact bytes,
// and never move a dist-tag backwards. See docs/npm-publishing.md.
import { createHash } from "node:crypto";
import {
  appendFile,
  mkdir,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

// Build metadata is refused: npm drops it, so the registry could not be asked
// about the version that was requested.
function parse(version) {
  const match = SEMVER.exec(version);
  if (!match) throw new Error(`Unsupported version: "${version}"`);
  return {
    core: match.slice(1, 4).map(Number),
    pre: match[4]?.split(".") ?? [],
  };
}

const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function identifierOrder(a, b) {
  const numbers = [a, b].map((id) => /^\d+$/.test(id));
  if (numbers[0] && numbers[1]) return order(Number(a), Number(b));
  if (numbers[0] !== numbers[1]) return numbers[0] ? -1 : 1;
  return order(a, b);
}

/** SemVer precedence: -1, 0 or 1. */
export function compareVersions(left, right) {
  const a = parse(left),
    b = parse(right);
  for (let i = 0; i < 3; i++)
    if (a.core[i] !== b.core[i]) return order(a.core[i], b.core[i]);
  if (!a.pre.length || !b.pre.length)
    return order(b.pre.length > 0, a.pre.length > 0);
  for (let i = 0; i < Math.min(a.pre.length, b.pre.length); i++) {
    const result = identifierOrder(a.pre[i], b.pre[i]);
    if (result) return result;
  }
  return order(a.pre.length, b.pre.length);
}

/** The dist-tag a new version gets. A prerelease never becomes `latest`. */
export function chooseTag(version, tags, { historic = false } = {}) {
  const prerelease = parse(version).pre.length > 0;
  const tag = prerelease ? "next" : "latest";
  const ahead = [tags[tag], prerelease ? tags.latest : undefined].find(
    (current) => current && compareVersions(version, current) < 0,
  );
  if (!ahead) return tag;
  if (historic) return "backport";
  throw new Error(
    `${version} is older than ${ahead}. Dispatch with historic: true to publish it without moving "latest" or "next".`,
  );
}

const archiveName = (pkg) =>
  `${pkg.name.replace("@", "").replace("/", "-")}-${pkg.version}.tgz`;
const hash = (algorithm, data, encoding = "hex") =>
  createHash(algorithm).update(data).digest(encoding);

export async function writeManifest(dir, packages, commit) {
  const entries = [];
  for (const { name, version } of packages) {
    const file = archiveName({ name, version });
    const sha256 = hash("sha256", await readFile(join(dir, file)));
    entries.push({ name, version, file, sha256 });
  }
  const text = JSON.stringify({ commit, packages: entries }, null, 2);
  await writeFile(join(dir, "manifest.json"), text);
  return hash("sha256", text);
}

/** Fails unless the directory holds exactly the packed archives of this commit. */
export async function verifyArchives(
  dir,
  packages,
  { commit, manifestSha256 } = {},
) {
  const text = await readFile(join(dir, "manifest.json"), "utf8");
  if (manifestSha256 && hash("sha256", text) !== manifestSha256)
    throw new Error("The manifest is not the one the pack job wrote");
  const manifest = JSON.parse(text);
  if (manifest.commit !== commit)
    throw new Error(
      `Archives were packed from commit ${manifest.commit}, not ${commit}`,
    );
  const expected = packages.map((p) => `${p.name}@${p.version}`).sort();
  const listed = manifest.packages.map((p) => `${p.name}@${p.version}`).sort();
  if (expected.join() !== listed.join())
    throw new Error(`Expected ${expected}, manifest lists ${listed}`);
  const files = [...packages.map(archiveName), "manifest.json"].sort();
  const found = (await readdir(dir)).sort();
  if (files.join() !== found.join())
    throw new Error(`Expected files ${files}, found ${found}`);
  for (const entry of manifest.packages) {
    if (entry.file !== archiveName(entry))
      throw new Error(`Unexpected archive name for ${entry.name}`);
    if (hash("sha256", await readFile(join(dir, entry.file))) !== entry.sha256)
      throw new Error(`${entry.file} was altered`);
  }
  return manifest;
}

/** npm's `dist.integrity` of every archive in the manifest. */
export async function digests(dir) {
  const manifest = JSON.parse(
    await readFile(join(dir, "manifest.json"), "utf8"),
  );
  const result = new Map();
  for (const { name, file } of manifest.packages)
    result.set(
      name,
      `sha512-${hash("sha512", await readFile(join(dir, file)), "base64")}`,
    );
  return result;
}

/** Only HTTP 404 means absent. Any other failure stops the release. */
export function registryClient(request = fetch) {
  async function read(name, path) {
    const response = await request(`https://registry.npmjs.org/${path}`, {
      signal: AbortSignal.timeout(30000),
      headers: { "Cache-Control": "no-cache" },
    });
    if (response.status === 404) return undefined;
    if (!response.ok)
      throw new Error(
        `Registry check failed for ${name}: HTTP ${response.status}`,
      );
    const value = await response.json();
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error(`Invalid registry response for ${name}`);
    return value;
  }
  return {
    /** Integrity of the published version, or undefined. */
    async version({ name, version }) {
      const value = await read(
        name,
        `${encodeURIComponent(name)}/${encodeURIComponent(version)}`,
      );
      if (value === undefined) return undefined;
      if (
        value.name !== name ||
        value.version !== version ||
        !value.dist?.integrity
      )
        throw new Error(`Invalid registry response for ${name}`);
      return value.dist.integrity;
    },
    async tags({ name }) {
      const path = `-/package/${encodeURIComponent(name)}/dist-tags`;
      return (await read(name, path)) ?? {};
    },
  };
}

function dependencyOrder(packages) {
  const byName = new Map(packages.map((p) => [p.name, p]));
  const visited = new Set(),
    active = new Set(),
    ordered = [];
  function visit(pkg) {
    if (active.has(pkg.name))
      throw new Error(`Workspace dependency cycle: ${pkg.name}`);
    if (visited.has(pkg.name)) return;
    active.add(pkg.name);
    for (const name of Object.keys({
      ...pkg.dependencies,
      ...pkg.optionalDependencies,
      ...pkg.peerDependencies,
    }).sort())
      if (byName.has(name)) visit(byName.get(name));
    active.delete(pkg.name);
    visited.add(pkg.name);
    ordered.push(pkg);
  }
  for (const pkg of packages) visit(pkg);
  return ordered;
}

/** What is left to publish. Throws before anything is uploaded on a conflict. */
export async function planPublication(packages, registry, integrity, options) {
  const pending = [];
  for (const pkg of dependencyOrder(packages)) {
    const published = await registry.version(pkg);
    if (published === undefined)
      pending.push({
        pkg,
        tag: chooseTag(pkg.version, await registry.tags(pkg), options),
      });
    else if (published !== integrity.get(pkg.name))
      throw new Error(
        `${pkg.name}@${pkg.version} is already published and its content differs from this build. A published version is never replaced: release a new one.`,
      );
  }
  return pending;
}

export async function publish({
  packages,
  dir,
  commit,
  manifestSha256,
  registry,
  historic,
  upload,
}) {
  await verifyArchives(dir, packages, { commit, manifestSha256 });
  const pending = await planPublication(
    packages,
    registry,
    await digests(dir),
    { historic },
  );
  for (const { pkg, tag } of pending)
    await upload(join(dir, archiveName(pkg)), tag, pkg);
  return pending;
}

/** The person dispatching names the commit and version they reviewed. */
export function authorize(env, { commit, version }, packages) {
  if (env.GITHUB_REF !== "refs/heads/main")
    throw new Error("Publication runs only from main");
  if (!/^[0-9a-f]{40}$/.test(commit ?? "") || commit !== env.GITHUB_SHA)
    throw new Error(
      `The authorized commit must be the full SHA of the dispatched head, ${env.GITHUB_SHA}`,
    );
  parse(version ?? "");
  for (const pkg of packages)
    if (pkg.version !== version)
      throw new Error(`${pkg.name} is ${pkg.version}, not ${version}`);
}

export function requireTrustedPublishing(env) {
  if (!env.ACTIONS_ID_TOKEN_REQUEST_URL)
    throw new Error(
      "Publishing uses npm trusted publishing: run it from the GitHub workflow with id-token: write.",
    );
  // Without it a replaced manifest and archives would verify against each other.
  if (!/^[0-9a-f]{64}$/.test(env.CAUSIGN_MANIFEST_SHA256 ?? ""))
    throw new Error("CAUSIGN_MANIFEST_SHA256 from the pack job is required");
}

function command(executable, args, cwd) {
  // On Windows npm and pnpm are scripts that only a shell can start. A quoted
  // bare name breaks corepack's shim, so quote only what holds a space.
  const quoted = (value) => (/\s/.test(value) ? `"${value}"` : value);
  const result =
    process.platform === "win32"
      ? spawnSync([executable, ...args].map(quoted).join(" "), {
          cwd,
          stdio: "inherit",
          shell: true,
        })
      : spawnSync(executable, args, { cwd, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${executable} exited with ${result.status}`);
}

export async function workspacePackages(root = resolve(".")) {
  const packages = [];
  for (const dir of (await readdir(join(root, "packages"))).sort()) {
    const directory = join(root, "packages", dir);
    const pkg = JSON.parse(
      await readFile(join(directory, "package.json"), "utf8"),
    );
    if (!pkg.private) packages.push({ ...pkg, directory });
  }
  return packages;
}

/** Packs every package once, with its manifest. */
export async function pack(dir, packages, commit) {
  await mkdir(dir, { recursive: true });
  for (const pkg of packages)
    command(
      process.env.CAUSIGN_PNPM ?? "pnpm",
      ["pack", "--pack-destination", dir],
      pkg.directory,
    );
  return writeManifest(dir, packages, commit);
}

export const headCommit = (env) =>
  env.GITHUB_SHA ??
  spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim();

const output = async (env, line) => {
  if (env.GITHUB_OUTPUT) await appendFile(env.GITHUB_OUTPUT, `${line}\n`);
};

const USAGE =
  "Usage: publish-packages.mjs --authorize | --pack <dir> | --plan <dir> | --publish <dir>";

async function main() {
  const env = process.env;
  const [mode, target] = process.argv.slice(2);
  const packages = await workspacePackages();
  if (mode === "--authorize")
    return authorize(
      env,
      { commit: env.CAUSIGN_COMMIT, version: env.CAUSIGN_VERSION },
      packages,
    );
  if (!target || !["--pack", "--plan", "--publish"].includes(mode))
    throw new Error(USAGE);
  const dir = resolve(target);
  const commit = headCommit(env);
  if (mode === "--pack")
    return output(env, `manifest-sha256=${await pack(dir, packages, commit)}`);
  const release = {
    packages,
    dir,
    commit,
    manifestSha256: env.CAUSIGN_MANIFEST_SHA256,
    registry: registryClient(),
    historic: env.CAUSIGN_HISTORIC === "true",
  };
  if (mode === "--publish") requireTrustedPublishing(env);
  const pending = await publish({
    ...release,
    upload: async (archive, tag, pkg) => {
      console.log(`${pkg.name}@${pkg.version} with tag ${tag}`);
      if (mode === "--publish")
        command(
          "npm",
          ["publish", archive, "--access", "public", "--tag", tag],
          resolve("."),
        );
    },
  });
  if (!pending.length) console.log("All package versions already published.");
  await output(env, `pending=${pending.length > 0}`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
