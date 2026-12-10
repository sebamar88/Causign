import { appendFile, mkdir, readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

export async function planPublication(packages, exists) {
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
  const pending = [];
  for (const pkg of ordered) if (!(await exists(pkg))) pending.push(pkg);
  return pending;
}

export function requireTrustedPublishing(env) {
  if (!env.ACTIONS_ID_TOKEN_REQUEST_URL)
    throw new Error(
      "Publishing uses npm trusted publishing: run it from the GitHub workflow with id-token: write.",
    );
}

/** Lets the workflow skip publication when npm already has every version. */
export async function reportPending(env, pending) {
  if (env.GITHUB_OUTPUT)
    await appendFile(env.GITHUB_OUTPUT, `pending=${pending.length > 0}\n`);
}

async function registryHas(pkg) {
  const url = `https://registry.npmjs.org/${encodeURIComponent(pkg.name)}/${encodeURIComponent(pkg.version)}`;
  const response = await fetch(url, {
    signal: AbortSignal.timeout(30000),
    headers: { "Cache-Control": "no-cache" },
  });
  if (response.status === 404) return false;
  if (!response.ok)
    throw new Error(
      `Registry check failed for ${pkg.name}: HTTP ${response.status}`,
    );
  const value = await response.json();
  if (value.name !== pkg.name || value.version !== pkg.version)
    throw new Error(`Invalid registry response for ${pkg.name}`);
  return true;
}

const archiveDirectory = (root, pkg) =>
  join(root, pkg.name.replaceAll("/", "-"));

/** The one archive packed for exactly this package version. */
export async function archiveFor(root, pkg) {
  const directory = archiveDirectory(root, pkg);
  const archives = (await readdir(directory).catch(() => [])).filter((name) =>
    name.endsWith(".tgz"),
  );
  if (archives.length !== 1 || !archives[0].endsWith(`-${pkg.version}.tgz`))
    throw new Error(`Expected one archive for ${pkg.name}@${pkg.version}`);
  return join(directory, archives[0]);
}

function command(executable, args, cwd) {
  // On Windows pnpm is a script that only a shell can start.
  const shell = process.platform === "win32";
  const result = spawnSync(
    executable,
    shell ? args.map((arg) => `"${arg}"`) : args,
    { cwd, stdio: "inherit", shell },
  );
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${executable} exited with ${result.status}`);
}

/** A prerelease must not become what a plain install gets. */
export const distTag = (version) =>
  version.split("+")[0].includes("-") ? "next" : "latest";
async function main() {
  const root = resolve("."),
    packages = [];
  for (const dir of (await readdir(join(root, "packages"))).sort()) {
    const directory = join(root, "packages", dir);
    const pkg = JSON.parse(
      await readFile(join(directory, "package.json"), "utf8"),
    );
    if (!pkg.private) packages.push({ ...pkg, directory });
  }
  const [mode, target] = process.argv.slice(2);
  if (mode === "--pack" && target) {
    for (const pkg of packages) {
      const destination = archiveDirectory(resolve(target), pkg);
      await mkdir(destination, { recursive: true });
      command(
        "pnpm",
        ["pack", "--pack-destination", destination],
        pkg.directory,
      );
      await archiveFor(resolve(target), pkg);
    }
    return;
  }
  if (mode !== "--dry-run" && !(mode === "--publish" && target))
    throw new Error(
      "Usage: publish-packages.mjs --dry-run | --pack <directory> | --publish <directory>",
    );
  const pending = await planPublication(packages, registryHas);
  console.log(
    pending.length
      ? `Pending: ${pending.map((p) => `${p.name}@${p.version}`).join(", ")}`
      : "All package versions already published.",
  );
  if (mode === "--dry-run") return reportPending(process.env, pending);
  if (!pending.length) return;
  requireTrustedPublishing(process.env);
  // Every archive must exist before the first one becomes public.
  const archives = [];
  for (const pkg of pending)
    archives.push(await archiveFor(resolve(target), pkg));
  for (const [index, archive] of archives.entries())
    command(
      "npm",
      [
        "publish",
        archive,
        "--access",
        "public",
        "--tag",
        distTag(pending[index].version),
      ],
      root,
    );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
