// What makes a recording usable, tested directly.
import { describe, expect, it } from "vitest";
import {
  createRecording,
  parseRecording,
  recordedCalls,
  redactCalls,
  replayable,
} from "../src/recording.js";
import { mergeRules, redactArtifacts, redactRaw } from "../src/redact.js";

const call = (response: unknown = "ok") => ({
  request: "sha256:a",
  kind: "generate" as const,
  response: response as never,
});
const saved = (complete = true, calls: object[] = [call()]) =>
  createRecording({ s: { complete, calls: calls as never } });

/** The parts of a trace that a recording is built from. */
const trace = (
  terminal: { type: string; source?: string; code?: string },
  events: { type: string; call?: object }[],
) =>
  ({
    terminal: {
      type: terminal.type,
      source: terminal.source ?? "adapter",
      messageId: "end",
    },
    events: [
      ...events.map((event, index) => ({
        message: {
          type: event.type,
          operationId: `op${Math.floor(index / 2)}`,
          payload: event.call
            ? { metadata: { "causign.call": event.call } }
            : {},
        },
      })),
      {
        message: {
          id: "end",
          type: terminal.type,
          payload: { error: { code: terminal.code } },
        },
      },
    ],
  }) as never;
const done = [
  { type: "model.started" },
  { type: "model.completed", call: call() },
];

describe("recording completeness", () => {
  it.each([
    ["a completed run", { type: "run.completed" }, true],
    ["a failed run", { type: "run.failed" }, true],
    [
      "a run ended by the provider",
      { type: "run.errored", code: "provider-timeout" },
      true,
    ],
    ["a run ended by anything else", { type: "run.errored" }, false],
    [
      "a run the runner ended",
      { type: "run.completed", source: "runner" },
      false,
    ],
  ])("of %s", (_name, terminal, complete) => {
    expect(recordedCalls(trace(terminal, done), []).complete).toBe(complete);
  });
  it("is not complete when a call has no outcome", () => {
    const events = [...done, { type: "model.started" }];
    expect(
      recordedCalls(trace({ type: "run.completed" }, events), []).complete,
    ).toBe(false);
  });
  it("marks what is too large to be sent again", () => {
    const big = call("x".repeat(500_000));
    const events = [0, 1].flatMap(() => [
      { type: "model.started" },
      { type: "model.completed", call: big },
    ]);
    const { calls } = recordedCalls(
      trace({ type: "run.completed" }, events),
      [],
    );
    expect(calls.map((c) => c.unreplayable)).toEqual([
      undefined,
      "the recorded responses are too large to replay",
    ]);
  });
});

describe("reading a recording", () => {
  const text = (recording: object) => JSON.stringify(recording);
  it("gives back what was written", () => {
    expect(replayable(parseRecording(text(saved())), "s")).toEqual([call()]);
  });
  it.each([
    ["cut short", text(saved()).slice(0, -20), "JSON"],
    ["edited", text(saved()).replace('"ok"', '"no"'), "integrity"],
    ["another version", text({ ...saved(), schemaVersion: "2" }), "version"],
    [
      "without a completeness",
      text(createRecording({ s: { calls: [] } as never })),
      "completeness",
    ],
  ])("refuses a file %s", (_name, content, message) => {
    expect(() => parseRecording(content)).toThrow(message);
  });
  it.each([
    ["a scenario it does not hold", saved(), "other", "not in the recording"],
    ["an incomplete scenario", saved(false), "s", "incomplete"],
    [
      "a call that cannot be replayed",
      saved(true, [{ request: "r", kind: "generate", unreplayable: "why" }]),
      "s",
      "because why",
    ],
  ])("refuses to replay %s", (_name, recording, id, message) => {
    expect(() => replayable(recording, id)).toThrow(message);
  });
  it("drops a response that held a secret", () => {
    const [kept, dropped] = redactCalls(
      [call(), call("my-secret-value")],
      ["my-secret-value"],
    );
    expect(kept).toEqual(call());
    expect(dropped).toEqual({
      request: "sha256:a",
      kind: "generate",
      unreplayable: "a secret was removed from the response",
    });
  });
});

describe("redaction helpers", () => {
  it("joins rule sets without repeating a rule", () => {
    expect(mergeRules(undefined, undefined)).toBeUndefined();
    expect(
      mergeRules(
        { values: ["a"] },
        { values: ["a", "b"], fields: ["password"] },
      ),
    ).toEqual({ values: ["a", "b"], fields: ["password"] });
  });
  it("removes a token however its slashes are written", () => {
    expect(redactRaw("k=tok\\/tail", ["tok/tail", "tok"])).not.toContain(
      "tail",
    );
    expect(redactRaw("a\\/b clean", ["secret"])).toBe("a\\/b clean");
  });
  it("applies what a suite learned to everything it saved", () => {
    const plans = new Map([
      [
        "s",
        {
          input: "late-secret",
          agent: { command: "node", args: [], env: {} },
          interceptions: [],
          approvalDecisions: [],
          assertions: [],
          evaluators: {},
          metadata: { "causign.scenario": "sha256:late-secret" },
        } as never,
      ],
    ]);
    redactArtifacts(plans, new Map(), ["late-secret"]);
    const plan = plans.get("s") as unknown as {
      input: string;
      metadata: Record<string, string>;
    };
    expect(plan.input).toBe("[redacted]");
    // Our own digests are not data.
    expect(plan.metadata["causign.scenario"]).toBe("sha256:late-secret");
  });
});
