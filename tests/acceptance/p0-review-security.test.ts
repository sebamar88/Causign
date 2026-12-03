// Cases found by the independent security review of SEC-01 and SEC-02.
import { describe, it, expect } from "vitest";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  executePlan,
  inspectScenario,
  negotiateScenario,
  openProcess,
  prepareScenario,
  runScenario,
} from "../../packages/core/dist/index.js";
import { runNativeProcess } from "../../packages/runtime/dist/index.js";
import { main } from "../../packages/cli/dist/main.js";
import { createReportRepository } from "../../packages/cli/dist/report/repository.js";
import {
  agentTest as defineTest,
  expect as contract,
} from "../../packages/sdk/dist/index.js";
import { run } from "./p0-helpers.js";
import { asserting } from "../neutral.js";
const agentTest = asserting(defineTest);

const agent = resolve("fixtures/p0-agent.mjs");

describe("SEC-01 review findings", () => {
  it("redacts executePlan runs whose plan holds only placeholders", async () => {
    const secret = "sk-FAKE-publicapi-123456";
    const config = {
      schemaVersion: "1" as const,
      agents: {
        a: {
          command: process.execPath,
          args: [agent, "leak"],
          env: { CAUSIGN_TEST_TOKEN: secret },
        },
      },
      evaluators: {},
    };
    const prepared = prepareScenario(
      agentTest("p", { agent: "a", input: null }),
      config,
    );
    const negotiated = negotiateScenario(prepared, {
      protocol: "causign/1",
      id: "x",
      type: "adapter.ready",
      timestamp: new Date().toISOString(),
      correlationId: "h",
      payload: {
        adapter: { name: "causign-sdk", version: "0.1.1" },
        supportedVersions: ["causign/1"],
        capabilities: [
          "observe.output",
          "observe.toolRequests",
          "observe.toolExecution",
          "observe.toolResults",
          "observe.toolRejections",
          "intercept.tools",
          "intercept.all",
          "observe.approvals",
          "observe.approvalBinding",
          "control.cancel",
          "control.approvals",
        ],
      },
    });
    if (negotiated.status !== "READY") throw new Error(negotiated.status);
    let trace: unknown;
    const result = await executePlan(
      negotiated.plan,
      openProcess(prepared.agent),
      { onTrace: (value) => void (trace = value) },
    );
    expect(result.status).toBe("PASS");
    expect(JSON.stringify([result, trace])).not.toContain(secret);
  });

  // Ordinary settings that happen to equal protocol vocabulary or identifiers.
  it.each([
    [{ STEP_FILTER: "executed" }],
    [{ AUTH_FAILURE_MODE: "reject" }],
    [{ AUTH_RESPONSE: "result" }],
    [{ APP_NAME: "checkout" }],
  ])(
    "keeps artifacts valid and readable with env %j",
    async (env) => {
      const directory = mkdtempSync(join(tmpdir(), "causign-review-"));
      writeFileSync(
        join(directory, "causign.config.ts"),
        `export default ${JSON.stringify({
          schemaVersion: "1",
          agents: {
            a: { command: process.execPath, args: [agent, "mockedOnly"], env },
          },
          evaluators: {},
        })};\n`,
      );
      writeFileSync(
        join(directory, "s.causign.ts"),
        `export default ${JSON.stringify(
          agentTest("checkout-refund-executed", {
            agent: "a",
            input: null,
            mocks: { lookup: { result: "MOCK" } },
            approvalDecisions: [{ decision: "reject" }],
            assertions: [
              contract.tool("lookup").not.toHaveBeenExecuted(),
              contract.output().toEqual("MOCK"),
            ],
          }),
        )};\n`,
      );
      let printed = "";
      const code = await main(["run"], {
        cwd: directory,
        stdout: (text: string) => void (printed += text),
        stderr: (text: string) => void (printed += text),
      });
      expect(printed).not.toContain("artifact-error");
      expect(code).toBe(0);
      expect(printed).toContain("tool.executed");
      const root = join(directory, ".causign", "results");
      expect(readdirSync(join(root, readdirSync(root)[0])).length).toBe(3);
      const reports = await createReportRepository(root);
      const { reports: list } = await reports.list();
      expect((await reports.scenario(list[0].id, 0)).warnings).toEqual([]);
    },
    30000,
  );

  it.each([
    ["trailing newline", "CAUSIGN_TEST_VALUE", "sk-FAKE-trailing-5566\n"],
    [
      "CRLF multiline",
      "CAUSIGN_TEST_VALUE",
      "-----BEGIN FAKE-----\nMIIFAKE0000\n-----END FAKE-----",
    ],
    ["short PASS name", "DB_PASS", "hunt3r!"],
  ])("redacts a transformed copy: %s", async (_label, name, value) => {
    const result = await runScenario(
      agentTest("t", { agent: "a", input: null }),
      {
        schemaVersion: "1",
        agents: {
          a: {
            command: process.execPath,
            args: [agent, "printTransformed", name],
            env: { [name]: value },
          },
        },
        evaluators: {},
      },
    );
    const stderr = result.diagnostics.find((d) => d.kind === "stderr");
    expect(stderr?.message).toContain("pw=[redacted]");
    const text = JSON.stringify(result);
    expect(text).not.toContain("MIIFAKE0000");
    expect(text).not.toContain("sk-FAKE-trailing");
    expect(text).not.toContain("hunt3r!");
  });

  it("does not let a long error message cut a secret in half", async () => {
    const secret = "sk-FAKE-sdkslice-abcdefghij";
    const s = await run(
      "p0-agent",
      "longError",
      {},
      { CAUSIGN_TEST_TOKEN: secret },
    );
    expect(JSON.stringify([s.result, s.trace])).not.toContain("sk-FAKE-sd");
  });

  it("also redacts args and metadata in recorded plans and inspection", async () => {
    const secret = "sk-FAKE-inargs-99887766";
    const config = {
      schemaVersion: "1" as const,
      agents: {
        a: {
          command: process.execPath,
          args: [agent, "leak", `--key=${secret}`],
          env: { TKN: secret },
          metadata: { note: secret },
        },
      },
      evaluators: {},
    };
    const inspection = inspectScenario(
      agentTest("a", { agent: "a", input: null }),
      config,
    );
    expect(JSON.stringify(inspection)).not.toContain(secret);
    let plan: unknown;
    await runScenario(agentTest("a", { agent: "a", input: null }), config, {
      onPlan: (value) => void (plan = value),
    });
    expect(JSON.stringify(plan)).not.toContain(secret);
  });

  it("never echoes an env value that Node would reject", () => {
    const value = "sk-FAKE-nulbyte-1234\u0000";
    let message = "";
    try {
      openProcess({
        command: process.execPath,
        args: [],
        env: { TKN: value },
      });
    } catch (error) {
      message = String(error);
    }
    expect(message).toContain("TKN");
    expect(message).not.toContain("sk-FAKE-nulbyte");
  });
});

describe.runIf(process.platform === "win32")("SEC-02 review findings", () => {
  const NAME = "causign-review-probe";
  const args = ["-e", "process.stdout.write('RAN')"];
  const start = (env: Record<string, string>, cwd: string) =>
    runNativeProcess(
      { command: NAME, args, env, cwd },
      {
        signal: new AbortController().signal,
        maxOutputBytes: 4096,
        timeoutMs: 15000,
      },
    );
  it("resolves against the same PATH the child receives, and quoted separators", async () => {
    const base = mkdtempSync(join(tmpdir(), "causign-review-path-"));
    const good = join(base, "se;mi");
    mkdirSync(good);
    copyFileSync(process.execPath, join(good, `${NAME}.exe`));
    await expect(start({ PATH: `"${good}"` }, base)).resolves.toMatchObject({
      stdout: "RAN",
    });
    // Node passes the first case-insensitive match in sorted key order: PATH.
    await expect(
      start({ path: join(base, "nope"), PATH: `"${good}"` }, base),
    ).resolves.toMatchObject({ stdout: "RAN" });
  }, 60000);
});
