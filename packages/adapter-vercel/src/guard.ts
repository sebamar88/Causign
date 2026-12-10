import { AsyncLocalStorage } from "node:async_hooks";
import { registerTelemetry, type ToolSet } from "ai";
import type { AgentContext } from "@causign/sdk";
import type { VercelModel } from "./events.js";

/* While recording or replaying, no model call may happen outside the recording.
 * One run is served by one process, so nothing here is undone: work left behind
 * by the handler must not reach a provider either. */

const modelCall = new AsyncLocalStorage<{ instrumented: boolean }>();
const toolCall = new AsyncLocalStorage<true>();
let report: (() => void) | undefined;
let registered = false;

/** Called by the instrumented model. */
export function instrumented(): void {
  const call = modelCall.getStore();
  if (call) call.instrumented = true;
}

/** Ends the run when the AI SDK calls any other model. A call whose telemetry
 * is replaced or disabled is not seen here. */
export function watchModelCalls(context: AgentContext): void {
  report = () =>
    context.unobservable!(
      "A model call did not go through the instrumented model, so it is not part of the recording. Use the model passed to your function",
    );
  if (registered) return;
  registered = true;
  registerTelemetry({
    executeLanguageModelCall: ({ execute }) => {
      const call = { instrumented: false };
      return modelCall.run(call, async () => {
        try {
          return await execute();
        } finally {
          if (!call.instrumented) report?.();
        }
      });
    },
  });
}

/** A replay reaches no provider: not through the original model object, and not
 * through any other client built on `fetch`. Tools keep the network. */
export function closeProviders(
  model: VercelModel,
  context: AgentContext,
): void {
  const target = model as unknown as Record<string, unknown>;
  for (const name of ["doGenerate", "doStream"])
    target[name] = () =>
      context.unobservable!(
        "Model replay: the agent called the original model, which would have reached the provider. Use the model passed to your function",
      );
  const open = globalThis.fetch;
  globalThis.fetch = async (input, init) =>
    toolCall.getStore()
      ? open(input, init)
      : context.unobservable!(
          "Model replay: network access outside a tool, which could reach a model provider. Move it into a tool",
        );
}

export function allowNetworkInTools(tools: ToolSet): ToolSet {
  return Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => {
      const execute = tool.execute as
        ((...args: unknown[]) => unknown) | undefined;
      return [
        name,
        execute
          ? {
              ...tool,
              execute: (...args: unknown[]) =>
                toolCall.run(true, () => execute.apply(tool, args)),
            }
          : tool,
      ];
    }),
  ) as ToolSet;
}
