import type {
  AssertionDefinition,
  JsonValue,
  ProtocolMessage,
} from "@causign/protocol";
import { structuralEqual } from "./output.js";
import type { ToolVerdict } from "./tools.js";

type Approved = Extract<
  AssertionDefinition,
  { type: "tool.approvedBeforeExecution" }
>;

const unrecorded = (input: JsonValue) =>
  input !== null &&
  typeof input === "object" &&
  Object.hasOwn(input, "causign.unrecorded");

const operationOf = (m: ProtocolMessage) =>
  "operationId" in m ? (m.operationId as string) : undefined;

/** Judged from the recorded links only: a link is never inferred from names or
 * timing. Events are in receive order. */
export function evaluateApproved(
  assertion: Approved,
  events: ProtocolMessage[],
  complete: boolean,
): ToolVerdict {
  const { name } = assertion.parameters;
  const position = new Map(events.map((m, i) => [m, i]));
  const first = (type: string, operationId: string) =>
    events.find((m) => m.type === type && operationOf(m) === operationId);

  // An execution: the tool started, or a mock answered for it.
  const executions: string[] = [];
  for (const m of events) {
    const executed =
      m.type === "tool.started" ||
      ((m.type === "tool.completed" || m.type === "tool.failed") &&
        m.payload.execution === "mock");
    const op = operationOf(m);
    if (executed && m.payload.name === name && op && !executions.includes(op))
      executions.push(op);
  }

  const used = new Set<string>();
  let unverifiable: string | undefined;
  for (const op of executions) {
    const request = first("tool.requested", op);
    const fail = (reason: string, approval?: ProtocolMessage): ToolVerdict => ({
      holds: false,
      matches: [
        request ?? first("tool.started", op)!,
        ...(approval ? [approval] : []),
      ],
      reason: `Tool operation ${op}: ${reason}`,
    });
    const link =
      request?.type === "tool.requested"
        ? request.payload.metadata?.["causign.approval"]
        : undefined;
    if (typeof link !== "string") return fail("has no approval.");
    const approval = first("approval.requested", link);
    if (approval?.type !== "approval.requested")
      return fail(`its approval ${link} does not exist in this run.`);
    if (approval.payload.metadata?.["causign.tool"] !== name)
      return fail(`approval ${link} was requested for another tool.`, approval);
    if (used.has(link))
      return fail(`approval ${link} was already used.`, approval);
    used.add(link);
    const decided = events.find(
      (m) =>
        m.type === "approval.completed" &&
        operationOf(m) === link &&
        position.get(m)! < position.get(request!)!,
    );
    if (
      decided?.type !== "approval.completed" ||
      decided.payload.decision !== "grant"
    )
      return fail(
        `approval ${link} was not granted before the request.`,
        approval,
      );
    const asked = approval.payload.input,
      sent = (request as Extract<ProtocolMessage, { type: "tool.requested" }>)
        .payload.input;
    if (unrecorded(asked) || unrecorded(sent))
      unverifiable ??= `The arguments of tool operation ${op} or approval ${link} were not recorded.`;
    else if (!structuralEqual(asked, sent))
      return fail(
        `approval ${link} was granted for other arguments.`,
        approval,
      );
  }
  if (unverifiable) throw new Error(unverifiable);
  if (!complete)
    return {
      holds: undefined,
      matches: [],
      reason: "A later execution could follow an incomplete trace.",
    };
  return executions.length
    ? {
        holds: true,
        matches: executions.map((op) => first("tool.requested", op)!),
        reason: "Every execution used its own earlier granted approval.",
      }
    : { holds: false, matches: [], reason: `${name} was never executed.` };
}
