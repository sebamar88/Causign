import { describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  createRecording,
  parseRecording,
  runSuite,
  type Recording,
} from "../../packages/core/dist/index.js";
import {
  agentTest,
  expect as contract,
} from "../../packages/sdk/dist/index.js";

const log = join(mkdtempSync(join(tmpdir(), "causign-replay-")), "provider");
const providerCalls = () =>
  existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").length : 0;

async function execute(
  mode: string,
  replay?: Recording,
  assertions: unknown[] = [contract.tool("lookup").toHaveBeenCompleted()],
  expectedProviderFailures?: string[],
) {
  rmSync(log, { force: true });
  const scenarios: Parameters<typeof createRecording>[0] = {};
  const suite = await runSuite(
    [
      agentTest("scenario", {
        agent: "a",
        input: { question: "q" },
        assertions: (assertions.length
          ? assertions
          : [contract.run().not.toHaveCostLessThan(0)]) as never,
        ...(expectedProviderFailures
          ? { expectedProviderFailures: expectedProviderFailures as never }
          : {}),
      }),
    ],
    {
      schemaVersion: "1",
      agents: {
        a: {
          command: process.execPath,
          args: [resolve("fixtures/v030-model-agent.mjs"), mode, log],
        },
      },
      evaluators: {},
      redaction: { prefixes: ["synthetic-reply-"] },
    },
    {
      models: replay
        ? { replay }
        : { record: (id, calls) => void (scenarios[id] = calls) },
    },
  );
  const [result] = suite.results;
  const messages = result!.diagnostics.map((d) => d.message).join("\n");
  const recording = createRecording(scenarios);
  return { suite, result: result!, messages, recording };
}
/** Through the file format, as the CLI does. */
const record = async (mode: string) => {
  const run = await execute(mode);
  return { ...run, replay: parseRecording(JSON.stringify(run.recording)) };
};
const reply = contract.output().toEqual({ reply: "the record" });

