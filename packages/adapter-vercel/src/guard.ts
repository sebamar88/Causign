import { AsyncLocalStorage } from "node:async_hooks";
import { registerTelemetry } from "ai";
import type { AgentContext } from "@causign/sdk";
import type { VercelModel } from "./events.js";

/* While recording or replaying, no model call may happen outside the recording.
 * One run is served by one process, so nothing here is undone: work left behind
 * by the handler must not reach a provider either. */

const modelCall = new AsyncLocalStorage<{ instrumented: boolean }>();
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

/** Where Node's `fetch` looks up its dispatcher on every request. */
const dispatchers = [1, 2].map((version) =>
  Symbol.for(`undici.globalDispatcher.${version}`),
);

/** A replay is offline: not the original model object, and no `fetch` except
 * `data:`, inside tools too. A provider reached from a tool looks like any other
 * request. The dispatcher covers a `fetch` that was taken before the replay.
 * `node:http`, sockets and a client with its own dispatcher are not covered. */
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
  const refuse = (): never =>
    context.unobservable!(
      "Model replay: network access, which could reach a model provider. Mock the tool that needs it, or turn off what sends it",
    );
  const open = globalThis.fetch;
  globalThis.fetch = async (input, init) =>
    String(input instanceof Request ? input.url : input).startsWith("data:")
      ? open(input, init)
      : refuse();
  for (const key of dispatchers)
    (globalThis as any)[key] = { dispatch: refuse };
}
