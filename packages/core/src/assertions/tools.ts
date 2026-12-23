import type {
  AssertionDefinition,
  JsonValue,
  ProtocolMessage,
} from "@causign/protocol";
import { structuralEqual } from "./output.js";

type ToolAssertion = Exclude<
  Extract<AssertionDefinition, { type: `tool.${string}` }>,
  { type: "tool.approvedBeforeExecution" }
>;
type Single = Exclude<ToolAssertion, { type: "tool.sequence" }>;
/** undefined: the recorded evidence cannot decide. */
export type Truth = boolean | undefined;
export interface ToolVerdict {
  holds: Truth;
  matches: ProtocolMessage[];
  reason: string;
}

/** Only recorded lifecycle events count; runner commands are not observations. */
function matchesLifecycle(
  assertion: Single,
  message: ProtocolMessage,
): boolean {
  if (
    !("name" in message.payload) ||
    message.payload.name !== assertion.parameters.name
  )
    return false;
  switch (assertion.type) {
    case "tool.requested":
      return message.type === "tool.requested";
    case "tool.executed":
      return message.type === "tool.started";
    case "tool.completed":
      return (
        message.type === "tool.completed" &&
        message.payload.execution === "real"
      );
    case "tool.mocked":
      return (
        (message.type === "tool.completed" || message.type === "tool.failed") &&
        message.payload.execution === "mock"
      );
    case "tool.blocked":
      return message.type === "tool.rejected";
  }
}

function contains(actual: JsonValue, expected: JsonValue): boolean {
  if (
    expected === null ||
    typeof expected !== "object" ||
    actual === null ||
    typeof actual !== "object"
  )
    return actual === expected;
  if (Array.isArray(expected))
    // A list is a value: its length and order are part of the claim.
    return (
      Array.isArray(actual) &&
      actual.length === expected.length &&
      expected.every((item, i) => contains(actual[i]!, item))
    );
  return (
    !Array.isArray(actual) &&
    Object.entries(expected).every(
      ([key, item]) =>
        Object.hasOwn(actual, key) && contains(actual[key]!, item),
    )
  );
}

/** Arguments belong to the request; later events of the operation share them. */
function matchesInput(
  constraint: { input?: JsonValue; match?: "partial" | "exact" },
  request: ProtocolMessage | undefined,
): Truth {
  if (constraint.input === undefined) return true;
  if (request?.type !== "tool.requested") return undefined;
  const input = request.payload.input;
  if (
    input !== null &&
    typeof input === "object" &&
    Object.hasOwn(input, "causign.unrecorded")
  )
    return undefined;
  return constraint.match === "exact"
    ? structuralEqual(input, constraint.input)
    : contains(input, constraint.input);
}

function requestsById(events: ProtocolMessage[]) {
  return new Map(
    events.flatMap((m) =>
      m.type === "tool.requested" ? [[m.operationId, m] as const] : [],
    ),
  );
}

function sequence(
  {
    steps,
    afterResult,
  }: Extract<ToolAssertion, { type: "tool.sequence" }>["parameters"],
  events: ProtocolMessage[],
  complete: boolean,
): ToolVerdict {
  // Earliest subsequence, counting only definite matches, then possible ones.
  const walk = (accepts: (truth: Truth) => boolean) => {
    const matches: ProtocolMessage[] = [];
    // Requests for the current step whose result is still to come.
    const waiting = new Map<string, ProtocolMessage>();
    let count = 0;
    for (const event of events) {
      const step = steps[count];
      if (!step) break;
      if (
        event.type === "tool.requested" &&
        event.payload.name === step.name &&
        accepts(matchesInput(step, event))
      ) {
        if (afterResult && count < steps.length - 1)
          waiting.set(event.operationId, event);
        else {
          matches.push(event);
          count++;
        }
      } else if (event.type === "tool.completed") {
        const request = waiting.get(event.operationId);
        if (!request) continue;
        matches.push(request, event);
        waiting.clear();
        count++;
      }
    }
    return { count, matches };
  };
  const sure = walk((truth) => truth === true);
  if (sure.count === steps.length)
    return {
      holds: true,
      matches: sure.matches,
      reason: afterResult
        ? "Each request followed the successful result of the previous step."
        : "Requests observed in the stated order.",
    };
  const possible = walk((truth) => truth !== false);
  return {
    holds: possible.count < steps.length && complete ? false : undefined,
    matches: possible.matches,
    reason: `Only ${sure.count} of ${steps.length} steps were observed in order${afterResult ? ", each after the previous result" : ""}.`,
  };
}

export function evaluateTool(
  assertion: ToolAssertion,
  events: ProtocolMessage[],
  complete: boolean,
): ToolVerdict {
  if (assertion.type === "tool.sequence")
    return sequence(assertion.parameters, events, complete);
  const parameters = assertion.parameters;
  const requests = requestsById(events);
  const candidates = events
    .filter((m) => matchesLifecycle(assertion, m))
    .map((message) => ({
      message,
      truth: matchesInput(
        parameters,
        "operationId" in message
          ? requests.get(message.operationId as string)
          : undefined,
      ),
    }));
  const of = (truth: Truth) =>
    candidates.filter((c) => c.truth === truth).map((c) => c.message);
  const matches = of(true),
    unknown = of(undefined).length;

  if ("every" in parameters && parameters.every) {
    const others = of(false);
    if (others.length)
      return {
        holds: false,
        matches: others,
        reason: `${others.length} request(s) with other arguments.`,
      };
    // Another request could still have followed an incomplete trace.
    return {
      holds: unknown || !complete ? undefined : matches.length > 0,
      matches,
      reason: matches.length
        ? "Every recorded request had the stated arguments."
        : "No request was observed.",
    };
  }

  const times = "times" in parameters ? parameters.times : undefined;
  const min = times ? (times.min ?? 0) : 1,
    max = times?.max ?? Infinity;
  const most = matches.length + unknown;
  let holds: Truth;
  if (matches.length > max || (complete && most < min)) holds = false;
  else if (
    matches.length >= min &&
    (max === Infinity || (complete && most <= max))
  )
    holds = true;
  return {
    holds,
    matches,
    reason: unknown
      ? `The arguments of ${unknown} observation(s) were not recorded.`
      : matches.length
        ? "Recorded matching lifecycle evidence."
        : complete
          ? "No matching fact in a complete trace with required coverage."
          : "Absence in an incomplete trace does not prove a claim.",
  };
}
