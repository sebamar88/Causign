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

// Only an explicit dispatch publishes; merging into main never does.
describe("publish workflow safeguards", () => {
  it("reads triggers past blank lines and comments", () => {
    expect(
      triggers("on:\n  workflow_dispatch:\n\n# c\n  push:\njobs:\n  x:\n"),
    ).toEqual(["workflow_dispatch", "push"]);
  });

  it("runs only when dispatched, from main, for a named commit and version", async () => {
    const workflow = await read("publish");
    expect(triggers(workflow)).toEqual(["workflow_dispatch"]);
    for (const input of ["commit", "version", "dry_run", "historic"])
      expect(workflow).toMatch(new RegExp(`^      ${input}:$`, "m"));
    expect(jobs(workflow).authorize).toContain("--authorize");
    // Inputs reach the shell as variables, never as part of the command.
    expect(workflow).not.toMatch(/run:.*\$\{\{ *inputs/);
    expect(workflow).toMatch(
      /concurrency:\n {2}group: npm-publish\n {2}cancel-in-progress: false/,
    );
  });

  it("accepts a commit on main once, not in two workflows", async () => {
    expect(triggers(await read("ci"))).toEqual([
      "pull_request",
      "push",
      "workflow_call",
    ]);
  });
});

/** The text of each job, keyed by its id. */
function jobs(workflow) {
  const body = workflow.split("\njobs:\n")[1];
  const parts = body.split(/^ {2}([a-z][a-z-]*):\n/m).slice(1);
  const found = {};
  for (let i = 0; i < parts.length; i += 2) found[parts[i]] = parts[i + 1];
  return found;
}
const read = async (name) =>
  (await readFile(`.github/workflows/${name}.yml`, "utf8")).replaceAll(
    "\r\n",
    "\n",
  );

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
      Object.fromEntries([...found.keys()].map((key) => [key, "0.3.0"])),
    );
  });

  // These ship inside the tarballs, so they must read correctly once published.
  it("ships no package README that calls this version unreleased", async () => {
    for (const dir of await readdir("packages")) {
      const file = `packages/${dir}/README.md`;
      const text = (await readFile(file, "utf8")).replace(/\s+/g, " ");
      expect(text, file).not.toMatch(/not (yet )?released|@0\.2\.2/);
    }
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

describe("release gate", () => {
  it("publishes only after the whole acceptance workflow passed", async () => {
    const { authorize, acceptance, plan, publish } = jobs(
      await read("publish"),
    );
    expect(authorize).toBeDefined();
    expect(acceptance).toContain("needs: authorize");
    expect(acceptance).toContain("uses: ./.github/workflows/ci.yml");
    expect(plan).toContain("needs: acceptance");
    expect(publish).toContain("needs: [acceptance, plan]");
    expect(publish).toContain(
      "if: ${{ !inputs.dry_run && needs.plan.outputs.pending == 'true' }}",
    );
    // A condition such as always() would let a failed dependency through.
    expect(plan + publish).not.toMatch(/always\(\)|failure\(\)|cancelled\(\)/);
  });

  it("packs once and tests and publishes those archives", async () => {
    const { pack, acceptance } = jobs(await read("ci"));
    const { plan, publish } = jobs(await read("publish"));
    expect(pack).toContain("--pack");
    expect(acceptance).toContain("needs: pack");
    expect(acceptance).toContain("CAUSIGN_ARCHIVES:");
    for (const job of [acceptance, plan, publish]) {
      expect(job).toContain("actions/download-artifact@");
      expect(job).toContain("name: release-archives");
    }
    for (const job of [plan, publish]) {
      expect(job).not.toMatch(/--pack|pnpm|tsc|npm (ci|install|pack)/);
      expect(job).toContain(
        "CAUSIGN_MANIFEST_SHA256: ${{ needs.acceptance.outputs.manifest-sha256 }}",
      );
    }
  });

  it("gives publishing rights only to a job that installs nothing", async () => {
    const workflow = await read("publish");
    const { publish, ...others } = jobs(workflow);
    expect(publish).toContain("id-token: write");
    expect(publish).toContain("environment: prd");
    expect(publish).not.toMatch(/pnpm|npm (ci|install)/);
    expect(workflow.split("\njobs:\n")[0]).not.toContain("id-token");
    expect(Object.values(others).join()).not.toContain("id-token");
    expect(await read("ci")).not.toContain("id-token");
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
