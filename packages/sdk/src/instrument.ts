import type {
  JsonValue,
  MessageCreated,
  ModelStarted,
  ModelCompleted,
  Usage,
  ModelControl,
} from "@causign/protocol";
/** An approval for one tool call, as returned by requestToolApproval. */
export interface ToolApproval {
  readonly decision: "grant" | "reject";
}
/** Context belongs to one run. Cooperative handlers must honor signal. */
export interface AgentContext {
  readonly signal: AbortSignal;
  /** With `approval`, records that this call used it. The SDK never blocks a
   * call because of its approval; an approval this run did not issue ends the
   * run as ERROR. */
  callTool(
    name: string,
    input: JsonValue,
    execute: () => Promise<JsonValue>,
    options?: { approval?: ToolApproval },
  ): Promise<JsonValue>;
  rejectTool(
    name: string,
    input: JsonValue,
    rejection: {
      source: "adapter" | "agent" | "policy" | "external";
      reason: string;
    },
  ): never;
  /** Records a tool request that will never execute, for example because its
   * arguments are invalid or the tool is unknown. Does not throw and does not
   * ask the runner for a decision. For adapters. */
  declineTool(name: string, input: unknown, reason: string): void;
  /** Ends the run as ERROR because something happened that cannot be observed,
   * so that no assertion is decided from incomplete evidence. */
  unobservable(reason: string): never;
  requestApproval(input: JsonValue): Promise<"grant" | "reject">;
  /** Asks to approve calling tool `name` with `input`. Pass the result to
   * callTool. Returned for a rejection too. */
  requestToolApproval(name: string, input: JsonValue): Promise<ToolApproval>;
  message(payload: MessageCreated["payload"]): void;
  modelStarted(payload: ModelStarted["payload"]): string;
  modelCompleted(operationId: string, payload: ModelCompleted["payload"]): void;
  modelFailed(
    operationId: string,
    error: JsonValue,
    /** The failure's classification and, while recording, the call. */
    info?: { code?: string; call?: JsonValue },
  ): void;
  /** Provider failures the scenario declares as what it tests. For adapters. */
  readonly expectedProviderFailures?: readonly string[];
  /** Set when the runner records or replays model responses. For adapters. */
  readonly models?: ModelControl;
  reportUsage(usage: Usage): void;
  diagnostic(message: string): void;
}
/** Wrap custom functions explicitly; no global monkey patching. */
export function instrument(
  context: AgentContext,
  name: string,
  execute: (input: JsonValue) => Promise<JsonValue>,
) {
  return (input: JsonValue) =>
    context.callTool(name, input, () => execute(input));
}
