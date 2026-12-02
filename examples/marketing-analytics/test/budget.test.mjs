// The spending guard sits below the provider SDK, so every HTTP attempt passes
// through it. No network: the wrapped fetch is a stub.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createGuardedFetch,
  ledgerPathFor,
  readLedger,
  MODEL,
} from "../dist/budget.js";

const URL_OK = "https://api.anthropic.com/v1/messages";
const ledgerPath = () =>
  join(mkdtempSync(join(tmpdir(), "budget-")), "ledger.json");
const body = (extra = {}) =>
  JSON.stringify({ model: MODEL, max_tokens: 100000, messages: [], ...extra });
const reply = (usage, status = 200) =>
  new Response(JSON.stringify(usage ? { usage } : {}), {
    status,
    headers: { "content-type": "application/json" },
  });
function setup(
  options = {},
  respond = () => reply({ input_tokens: 1000, output_tokens: 100 }),
) {
  const path = options.path ?? ledgerPath();
  const sent = [];
  const fetch = createGuardedFetch({
    ledgerPath: path,
    capUsd: 1,
    maxRequests: 10,
    maxOutputTokens: 500,
    ...options,
    fetch: async (url, init) => {
      sent.push({ url: String(url), body: JSON.parse(init.body) });
      return respond();
    },
  });
  const send = (b = body(), url = URL_OK) =>
    fetch(url, { method: "POST", body: b });
  return { path, sent, send };
}

test("clamps output tokens and charges observed usage", async () => {
  const s = setup();
  await s.send();
  assert.equal(s.sent[0].body.max_tokens, 500);
  const ledger = readLedger(s.path);
  // 1000 input at $1/MTok + 100 output at $5/MTok.
  assert.equal(ledger.spentUsd.toFixed(6), "0.001500");
  assert.equal(ledger.entries[0].status, "settled");
});

test("refuses before sending when another request might not fit", async () => {
  const s = setup({ capUsd: 0.005 });
  await assert.rejects(s.send(), /budget/);
  assert.equal(s.sent.length, 0);
});

test("never allows more than the authorized 2 USD", () => {
  assert.throws(() => setup({ capUsd: 2.01 }), /authorized/);
});

test("limits the number of requests across instances", async () => {
  const first = setup({ maxRequests: 2 });
  await first.send();
  await first.send();
  const second = setup({ maxRequests: 2, path: first.path });
  await assert.rejects(second.send(), /request limit/);
  assert.equal(second.sent.length, 0);
});

for (const [label, respond] of [
  ["missing usage", () => reply(undefined)],
  ["an HTTP error", () => reply(undefined, 529)],
  [
    "a network failure",
    () => {
      throw new Error("socket closed");
    },
  ],
])
  test(`keeps the full reservation after ${label}`, async () => {
    const s = setup({}, respond);
    await s.send().catch(() => {});
    const [entry] = readLedger(s.path).entries;
    assert.equal(entry.status, "unknown");
    assert.equal(entry.chargedUsd, entry.reservedUsd);
    assert.ok(entry.reservedUsd >= 500 * 5e-6);
  });

test("stops for good if observed cost ever exceeds the reservation", async () => {
  const s = setup({}, () => reply({ input_tokens: 900000, output_tokens: 1 }));
  await s.send();
  await assert.rejects(s.send(), /bound/);
  assert.equal(s.sent.length, 1);
});

for (const [label, b, url] of [
  ["another model", body({ model: "claude-opus-5-5" }), URL_OK],
  ["streaming", body({ stream: true }), URL_OK],
  ["a server tool", body({ tools: [{ type: "web_search_20250305" }] }), URL_OK],
  ["an unlisted host", body(), "https://example.com/v1/messages"],
  ["another endpoint", body(), "https://api.anthropic.com/v1/files"],
  ["an oversized body", body({ system: "x".repeat(100000) }), URL_OK],
])
  test(`refuses ${label} without sending`, async () => {
    const s = setup();
    await assert.rejects(s.send(b, url));
    assert.equal(s.sent.length, 0);
  });

test("fails closed on a damaged ledger", async () => {
  const path = ledgerPath();
  writeFileSync(path, "{not json");
  const s = setup({ path });
  await assert.rejects(s.send(), /ledger/);
  assert.equal(s.sent.length, 0);
  assert.equal(readFileSync(path, "utf8"), "{not json");
});

test("never follows a redirect, which would carry the key elsewhere", async () => {
  let seen;
  const guard = createGuardedFetch({
    ledgerPath: ledgerPath(),
    capUsd: 1,
    maxRequests: 2,
    maxOutputTokens: 500,
    fetch: async (_, init) => {
      seen = init.redirect;
      return reply({ input_tokens: 1, output_tokens: 1 });
    },
  });
  await guard(URL_OK, { method: "POST", body: body(), redirect: "follow" });
  assert.equal(seen, "error");
});

for (const [label, extra] of [
  ["a negative max_tokens", { max_tokens: -1000000 }],
  ["a missing max_tokens", { max_tokens: undefined }],
  ["a fractional max_tokens", { max_tokens: 1.5 }],
  ["MCP servers", { mcp_servers: [] }],
  ["a speed tier", { speed: "fast" }],
  ["an inference geography", { inference_geo: "us" }],
  [
    "a document by URL",
    {
      messages: [
        {
          role: "user",
          content: [{ type: "document", source: { type: "url" } }],
        },
      ],
    },
  ],
  [
    "an image inside a tool result",
    {
      messages: [
        {
          role: "user",
          content: [{ type: "tool_result", content: [{ type: "image" }] }],
        },
      ],
    },
  ],
])
  test(`refuses ${label}, whose cost is not bounded`, async () => {
    const s = setup();
    await assert.rejects(s.send(body(extra)));
    assert.equal(s.sent.length, 0);
  });

test("the remote ledger does not move with HOME or USERPROFILE", () => {
  const before = ledgerPathFor("remote", "x");
  const saved = [process.env.HOME, process.env.USERPROFILE];
  process.env.HOME = process.env.USERPROFILE = "/elsewhere";
  try {
    assert.equal(ledgerPathFor("remote", "x"), before);
  } finally {
    for (const [i, name] of ["HOME", "USERPROFILE"].entries())
      if (saved[i] === undefined) delete process.env[name];
      else process.env[name] = saved[i];
  }
});
