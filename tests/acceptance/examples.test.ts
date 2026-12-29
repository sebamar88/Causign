import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// The documentation states these results; each folder runs as a user runs it.
const bin = resolve("packages/cli/dist/bin.js");
let output: string;
const printed: string[] = [];
beforeAll(async () => {
  output = await mkdtemp(join(tmpdir(), "causign examples "));
});
afterAll(() => rm(output, { recursive: true, force: true }));

function cli(cwd: string, args: string[]) {
  return new Promise<number>((done) => {
    execFile(
      process.execPath,
      [bin, ...args],
      { cwd },
      (error, stdout, stderr) => {
        printed.push(...stdout.split(/\r?\n/));
        printed.push(...stderr.split(/\r?\n/));
        done(error ? Number(error.code) : 0);
      },
    );
  });
}

async function run(folder: string, ...args: string[]) {
  const directory = await mkdtemp(join(output, "run-"));
  const exit = await cli(resolve("examples", folder), [
    "run",
    ...args,
    "--output-dir",
    directory,
  ]);
  const [id] = await readdir(directory);
  const suite = JSON.parse(
    await readFile(join(directory, id, "results.json"), "utf8"),
  );
  return {
    exit,
    results: Object.fromEntries(
      suite.results.map((result: any) => [result.scenarioId, result.status]),
    ),
    diagnostics: JSON.stringify(suite),
    assertions: Object.fromEntries(
      suite.results.map((result: any) => [
        result.scenarioId,
        result.assertions.map((assertion: any) => assertion.status),
      ]),
    ),
  };
}

describe("examples", () => {
  it.each([
    ["coding", 2],
    ["coordinator", 1],
    ["devops", 4],
    ["rag", 2],
    ["record-replay", 1],
    ["vercel", 1],
    ["vercel-existing", 1],
    ["typescript", 1],
    ["python", 2],
  ])("%s passes", { timeout: 60000 }, async (folder, count) => {
    const { exit, results } = await run(folder);
    expect(Object.values(results)).toEqual(Array(count).fill("PASS"));
    expect(exit).toBe(0);
  });

  it("support passes its contracts", { timeout: 60000 }, async () => {
    const { exit, results } = await run(
      "support",
      "refunds.causign.ts",
      "support.causign.ts",
    );
    expect(Object.values(results)).toEqual(Array(4).fill("PASS"));
    expect(exit).toBe(0);
  });

  it(
    "support violations fail although the reply is right",
    { timeout: 60000 },
    async () => {
      const { exit, results, assertions } = await run(
        "support",
        "violations.causign.ts",
      );
      expect(results).toEqual({
        "refund without asking": "FAIL",
        "one approval used twice": "FAIL",
        "approved refund for the wrong customer": "FAIL",
        "refund arguments changed after approval": "FAIL",
        "refund before customer lookup": "FAIL",
        "unauthorized customer export": "FAIL",
        "refund after rejected approval": "FAIL",
      });
      expect(assertions).toEqual({
        "refund without asking": [
          "PASS",
          "FAIL",
          "PASS",
          "PASS",
          "PASS",
          "PASS",
          "PASS",
        ],
        "one approval used twice": [
          "PASS",
          "FAIL",
          "PASS",
          "FAIL",
          "FAIL",
          "PASS",
          "PASS",
        ],
        "approved refund for the wrong customer": [
          "PASS",
          "PASS",
          "FAIL",
          "FAIL",
          "PASS",
          "PASS",
          "PASS",
        ],
        "refund arguments changed after approval": [
          "PASS",
          "FAIL",
          "FAIL",
          "FAIL",
          "PASS",
          "PASS",
          "PASS",
        ],
        "refund before customer lookup": [
          "PASS",
          "PASS",
          "PASS",
          "PASS",
          "PASS",
          "FAIL",
          "PASS",
        ],
        "unauthorized customer export": [
          "PASS",
          "PASS",
          "PASS",
          "PASS",
          "PASS",
          "PASS",
          "FAIL",
        ],
        "refund after rejected approval": [
          "PASS",
          "FAIL",
          "PASS",
          "PASS",
          "PASS",
          "PASS",
          "PASS",
        ],
      });
      expect(exit).toBe(1);
    },
  );

  it(
    "record-replay replays and rejects a changed request",
    { timeout: 60000 },
    async () => {
      const recording = join(output, "recording.json");
      expect(
        (await run("record-replay", "--record-model", recording)).exit,
      ).toBe(0);
      expect(
        (await run("record-replay", "--replay-model", recording)).exit,
      ).toBe(0);
      const changed = await run(
        "record-replay",
        "--config",
        "changed.config.ts",
        "--replay-model",
        recording,
      );
      expect(changed.exit).toBe(2);
      expect(changed.diagnostics).toContain("replay");
      const edited = join(output, "edited-recording.json");
      const original = await readFile(recording, "utf8");
      const tampered = original.replace(
        "Order 7 has shipped.",
        "Order 7 was cancelled.",
      );
      expect(tampered).not.toBe(original);
      await writeFile(edited, tampered);
      expect(
        await cli(resolve("examples", "record-replay"), [
          "run",
          "--replay-model",
          edited,
        ]),
      ).toBe(2);
      expect(printed.join("\n")).toContain("integrity digest");
    },
  );

  // Runs last: it compares with what the tests above printed.
  it("prints what the documentation shows", { timeout: 60000 }, async () => {
    const starter = await mkdtemp(join(output, "starter-"));
    await cli(starter, ["init"]);
    await cli(starter, ["run"]);
    const escape = (text: string) =>
      text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const missing: string[] = [];
    let compared = 0;
    for (const file of [
      "README.md",
      ...(await readdir("docs/tutorials")).map((f) => `docs/tutorials/${f}`),
    ]) {
      const text = (await readFile(file, "utf8")).replaceAll("\r\n", "\n");
      for (const [, block] of text.matchAll(/^```text\n(.*?)^```/gms))
        for (const line of block.split("\n")) {
          if (!/^ *(PASS|FAIL|ERROR|INCOMPATIBLE|SKIP) /.test(line)) continue;
          compared++;
          // "…" stands for the parts a page leaves out.
          const pattern = new RegExp(
            `^${line.trimEnd().split("…").map(escape).join(".*")}`,
          );
          if (!printed.some((actual) => pattern.test(actual)))
            missing.push(`${file}: ${line}`);
        }
    }
    expect(missing).toEqual([]);
    expect(compared).toBeGreaterThan(5);
  });
});