describe("model record and replay", () => {
  it.each(["generate", "stream"])(
    "replays %s with tool calls and without contacting the provider",
    async (mode) => {
      const recorded = await record(mode);
      expect(recorded.result.status).toBe("PASS");
      expect(providerCalls()).toBe(2);
      const replayed = await execute(mode, recorded.replay, [
        contract.tool("lookup").toHaveBeenCompleted({ input: { id: 1 } }),
        reply,
      ]);
      expect(replayed.result.status).toBe("PASS");
      expect(providerCalls()).toBe(0);
      expect(replayed.result.metadata!["causign.modelResponses"]).toBe(
        "replayed",
      );
      expect(replayed.suite.diagnostics.map((d) => d.kind)).toContain(
        "model-replay",
      );
    },
  );
  it("keeps request digests out of the saved trace", async () => {
    const traces: string[] = [];
    const scenarios: Parameters<typeof createRecording>[0] = {};
    await runSuite(
      [
        agentTest("scenario", {
          agent: "a",
          input: { question: "q" },
          assertions: [contract.tool("lookup").toHaveBeenCompleted()],
        }),
      ],
      {
        schemaVersion: "1",
        agents: {
          a: {
            command: process.execPath,
            args: [resolve("fixtures/v030-model-agent.mjs"), "generate", log],
          },
        },
        evaluators: {},
      },
      {
        models: { record: (id, calls) => void (scenarios[id] = calls) },
        onTrace: (trace) => void traces.push(JSON.stringify(trace)),
      },
    );
    const digests = scenarios.scenario!.calls.map((call) => call.request);
    expect(digests.length).toBeGreaterThan(0);
    for (const digest of digests) expect(traces.join()).not.toContain(digest);
  });
  it.each([
    ["changed", "differs from the recorded request"],
    ["extraCall", "more model calls than were recorded"],
    ["stopsEarly", "recorded model responses were not used"],
  ])("does not pass a diverging run: %s", async (mode, message) => {
    const recorded = await record("generate");
    const replayed = await execute(mode, recorded.replay);
    expect(replayed.result.status).toBe("ERROR");
    expect(replayed.messages).toContain(message);
    expect(providerCalls()).toBe(0);
  });
  it("replays a provider failure as the same failure", async () => {
    const recorded = await record("outage");
    const replayed = await execute("outage", recorded.replay);
    expect(replayed.result.status).toBe("ERROR");
    expect(replayed.result.diagnostics[0]!.kind).toBe("provider-unavailable");
    expect(providerCalls()).toBe(0);
  });
  it("refuses a response it had to redact", async () => {
    const recorded = await record("secret");
    expect(JSON.stringify(recorded.recording)).not.toContain(
      "synthetic-reply-secret-4242",
    );
    const replayed = await execute("secret", recorded.replay);
    expect(replayed.result.status).toBe("ERROR");
    expect(replayed.messages).toContain("cannot be replayed");
    expect(providerCalls()).toBe(0);
  });
  it("starts nothing for a scenario that was not recorded", async () => {
    const recorded = await record("generate");
    const empty: Recording = { ...recorded.replay, scenarios: {} };
    const replayed = await execute("generate", empty);
    expect(replayed.result.status).toBe("ERROR");
    expect(replayed.messages).toContain("not in the recording");
    expect(providerCalls()).toBe(0);
  });
  it("rejects an edited recording", async () => {
    const recorded = await record("generate");
    const text = JSON.stringify(recorded.recording).replace(
      "the record",
      "an edit",
    );
    expect(() => parseRecording(text)).toThrow("integrity");
  });
  it("cannot judge latency from a replay", async () => {
    const recorded = await record("generate");
    const replayed = await execute("generate", recorded.replay, [
      contract.run().toHaveLatencyLessThan(60_000),
    ]);
    expect(replayed.result.status).toBe("ERROR");
    expect(replayed.result.assertions[0]!.status).toBe("ERROR");
  });
  it("does not replay a stream that failed after it started", async () => {
    const recorded = await record("streamFails");
    const replayed = await execute("streamFails", recorded.replay);
    expect(replayed.result.status).toBe("ERROR");
    expect(replayed.messages).toContain("cannot be replayed");
    expect(providerCalls()).toBe(0);
  });
  it("lets no call reach the provider through the original model", async () => {
    const recorded = await record("generate");
    const replayed = await execute("rawSecond", recorded.replay);
    expect(replayed.result.status).toBe("ERROR");
    expect(replayed.messages).toContain("original model");
    expect(providerCalls()).toBe(0);
  });

  it.each([
    ["unreachable", "provider-unavailable", "cached"],
    ["quota", "provider-rate-limited", "quota 7"],
  ])(
    "replays a provider failure as it happened: %s",
    async (mode, code, answered) => {
      const assertions = [contract.output().toEqual({ reply: answered })];
      const live = await execute(mode, undefined, assertions, [code]);
      const saved = JSON.stringify(live.recording);
      const replayed = await execute(mode, parseRecording(saved), assertions, [
        code,
      ]);
      expect(live.result.status).toBe("PASS");
      expect(replayed.result.status).toBe("PASS");
      expect(providerCalls()).toBe(0);
      expect(saved).not.toContain("session=1");
    },
  );
  it.each(["rawSecond", "secondModel", "secondModelNoFetch"])(
    "never passes a call made with another model object: %s",
    async (mode) => {
      const live = await execute(mode);
      expect(live.result.status).toBe("ERROR");
      expect(live.messages).toContain("instrumented model");
      expect(live.recording.scenarios.scenario?.complete).toBe(false);
    },
  );
  it("keeps another model object away from the provider in a replay", async () => {
    const recorded = await record("generate");
    const replayed = await execute("secondModel", recorded.replay);
    expect(replayed.result.status).toBe("ERROR");
    expect(providerCalls()).toBe(0);
  });
  it("keeps late work away from the provider in a replay", async () => {
    const live = await execute("late");
    const replayed = await execute(
      "late",
      parseRecording(JSON.stringify(live.recording)),
    );
    expect(providerCalls()).toBe(0);
    expect(replayed.result.status).not.toBe("FAIL");
  });
  it("blocks the application's own network access during a replay", async () => {
    const recorded = await record("appFetch");
    expect(recorded.result.status).toBe("PASS");
    const replayed = await execute("appFetch", recorded.replay);
    expect(replayed.result.status).toBe("ERROR");
    expect(replayed.messages).toContain("network access");
  });
  it("lets a replay read data URLs", async () => {
    const recorded = await record("toolFetch");
    const replayed = await execute("toolFetch", recorded.replay);
    expect(replayed.result.status).toBe("PASS");
  });
  it.each([
    "toolNetwork",
    "capturedFetch",
    "nodeHttp",
    "nodeHttps",
    "objectInTool",
    "noTelemetryInTool",
  ])("is offline inside tools too: %s", async (mode) => {
    const recorded = await record("generate");
    const replayed = await execute(mode, recorded.replay);
    expect(replayed.result.status).toBe("ERROR");
    expect(providerCalls()).toBe(0);
  });
  it("does not call a recording complete that is too large to send", async () => {
    const big = [contract.output().toEqual({ reply: "big" })];
    const live = await execute("big", undefined, big);
    const replayed = await execute(
      "big",
      parseRecording(JSON.stringify(live.recording)),
      big,
    );
    expect(replayed.messages).toContain("cannot be replayed");
  });
});
