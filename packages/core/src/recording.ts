import { defaultTransportLimits } from "./transport/process.js";
import { isDeepStrictEqual } from "node:util";
import {
  causignVersion,
  validateMessage,
  type RecordedCall,
  type Trace,
} from "@causign/protocol";
import { fingerprint } from "./identity.js";
import { redactDeep } from "./redact.js";

export interface RecordedScenario {
  /** Every model call of a run that finished was recorded. */
  complete: boolean;
  calls: RecordedCall[];
}
export interface Recording {
  schemaVersion: "1";
  causignVersion: string;
  scenarios: Record<string, RecordedScenario>;
  /** Detects accidental edits. It is not a signature. */
  integrity: string;
}
export function createRecording(
  scenarios: Record<string, RecordedScenario>,
): Recording {
  const body = { schemaVersion: "1" as const, causignVersion, scenarios };
  return { ...body, integrity: fingerprint(body) };
}
export function parseRecording(text: string): Recording {
  const value = JSON.parse(text) as Recording;
  const isObject = (item: unknown) =>
    typeof item === "object" && item !== null && !Array.isArray(item);
  if (value?.schemaVersion !== "1")
    throw new Error("Unsupported recording schema version");
  const { integrity, ...body } = value;
  if (integrity !== fingerprint(body))
    throw new Error(
      "The recording does not match its integrity digest; it was edited or damaged. Record it again",
    );
  if (!isObject(value.scenarios))
    throw new Error("The recording has no scenarios object");
  for (const scenario of Object.values(value.scenarios)) {
    if (isObject(scenario) && !Array.isArray(scenario.calls))
      throw new Error("The recording has a scenario without a list of calls");
    if (typeof scenario?.complete !== "boolean")
      throw new Error("The recording has a scenario without a completeness");
    // Checked with the same schema that carries the calls to the agent.
    validateMessage({
      protocol: "causign/1",
      id: "recording",
      timestamp: new Date().toISOString(),
      type: "run.start",
      runId: "recording",
      payload: {
        input: null,
        interceptions: [],
        approvalDecisions: [],
        limits: { scenarioTimeoutMs: 1 },
        models: { mode: "replay", calls: scenario.calls },
      },
    });
  }
  return value;
}
/** The recorded calls of a scenario, or an error saying why there are none. */
export function replayable(
  recording: Recording,
  scenarioId: string,
): RecordedCall[] {
  if (!Object.hasOwn(recording.scenarios, scenarioId))
    throw new Error(`Scenario "${scenarioId}" is not in the recording`);
  const { complete, calls } = recording.scenarios[scenarioId]!;
  if (!complete)
    throw new Error(
      `The recording of "${scenarioId}" is incomplete; record it again`,
    );
  const refused = calls.find((call) => call.unreplayable);
  if (refused)
    throw new Error(
      `The recording of "${scenarioId}" cannot be replayed because ${refused.unreplayable}`,
    );
  return calls;
}
/** A redacted response is not the response: replaying it would change what the
 * agent does, so the call is kept without it. */
export function redactCalls(
  calls: RecordedCall[],
  secrets: readonly string[],
): RecordedCall[] {
  return calls.map((call) =>
    isDeepStrictEqual(redactDeep(call, secrets), call)
      ? call
      : {
          request: call.request,
          kind: call.kind,
          unreplayable: "a secret was removed from the response",
        },
  );
}
/** A replay receives every response in one frame, next to the input. */
const maxRecordedBytes = defaultTransportLimits.maxFrameBytes * 0.75;
function withinOneFrame(calls: RecordedCall[]): RecordedCall[] {
  let bytes = 0;
  return calls.map((call) => {
    bytes += Buffer.byteLength(JSON.stringify(call));
    return bytes <= maxRecordedBytes
      ? call
      : {
          request: call.request,
          kind: call.kind,
          unreplayable: "the recorded responses are too large to replay",
        };
  });
}

/** The model calls of a run, in the order they started. */
export function recordedCalls(
  trace: Trace,
  secrets: readonly string[],
): RecordedScenario {
  const outcomes = new Map<string, RecordedCall | undefined>();
  for (const { message } of trace.events) {
    if (message.type === "model.started")
      outcomes.set(message.operationId, undefined);
    const call =
      message.type === "model.completed"
        ? message.payload.metadata?.["causign.call"]
        : message.type === "model.failed"
          ? (message.payload.error.details as any)?.["causign.call"]
          : undefined;
    if (call && "operationId" in message)
      outcomes.set(message.operationId, call as unknown as RecordedCall);
  }
  const calls = withinOneFrame(
    redactCalls(
      [...outcomes.values()].flatMap((call) => (call ? [call] : [])),
      secrets,
    ),
  );
  // A run that ended on a provider failure ran as far as it could.
  const finished = trace.events.some(
    ({ message }) =>
      message.id === trace.terminal?.messageId &&
      (message.type === "run.completed" ||
        message.type === "run.failed" ||
        (message.type === "run.errored" &&
          (message.payload.error.code ?? "").startsWith("provider-"))),
  );
  return {
    complete:
      trace.terminal?.source === "adapter" &&
      finished &&
      calls.length === outcomes.size,
    calls,
  };
}
