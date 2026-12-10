import { expect, it } from "vitest";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { main } from "../src/main.js";

async function project(scenario: object = {}) {
  const cwd = await mkdtemp(join(tmpdir(), "causign options "));
  const config = {
    schemaVersion: "1",
    agents: {
      a: {
        command: process.execPath,
        args: [
          resolve("fixtures/v030-model-agent.mjs"),
          "generate",
          join(cwd, "provider.log"),
        ],
      },
    },
    evaluators: {},
  };
  const definition = {
    schemaVersion: "1",
    id: "s",
    name: "s",
    agent: "a",
    input: { question: "q" },
    mocks: [],
    assertions: [
      {
        id: "o",
        type: "output.equal",
        parameters: { value: { reply: "the record" } },
        negated: false,
        requirements: [],
      },
    ],
    requirements: [],
    timeoutMs: 20000,
    ...scenario,
  };
  await writeFile(
    join(cwd, "causign.config.ts"),
    `export default ${JSON.stringify(config)};`,
  );
  await writeFile(
    join(cwd, "s.causign.ts"),
    `export default ${JSON.stringify(definition)};`,
  );
  const run = async (...argv: string[]) => {
    let out = "";
    const write = (message: string) => void (out += `${message}\n`);
    const code = await main(argv, { cwd, stdout: write, stderr: write });
    return { code, out };
  };
  return { cwd, run };
}

it("records and replays through the command line", async () => {
  const { cwd, run } = await project();
  const recorded = await run("run", "--record-model", "model.json");
  expect(recorded.code).toBe(0);
  expect(recorded.out).toContain("Model recording:");
  const calls = () => readFile(join(cwd, "provider.log"), "utf8");
  const before = await calls();
  const replayed = await run("run", "--replay-model", "model.json");
  expect(replayed.code).toBe(0);
  expect(replayed.out).toContain("model-replay");
  expect(await calls()).toBe(before);

  const again = await run("run", "--record-model", "model.json");
  expect(again.code).toBe(2);
  expect(again.out).toContain("already exists");
  expect(await calls()).toBe(before);
  const both = await run(
    "run",
    "--record-model",
    "other.json",
    "--replay-model",
    "model.json",
  );
  expect(both.code).toBe(2);
}, 60_000);

it("lets a suite that is all skipped succeed only on request", async () => {
  const { run } = await project({ skipReason: "later" });
  const refused = await run("run");
  expect(refused.code).toBe(2);
  expect(refused.out).toContain("all-skipped");
  expect((await run("run", "--allow-all-skipped")).code).toBe(0);
});

it("prints its version", async () => {
  const { run } = await project();
  const { version } = JSON.parse(
    await readFile("packages/cli/package.json", "utf8"),
  );
  for (const flag of ["--version", "-v"])
    expect(await run(flag)).toEqual({ code: 0, out: `${version}\n` });
});

it("says what to do when there is no configuration", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "causign empty "));
  let out = "";
  const write = (message: string) => void (out += message);
  expect(await main(["run"], { cwd, stdout: write, stderr: write })).toBe(2);
  expect(out).toContain("causign init");
  expect(out).not.toContain("Cannot find module");
});

it("creates the recording's directory and leaves no partial file", async () => {
  const { cwd, run } = await project();
  expect((await run("run", "--record-model", "out/deep/m.json")).code).toBe(0);
  expect(await readdir(join(cwd, "out", "deep"))).toEqual(["m.json"]);
});

it("finds an unusable recording path before calling the model", async () => {
  const { cwd, run } = await project();
  await writeFile(join(cwd, "taken"), "");
  expect((await run("run", "--record-model", "taken/m.json")).code).toBe(2);
  await expect(readFile(join(cwd, "provider.log"))).rejects.toThrow("ENOENT");
});

it("says a replay happened only when one did", async () => {
  const { run } = await project();
  expect((await run("run", "--record-model", "m.json")).code).toBe(0);
  const skipped = await project({ skipReason: "later" });
  const replay = await skipped.run(
    "run",
    "--allow-all-skipped",
    "--replay-model",
    join((await project()).cwd, "none.json"),
  );
  expect(replay.code).toBe(2);
  expect(replay.out).toContain("none.json");
});

it("writes no recording when nothing was recorded", async () => {
  const { cwd, run } = await project({ skipReason: "later" });
  const done = await run(
    "run",
    "--allow-all-skipped",
    "--record-model",
    "m.json",
  );
  expect(done.out).toContain("No recording written");
  await expect(readFile(join(cwd, "m.json"))).rejects.toThrow("ENOENT");
});

it.each([
  ["scenarios", { scenarios: null }],
  ["calls", { scenarios: { s: { complete: true, calls: "no" } } }],
])("names what is wrong with the %s of a recording", async (part, body) => {
  const { parseRecording, createRecording } = await import("@causign/core");
  const text = JSON.stringify(
    createRecording((body as any).scenarios as never),
  );
  expect(() => parseRecording(text)).toThrow(part);
});
