// SEC-01: configured agent environment values must reach the child and nothing else.
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { inspectScenario } from "../../packages/core/dist/index.js";
import { main } from "../../packages/cli/dist/main.js";
import { createReportRepository } from "../../packages/cli/dist/report/repository.js";
import {
  agentTest as defineTest,
  expect as contract,
} from "../../packages/sdk/dist/index.js";
import { run } from "./p0-helpers.js";
import { asserting } from "../neutral.js";
const agentTest = asserting(defineTest);

// Quotes and a backslash make sure JSON-escaped copies are covered too.
const SECRET = 'sk-FAKE-sentinel-"7f3a9c\\Zq';
const FRAGMENT = "sk-FAKE-sen";
const env = { CAUSIGN_TEST_TOKEN: SECRET };
const everything = (...values: unknown[]) => JSON.stringify(values);
const clean = (text: string) => {
  expect(text).not.toContain(FRAGMENT);
  expect(text).not.toContain("7f3a9c");
};

describe("SEC-01 agent env values are never persisted or printed", () => {
  it("passes the real value to the child and redacts every channel", async () => {
    const s = await run("p0-agent", "leak", {}, env);
    expect(s.result.status).toBe("PASS");
    const output = s.events("run.completed")[0].payload.output;
    expect(output.received).toBe(
      createHash("sha256").update(SECRET).digest("hex"),
    );
    clean(everything(s.result, s.plan, s.trace));
    expect(s.plan!.agent.env).toEqual({ CAUSIGN_TEST_TOKEN: "[redacted]" });
    expect(everything(s.trace)).toContain("[redacted]");
  });

  it("still evaluates assertions against the real values", async () => {
    const s = await run(
      "p0-agent",
      "leak",
      {
        assertions: [
          contract.output().toEqual({
            received: createHash("sha256").update(SECRET).digest("hex"),
            echo: SECRET,
          }),
          contract.output().toEqual("something else"),
        ],
      },
      env,
    );
    expect(s.result.assertions.map((a) => a.status)).toEqual(["PASS", "FAIL"]);
    // The expectation text was written by the user; observed values were not.
    clean(s.result.assertions.map((a) => a.observed + a.reason).join());
    clean(everything(s.trace));
  });

  it.each([
    "leakFailure",
    "leakInvalidFrame",
    "leakAtBoundary",
    "leakStderrBoundary",
    "leakCrash",
    "leakStartup",
  ])("redacts error and diagnostic paths: %s", async (mode) => {
    const s = await run("p0-agent", mode, {}, env);
    if (mode !== "leakStderrBoundary") expect(s.result.status).not.toBe("PASS");
    else expect(s.result.diagnostics.map((d) => d.kind)).toContain("stderr");
    clean(everything(s.result, s.plan, s.trace));
  });

  it("redacts inspection results", () => {
    const inspection = inspectScenario(
      agentTest("i", { agent: "a", input: null }),
      {
        schemaVersion: "1",
        agents: { a: { command: "node", args: [], env } },
        evaluators: {},
      },
    );
    clean(everything(inspection));
    expect(inspection.agent.env).toEqual({ CAUSIGN_TEST_TOKEN: "[redacted]" });
  });

  it("keeps CLI output, artifacts and report data free of the value", async () => {
    const directory = mkdtempSync(join(tmpdir(), "causign-p0-cli-"));
    const agent = resolve("fixtures/p0-agent.mjs");
    writeFileSync(
      join(directory, "causign.config.ts"),
      `export default ${JSON.stringify({
        schemaVersion: "1",
        agents: {
          a: { command: process.execPath, args: [agent, "leak"], env },
          b: { command: process.execPath, args: [agent, "leakCrash"], env },
        },
        evaluators: {},
      })};\n`,
    );
    writeFileSync(
      join(directory, "leak.causign.ts"),
      `export default ${JSON.stringify([
        agentTest("one", {
          agent: "a",
          input: null,
          assertions: [contract.output().toEqual("mismatch")],
        }),
        agentTest("two", { agent: "b", input: null }),
      ])};\n`,
    );
    let printed = "";
    const io = {
      cwd: directory,
      stdout: (text: string) => {
        printed += text;
      },
      stderr: (text: string) => {
        printed += text;
      },
    };
    await main(["inspect"], io);
    await main(["run", "--verbose"], io);
    clean(printed);
    const root = join(directory, ".causign", "results");
    const runDirectory = join(root, readdirSync(root)[0]);
    const files = readdirSync(runDirectory);
    expect(files.length).toBeGreaterThan(3);
    for (const file of files)
      clean(readFileSync(join(runDirectory, file), "utf8"));
    const reports = await createReportRepository(root);
    const listed = await reports.list();
    const id = listed.reports[0].id;
    const details = await Promise.all([
      reports.scenario(id, 0),
      reports.scenario(id, 1),
    ]);
    expect(details[0].warnings).toEqual([]);
    expect(details[0].trace).toBeDefined();
    clean(everything(listed, await reports.load(id), details));
  }, 30000);
});
