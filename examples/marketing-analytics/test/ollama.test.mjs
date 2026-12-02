// The local Ollama provider. No server: the wrapped fetch is a stub.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ollamaModel, settings } from "../dist/ollama.js";

const tool = {
  type: "function",
  name: "analyze_campaign",
  description: "d",
  inputSchema: { type: "object" },
};
const prompt = [
  { role: "system", content: "rules" },
  { role: "user", content: [{ type: "text", text: "Analyze alpha." }] },
  {
    role: "assistant",
    content: [
      {
        type: "tool-call",
        toolCallId: "c1",
        toolName: "analyze_campaign",
        input: { campaignId: "alpha" },
      },
    ],
  },
  {
    role: "tool",
    content: [
      {
        type: "tool-result",
        toolCallId: "c1",
        toolName: "analyze_campaign",
        output: { type: "error-text", value: "feed down" },
      },
    ],
  },
];
const stub = (reply, seen = []) => ({
  seen,
  fetch: async (url, init) => {
    seen.push({ url, init, body: JSON.parse(init.body) });
    return new Response(JSON.stringify(reply), { status: 200 });
  },
});
const reply = (message, extra = {}) => ({
  message,
  done: true,
  done_reason: "stop",
  prompt_eval_count: 11,
  eval_count: 7,
  ...extra,
});

test("sends the pinned settings and maps the conversation", async () => {
  const s = stub(reply({ content: "done" }));
  const result = await ollamaModel("qwen3.5:9b", {
    seed: 4,
    fetch: s.fetch,
  }).doGenerate({ prompt, tools: [tool] });
  const { url, init, body } = s.seen[0];
  assert.equal(url, "http://127.0.0.1:11434/api/chat");
  assert.equal(init.redirect, "error");
  assert.equal(body.think, false);
  assert.equal(body.stream, false);
  assert.deepEqual(body.options, { ...settings, seed: 4 });
  assert.equal(body.options.num_ctx, 8192);
  assert.deepEqual(
    body.messages.map((m) => m.role),
    ["system", "user", "assistant", "tool"],
  );
  assert.deepEqual(body.messages[2].tool_calls[0].function.arguments, {
    campaignId: "alpha",
  });
  assert.equal(body.messages[3].content, "Tool error: feed down");
  assert.equal(body.tools[0].function.name, "analyze_campaign");
  assert.deepEqual(result.content, [{ type: "text", text: "done" }]);
  assert.equal(result.finishReason.unified, "stop");
  assert.equal(result.usage.inputTokens.total, 11);
  assert.equal(result.usage.outputTokens.total, 7);
});

test("maps tool calls, with distinct ids, and truncation", async () => {
  const call = { function: { name: "analyze_campaign", arguments: { a: 1 } } };
  const model = ollamaModel("mimo-v2.6:latest", {
    seed: 1,
    fetch: stub(reply({ content: "", tool_calls: [call, call] })).fetch,
  });
  const first = await model.doGenerate({ prompt });
  const second = await model.doGenerate({ prompt });
  const ids = [...first.content, ...second.content].map((p) => p.toolCallId);
  assert.equal(new Set(ids).size, 4);
  assert.equal(first.content[0].input, '{"a":1}');
  assert.equal(first.finishReason.unified, "tool-calls");
  const cut = await ollamaModel("qwen3.5:9b", {
    seed: 1,
    fetch: stub(reply({ content: "{" }, { done_reason: "length" })).fetch,
  }).doGenerate({ prompt });
  assert.equal(cut.finishReason.unified, "length");
});

test("refuses other models, remote hosts and HTTP failures", async () => {
  assert.throws(() => ollamaModel("gpt-oss:120b-cloud", { seed: 1 }));
  assert.throws(() =>
    ollamaModel("qwen3.5:9b", { seed: 1, origin: "https://ollama.com" }),
  );
  const failing = ollamaModel("qwen3.5:9b", {
    seed: 1,
    fetch: async () => new Response("boom", { status: 500 }),
  });
  await assert.rejects(failing.doGenerate({ prompt }), /Ollama 500/);
});

test("logs what was sent and received, including failures", async () => {
  const log = join(mkdtempSync(join(tmpdir(), "ollama-")), "calls.jsonl");
  const ok = stub(reply({ content: "hi" }));
  await ollamaModel("qwen3.5:9b", { seed: 2, log, fetch: ok.fetch }).doGenerate(
    { prompt },
  );
  const failing = ollamaModel("qwen3.5:9b", {
    seed: 2,
    log,
    fetch: async () => {
      throw new Error("refused");
    },
  });
  await assert.rejects(failing.doGenerate({ prompt }));
  const [first, second] = readFileSync(log, "utf8").trim().split("\n");
  assert.deepEqual(JSON.parse(JSON.parse(first).sent), ok.seen[0].body);
  assert.equal(JSON.parse(JSON.parse(first).received).message.content, "hi");
  assert.match(JSON.parse(second).error, /refused/);
});
