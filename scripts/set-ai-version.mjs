// CI only: make the whole workspace resolve one AI SDK version.
// usage: node scripts/set-ai-version.mjs <version or range>
//        node scripts/set-ai-version.mjs --check   (after installing)
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const version = process.argv[2];
if (!version) throw new Error("usage: set-ai-version.mjs <version> | --check");
if (version === "--check") {
  // The adapter resolves `ai` from its own folder, which can differ from the root.
  const resolved = ["package.json", "packages/adapter-vercel/package.json"].map(
    (file) =>
      createRequire(new URL(`../${file}`, import.meta.url))("ai/package.json")
        .version,
  );
  console.log(`ai: root ${resolved[0]}, adapter ${resolved[1]}`);
  if (resolved[0] !== resolved[1]) throw new Error("AI SDK versions differ");
} else
  for (const file of ["package.json", "packages/adapter-vercel/package.json"]) {
    const manifest = JSON.parse(await readFile(file, "utf8"));
    for (const key of ["dependencies", "devDependencies", "peerDependencies"])
      if (manifest[key]?.ai) manifest[key].ai = version;
    await writeFile(file, JSON.stringify(manifest, null, 2) + "\n");
  }
