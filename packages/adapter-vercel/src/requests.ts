import type { ToolSet } from "ai";
import type { AgentContext } from "@causign/sdk";

/** Finish reasons after which the AI SDK runs no tool, whoever defined it. */
const unexecutable = new Set(["length", "content-filter", "error"]);
interface Requested {
  id: string;
  name: string;
  input: string;
}
/** The AI SDK calls execute only for calls it accepts. Invalid arguments, unknown
 * names and some finish reasons never get there, yet the model did ask. This
 * ledger compares what the model requested with what reached execute. */
export function createRequestLedger(tools: ToolSet, context: AgentContext) {
  const pending: Requested[] = [];
  let invalid = new Set<string>();
  let finishReason = "unknown";
  return {
    /** One part of a model response, before the SDK acts on it. */
    add(part: any) {
      if (part.providerExecuted)
        context.unobservable(
          "The model provider executed a tool itself; Causign cannot observe or control it",
        );
      if (part.type !== "tool-call") return;
      // Calls are matched by id. Without distinct ids an executed call could
      // hide a rejected one.
      if (
        !part.toolCallId ||
        pending.some((call) => call.id === part.toolCallId)
      )
        context.unobservable(
          "The model returned tool calls with a missing or repeated id, so their outcomes cannot be told apart",
        );
      pending.push({
        id: part.toolCallId,
        name: part.toolName,
        input: part.input,
      });
    },
    finished(reason: string) {
      finishReason = reason;
    },
    /** A call reached the instrumented execute, which records it itself. */
    executed(id: string, name: string) {
      const index = pending.findIndex(
        (call) => call.id === id && call.name === name,
      );
      if (index < 0)
        context.unobservable(
          "A tool executed that does not match any request in the model response",
        );
      pending.splice(index, 1);
    },
    /** Remembers which calls the SDK judged invalid. Must not throw: the SDK
     * discards exceptions from the callback that supplies this. */
    markInvalid(ids: Iterable<string>) {
      invalid = new Set(ids);
    },
    /** Records every remaining request as rejected before execution. Call from
     * code whose exceptions reach the handler. */
    settle() {
      while (pending.length) {
        const call = pending[0];
        let why: string;
        if (invalid.has(call.id))
          why = Object.hasOwn(tools, call.name)
            ? "invalid-arguments: the arguments failed to parse or validate"
            : "unknown-tool: the model requested a tool that is not registered";
        else if (unexecutable.has(finishReason))
          why = `not-executed: the AI SDK did not execute this call (finish reason ${finishReason})`;
        // Nothing says it did not run: calling it rejected could hide a real
        // execution, for example of a tool object that was not instrumented.
        else
          context.unobservable(
            "A tool call was neither run through the instrumented tools nor reported invalid. Give the model only the tools passed to your function, and pass onStepEnd",
          );
        let input: unknown = call.input;
        try {
          input = JSON.parse(call.input);
        } catch {
          // Unparseable arguments are recorded as the original text.
        }
        try {
          // An absurd name must not make the record too large to send.
          context.declineTool(
            call.name.slice(0, 512) || "(unnamed tool)",
            input,
            why,
          );
        } catch {
          context.unobservable("A rejected tool request could not be recorded");
        }
        pending.shift();
      }
    },
  };
}
export type RequestLedger = ReturnType<typeof createRequestLedger>;
