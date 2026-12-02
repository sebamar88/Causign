// Builds an isolated consumer of this example from locally packed packages.
// usage, from the repository root: node examples/marketing-analytics/setup.mjs <empty-directory>
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
if (!process.argv[2]) throw new Error("Pass a new or empty target directory");
const target = resolve(process.argv[2]);
mkdirSync(target, { recursive: true });
if (readdirSync(target).length) throw new Error(`${target} is not empty`);

const run = (command, cwd) => {
  const result = spawnSync(command, { cwd, shell: true, stdio: "inherit" });
  if (result.status !== 0) throw new Error(`Failed: ${command}`);
};
cpSync(here, target, {
  recursive: true,
  filter: (path) =>
    !["node_modules", "dist", "results", ".budget", "setup.mjs"].includes(
      basename(path),
    ) && !/(^\.env|\.env$)/.test(basename(path)),
});
const vendor = join(target, "vendor");
mkdirSync(vendor);
run("pnpm build", root);
for (const name of [
  "protocol",
  "core",
  "sdk",
  "cli",
  "adapter-vercel",
  "runtime",
  // The CLI depends on these; without them npm would fetch published versions.
  "adapter-claude-code",
  "adapter-codex",
])
  run(`pnpm pack --pack-destination "${vendor}"`, join(root, "packages", name));
const manifest = JSON.parse(readFileSync(join(target, "package.json"), "utf8"));
manifest.overrides = {};
for (const archive of readdirSync(vendor)) {
  const name = `@causign/${/^causign-(.+)-\d+\.\d+\.\d+\.tgz$/.exec(archive)[1]}`;
  manifest.overrides[name] = `file:./vendor/${archive}`;
  if (/\/(core|sdk|cli|adapter-vercel)$/.test(name))
    manifest.dependencies[name] = `file:./vendor/${archive}`;
}
// The overrides keep npm from fetching the published 0.1.1 packages.
writeFileSync(join(target, "package.json"), JSON.stringify(manifest, null, 2));
run("npm install --no-audit --no-fund", target);
run("npm test", target);
console.log(`\nConsumer ready: ${target}\n  node harness.mjs fixture`);
