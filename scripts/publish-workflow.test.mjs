import { readdir, readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

/** Keys directly under the top-level `on:` mapping. Blank lines and comments do
 * not end the block; only the next top-level key does. */
function triggers(workflow) {
  const lines = workflow.replaceAll("\r\n", "\n").split("\n");
  const start = lines.indexOf("on:");
  if (start < 0) return undefined;
  const keys = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!line.startsWith(" ")) break;
    const key = /^ {2}([a-z_]+):/.exec(line);
    if (key) keys.push(key[1]);
  }
  return keys;
}

// Publication must be a deliberate act, never a side effect of a push.
describe("publish workflow safeguards", () => {
  it("reads triggers past blank lines and comments", () => {
    expect(
      triggers("on:\n  workflow_dispatch:\n\n# c\n  push:\njobs:\n  x:\n"),
    ).toEqual(["workflow_dispatch", "push"]);
  });

  it("runs only by manual dispatch with an explicit confirmation", async () => {
    const workflow = await readFile(".github/workflows/publish.yml", "utf8");
    expect(triggers(workflow)).toEqual(["workflow_dispatch"]);
    expect(workflow).toContain("inputs.confirm == 'publish'");
    expect(workflow).toContain("environment: prd");
  });
});

// The packages are released together, and adapters announce their version.
describe("lockstep versions", () => {
  it("gives every package and every announced version the same number", async () => {
    const found = new Map();
    for (const dir of await readdir("packages")) {
      const manifest = `packages/${dir}/package.json`;
      found.set(manifest, JSON.parse(await readFile(manifest, "utf8")).version);
    }
    for (const file of [
      "packages/sdk/src/bridge.ts",
      "packages/adapter-vercel/src/index.ts",
      "packages/adapter-claude-code/src/bin.ts",
    ]) {
      const text = await readFile(file, "utf8");
      const announced = [
        ...text.matchAll(/version(?::| \?\?) "(\d+\.\d+\.\d+)"/g),
      ];
      expect(announced.length, file).toBeGreaterThan(0);
      for (const [, version] of announced) found.set(file, version);
    }
    expect(Object.fromEntries(found)).toEqual(
      Object.fromEntries([...found.keys()].map((key) => [key, "0.2.1"])),
    );
  });
});

// npm accepts the workflow's identity instead of a stored token.
describe("trusted publishing", () => {
  it("asks for an identity token and holds no npm token", async () => {
    const workflow = await readFile(".github/workflows/publish.yml", "utf8");
    expect(workflow).toContain("id-token: write");
    expect(workflow).not.toMatch(/NPM_TOKEN|NODE_AUTH_TOKEN/);
    // Older releases of setup-node export a placeholder token.
    expect(workflow).toContain("actions/setup-node@v7");
  });

  it("names this repository in every package, as npm requires", async () => {
    for (const dir of await readdir("packages")) {
      const { repository } = JSON.parse(
        await readFile(`packages/${dir}/package.json`, "utf8"),
      );
      expect(repository, dir).toEqual({
        type: "git",
        url: "git+https://github.com/sebamar88/Causign.git",
        directory: `packages/${dir}`,
      });
    }
  });
});
