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

// Merging into main is the deliberate act; nothing else may publish.
describe("publish workflow safeguards", () => {
  it("reads triggers past blank lines and comments", () => {
    expect(
      triggers("on:\n  workflow_dispatch:\n\n# c\n  push:\njobs:\n  x:\n"),
    ).toEqual(["workflow_dispatch", "push"]);
  });

  it("runs on a push to main, or by hand to retry, and only from main", async () => {
    const workflow = (
      await readFile(".github/workflows/publish.yml", "utf8")
    ).replaceAll("\r\n", "\n");
    expect(triggers(workflow)).toEqual(["push", "workflow_dispatch"]);
    expect(workflow).toContain("push:\n    branches: [main]\n");
    expect(workflow).toContain("if: github.ref == 'refs/heads/main'");
    expect(workflow).toContain("environment: prd");
  });

  it("accepts a commit on main once, not in two workflows", async () => {
    const ci = await readFile(".github/workflows/ci.yml", "utf8");
    expect(triggers(ci)).toEqual(["pull_request", "workflow_call"]);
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
      "packages/protocol/src/version.ts",
      "packages/sdk/src/bridge.ts",
      "packages/adapter-vercel/src/index.ts",
      "packages/adapter-claude-code/src/bin.ts",
    ]) {
      const text = await readFile(file, "utf8");
      const announced = [
        ...text.matchAll(
          /[Vv]ersion(?::| \?\?| =) "(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)"/g,
        ),
      ];
      expect(announced.length, file).toBeGreaterThan(0);
      for (const [, version] of announced) found.set(file, version);
    }
    expect(Object.fromEntries(found)).toEqual(
      Object.fromEntries([...found.keys()].map((key) => [key, "0.2.2"])),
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
    expect(workflow).toMatch(/actions\/setup-node@[0-9a-f]{40} # v7/);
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

/** The text of each job, keyed by its id. */
function jobs(workflow) {
  const body = workflow.replaceAll("\r\n", "\n").split("\njobs:\n")[1];
  const parts = body.split(/^ {2}([a-z][a-z-]*):\n/m).slice(1);
  const found = {};
  for (let i = 0; i < parts.length; i += 2) found[parts[i]] = parts[i + 1];
  return found;
}
const read = (name) => readFile(`.github/workflows/${name}.yml`, "utf8");

describe("release gate", () => {
  it("publishes only after the whole acceptance workflow passed", async () => {
    const { acceptance, pack, publish } = jobs(await read("publish"));
    expect(acceptance).toContain("uses: ./.github/workflows/ci.yml");
    expect(pack).toContain("needs: acceptance");
    expect(publish).toContain("needs: pack");
    // Without a pending version there is nothing to publish.
    expect(publish).toContain("if: needs.pack.outputs.pending == 'true'");
    // A condition such as always() would let a failed dependency through.
    expect(pack + publish).not.toMatch(/always\(\)|failure\(\)|cancelled\(\)/);
    expect(await read("ci")).toContain("workflow_call:");
  });

  it("gives publishing rights only to a job that installs nothing", async () => {
    const workflow = await read("publish");
    const { publish, ...others } = jobs(workflow);
    expect(publish).toContain("id-token: write");
    expect(publish).toContain("environment: prd");
    expect(publish).not.toMatch(/pnpm|npm (ci|install)/);
    expect(workflow.split(/\r?\njobs:\r?\n/)[0]).not.toContain("id-token");
    expect(Object.values(others).join()).not.toContain("id-token");
  });

  it("pins every external action to a commit", async () => {
    for (const name of ["ci", "publish"]) {
      const uses = [...(await read(name)).matchAll(/uses: (\S+)/g)];
      for (const [, action] of uses)
        if (!action.startsWith("./"))
          expect(action, name).toMatch(/@[0-9a-f]{40}$/);
    }
  });

  it("accepts the declared Node floor on Linux and Windows", async () => {
    const { acceptance } = jobs(await read("ci"));
    for (const os of ["ubuntu-24.04", "windows-latest"])
      expect(acceptance).toMatch(
        new RegExp(`- os: ${os}\\r?\\n +arch: x64\\r?\\n +node: "?22`),
      );
  });
});
