import { describe, it, expect } from "vitest";
import { negotiate } from "../src/capabilities.js";
import { ProtocolSession } from "../src/lifecycle.js";
import type { AdapterReady, ProtocolMessage } from "../src/generated.js";

let sequence = 0;
const frame = (
  type: string,
  payload: unknown = {},
  fields: Record<string, string> = {},
) =>
  ({
    protocol: "causign/1",
    id: `all_${++sequence}`,
    timestamp: "2026-09-30T00:00:00Z",
    type,
    payload,
    ...fields,
  }) as ProtocolMessage;
const legacy = [
  "observe.toolRequests",
  "observe.toolExecution",
  "observe.toolResults",
  "observe.toolRejections",
  "intercept.tools",
];
const modern = [...legacy, "intercept.all"];

function open(capabilities: string[], interceptAll: boolean, mocked = false) {
  const session = new ProtocolSession();
  const hello = frame("hello", { supportedVersions: ["causign/1"] });
  session.accept(hello, "runner");
  session.accept(
    frame(
      "adapter.ready",
      {
        adapter: { name: "f", version: "1" },
        supportedVersions: ["causign/1"],
        capabilities,
      },
      { correlationId: hello.id },
    ),
    "adapter",
  );
  const configure = frame("configure", { protocol: "causign/1" });
  session.accept(configure, "runner");
  session.accept(
    frame("adapter.configured", {}, { correlationId: configure.id }),
    "adapter",
  );
  const start = frame(
    "run.start",
    {
      input: null,
      interceptions: mocked
        ? [
            {
              type: "tool",
              name: "pay",
              response: { kind: "result", value: 1 },
            },
          ]
        : [],
      approvalDecisions: [],
      limits: { scenarioTimeoutMs: 1000 },
      ...(interceptAll ? { interceptAll: true } : {}),
    },
    { runId: "r" },
  );
  session.accept(start, "runner");
  session.accept(
    frame("run.started", {}, { runId: "r", correlationId: start.id }),
    "adapter",
  );
  const op = { runId: "r", operationId: "o" };
  const adapter = (type: string, payload: unknown) =>
    session.accept(frame(type, payload, op), "adapter");
  const request = (intercepted: boolean) => {
    const message = frame(
      "tool.requested",
      { name: "pay", input: null, intercepted },
      op,
    );
    session.accept(message, "adapter");
    return message;
  };
  const decide = (type: string, payload: unknown, correlationId: string) =>
    session.accept(frame(type, payload, { ...op, correlationId }), "runner");
  return { session, adapter, request, decide };
}
const rejection = { name: "pay", source: "adapter", reason: "invalid" };
const done = { name: "pay", output: 1, execution: "real" };

describe("intercept.all negotiation", () => {
  const ready = (capabilities: string[]) =>
    frame(
      "adapter.ready",
      {
        adapter: { name: "f", version: "1" },
        supportedVersions: ["causign/1"],
        capabilities,
      },
      { correlationId: "h" },
    ) as AdapterReady;
  it.each([
    "intercept.tools",
    "observe.toolRejections",
    "observe.toolRequests",
  ])("is malformed without %s", (dependency) => {
    expect(
      negotiate(ready(modern.filter((c) => c !== dependency)), []).status,
    ).toBe("ERROR");
  });
  it("cannot be requested from an adapter that does not advertise it", () => {
    expect(() => open(legacy, true)).toThrow("intercept.all");
  });
});

describe("intercept.all lifecycle", () => {
  it("requires every request to be intercepted", () => {
    const s = open(modern, true);
    s.request(true);
    expect(() => s.adapter("tool.started", { name: "pay" })).toThrow(
      "Explicit proceed required",
    );
    expect(() => s.adapter("tool.completed", done)).toThrow();
  });
  it.each([
    ["tool.started", { name: "pay" }],
    ["tool.completed", done],
    [
      "tool.failed",
      { name: "pay", error: { message: "x" }, execution: "real" },
    ],
    ["tool.completed", { ...done, execution: "mock" }],
  ])("a declined request cannot reach %s", (type, payload) => {
    const s = open(modern, true);
    s.request(false);
    expect(() => s.adapter(type as string, payload)).toThrow(
      "can only be rejected",
    );
  });
  it("allows rejecting a declined request without a runner decision", () => {
    const s = open(modern, false, true);
    s.request(false);
    expect(() => s.adapter("tool.rejected", rejection)).not.toThrow();
  });
  it("does not let an adapter impersonate a runner block", () => {
    const s = open(modern, true);
    s.request(false);
    expect(() =>
      s.adapter("tool.rejected", { ...rejection, source: "causign" }),
    ).toThrow("Missing runner rejection");
  });
  it("rejects a runner decision for a declined request", () => {
    const s = open(modern, true);
    const request = s.request(false);
    expect(() => s.decide("tool.proceed", {}, request.id)).toThrow();
  });
  it("keeps a declined request unresolved until it is rejected", () => {
    const s = open(modern, true);
    s.request(false);
    expect(() =>
      s.session.accept(frame("run.completed", {}, { runId: "r" }), "adapter"),
    ).toThrow("Unresolved operation");
  });
  it("keeps the original strictness for adapters without the capability", () => {
    const s = open(legacy, false, true);
    expect(() => s.request(false)).toThrow(
      "Interception does not match run selection",
    );
  });
  it("still forbids intercepting an unselected call", () => {
    const s = open(modern, false);
    expect(() => s.request(true)).toThrow(
      "Interception does not match run selection",
    );
  });
});
