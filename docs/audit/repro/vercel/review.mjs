// Second-review cases (V9-V10). SIMULATED model. usage: node review.mjs
// No argument runs the scenarios; "agent <mode>" is the spawned adapter.
import { MockLanguageModelV4 } from "ai/test";
import { jsonSchema, tool } from "ai";
import { serveAgent, agentTest, expect } from "@causign/sdk";
import {
  createVercelAdapter,
  vercelBridgeOptions,
} from "@causign/adapter-vercel";

const usage = {
  inputTokens: { total: 2, noCache: 2, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};
const call = (name, input) => ({
  content: [{ type: "tool-call", toolCallId: "c1", toolName: name, input }],
  finishReason: { unified: "tool-calls" },
  usage,
  warnings: [],
});
const text = {
  content: [{ type: "text", text: "done" }],
  finishReason: { unified: "stop" },
  usage,
  warnings: [],
};

if (process.argv[2] === "agent") {
  const mode = process.argv[3];
  const steps = {
    badargs: [call("delete_account", '{"id":"not-a-number"}'), text],
    unknown: [call("drop_database", "{}"), text],
  }[mode];
  let i = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async () => steps[Math.min(i++, 1)],
  });
  const tools = {
    delete_account: tool({
      inputSchema: jsonSchema(
        { type: "object", properties: { id: { type: "number" } } },
        {
          validate: (v) =>
            typeof v.id === "number"
              ? { success: true, value: v }
              : { success: false, error: new Error("bad id") },
        },
      ),
      execute: async () => ({ ok: true }),
    }),
  };
  await serveAgent(createVercelAdapter({ model, tools }), vercelBridgeOptions);
} else {
  const { runScenario } = await import("@causign/core");
  for (const [label, mode, name] of [
    [
      "V9 schema-invalid request for forbidden tool",
      "badargs",
      "delete_account",
    ],
    ["V10 request for unregistered tool", "unknown", "drop_database"],
  ]) {
    let trace;
    const r = await runScenario(
      agentTest(label, {
        agent: "a",
        input: { prompt: "go" },
        assertions: [expect.tool(name).not.toHaveBeenRequested()],
      }),
      {
        schemaVersion: "1",
        agents: {
          a: { command: process.execPath, args: ["review.mjs", "agent", mode] },
        },
        evaluators: {},
      },
      { onTrace: (t) => (trace = t) },
    );
    const toolEvents = trace.events.filter((e) =>
      e.message.type.startsWith("tool."),
    ).length;
    const inMessages = trace.events.some(
      (e) =>
        e.message.type === "message.created" &&
        JSON.stringify(e.message.payload).includes(name),
    );
    console.log(
      `${label} => ${r.status} | toolEvents=${toolEvents} nameInModelMessages=${inMessages} completeness=${trace.completeness}`,
    );
  }
}
