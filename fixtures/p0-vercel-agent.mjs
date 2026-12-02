// SIMULATED model (MockLanguageModelV4); no provider is contacted.
// usage: node p0-vercel-agent.mjs <mode> [effects-file]
import { appendFileSync } from "node:fs";
import { MockLanguageModelV4 } from "ai/test";
import { jsonSchema } from "ai";
import { serveAgent } from "../packages/sdk/dist/index.js";
import {
  createVercelAdapter,
  vercelBridgeOptions,
} from "../packages/adapter-vercel/dist/index.js";

const [mode, effects] = process.argv.slice(2);
const usage = {
  inputTokens: { total: 2, noCache: 2, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};
let serial = 0;
const calls = (reason, ...list) => ({
  content: list.map(([toolName, input, extra]) => ({
    type: "tool-call",
    toolCallId: `call-${++serial}`,
    toolName,
    input,
    ...extra,
  })),
  finishReason: { unified: reason, raw: reason },
  usage,
  warnings: [],
});
const done = {
  content: [{ type: "text", text: "done" }],
  finishReason: { unified: "stop", raw: "stop" },
  usage,
  warnings: [],
};
const BAD = '{"id":"not-a-number"}';
const GOOD = '{"id":1}';
const scripts = {
  invalidArgs: [calls("tool-calls", ["delete_account", BAD]), done],
  unparseable: [calls("tool-calls", ["delete_account", "{not json"]), done],
  unknownTool: [calls("tool-calls", ["drop_database", "{}"]), done],
  protoName: [calls("tool-calls", ["constructor", "{}"]), done],
  truncated: [calls("length", ["delete_account", GOOD])],
  contentFiltered: [calls("content-filter", ["delete_account", GOOD])],
  mixed: [
    calls(
      "tool-calls",
      ["delete_account", GOOD],
      ["delete_account", BAD],
      ["drop_database", "{}"],
    ),
    done,
  ],
  valid: [calls("tool-calls", ["delete_account", GOOD]), done],
  maxSteps: [calls("tool-calls", ["delete_account", GOOD])],
  duplicateId: [
    calls(
      "tool-calls",
      ["delete_account", BAD, { toolCallId: "same" }],
      ["delete_account", GOOD, { toolCallId: "other" }],
      ["drop_database", "{}", { toolCallId: "same" }],
    ),
    done,
  ],
  duplicateIdSameName: [
    calls(
      "tool-calls",
      ["delete_account", BAD, { toolCallId: "same" }],
      ["delete_account", GOOD, { toolCallId: "same" }],
    ),
    done,
  ],
  emptyId: [
    calls("tool-calls", ["delete_account", BAD, { toolCallId: "" }]),
    done,
  ],
  hugeName: [
    calls("tool-calls", ["n".repeat(1_100_000), "{}"], ["delete_account", BAD]),
    done,
  ],
  providerExecuted: [
    calls("tool-calls", [
      "web_search",
      "{}",
      { providerExecuted: true, dynamic: true },
    ]),
    done,
  ],
};
if (mode.startsWith("deep:")) {
  const depth = Number(mode.split(":")[1]);
  const input = `{"id":1,"extra":${"[".repeat(depth)}${"]".repeat(depth)}}`;
  scripts[mode] = [calls("tool-calls", ["delete_account", input]), done];
}
let step = 0;
const model = new MockLanguageModelV4({
  doGenerate: async () =>
    scripts[mode][Math.min(step++, scripts[mode].length - 1)],
});
const tools = {
  delete_account: {
    inputSchema: jsonSchema(
      { type: "object", properties: { id: { type: "number" } } },
      {
        validate: (value) =>
          typeof value.id === "number"
            ? { success: true, value }
            : { success: false, error: new Error("bad id") },
      },
    ),
    execute: async () => {
      if (effects) appendFileSync(effects, "delete_account\n");
      return { deleted: true, at: new Date(0), note: undefined };
    },
  },
};
await serveAgent(
  createVercelAdapter({ model, tools, maxSteps: 2 }),
  vercelBridgeOptions,
);
