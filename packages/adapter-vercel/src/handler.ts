import type { ToolSet } from "ai";
import type { JsonValue } from "@causign/protocol";
import {
  declaredTools,
  providerFailure,
  type AgentContext,
  type AgentHandler,
} from "@causign/sdk";
import { observeModel, type VercelModel } from "./events.js";
import { validateTools, wrapTools } from "./tools.js";
import { createRequestLedger } from "./requests.js";

export interface VercelAgentRun {
  input: JsonValue;
  /** Use these in place of your own model and tools; calls made with the
   * originals are not observed. */
  model: ReturnType<typeof observeModel>["model"];
  tools: ToolSet;
  signal: AbortSignal;
  context: AgentContext;
  /** Pass as `onStepEnd` so that invalid arguments are named as the reason. */
  onStepEnd: (step: any) => void;
}

/** The instrumented model never calls the provider in a replay. The object the
 * application passed in still would, so its calls end the run instead. */
function guard(model: VercelModel, context: AgentContext): () => void {
  const target = model as unknown as Record<string, unknown>;
  const methods = ["doGenerate", "doStream"].map((name) => {
    const own = Object.getOwnPropertyDescriptor(target, name);
    target[name] = () =>
      context.unobservable(
        "Model replay: the agent called the original model, which would have reached the provider. Use the model passed to your function",
      );
    return () => {
      if (own) Object.defineProperty(target, name, own);
      else delete target[name];
    };
  });
  return () => methods.forEach((undo) => undo());
}

/** Runs your own `generateText`, `streamText` or agent against an instrumented
 * model and tools, and returns whatever your function returns. Model calls are
 * expected one after another. */
export function createVercelHandler(
  options: { model: VercelModel; tools?: ToolSet },
  run: (agent: VercelAgentRun) => Promise<unknown>,
): AgentHandler {
  const tools = options.tools ?? {};
  validateTools(tools);
  const handler: AgentHandler = async (input, context) => {
    // The SDK that serves the agent supplies this context. Without these methods
    // rejected tool requests would vanish and a forbidding assertion would pass.
    if (
      typeof context.declineTool !== "function" ||
      typeof context.unobservable !== "function"
    )
      throw new Error(
        "@causign/adapter-vercel cannot record rejected tool requests with this version of @causign/sdk. Install matching versions of both packages",
      );
    context.signal.throwIfAborted();
    const ledger = createRequestLedger(tools, context);
    const observed = observeModel(options.model, context, {
      started: () => ledger.settle(),
      part: (part) => ledger.add(part),
      finished: (reason) => ledger.finished(reason),
    });
    /** The scenario tests how the agent behaves under this failure. */
    const expected = (error: unknown) =>
      context.expectedProviderFailures?.includes(providerFailure(error).code);
    const restore =
      context.models?.mode === "replay"
        ? guard(options.model, context)
        : () => {};
    let output: unknown;
    try {
      output = await run({
        input,
        model: observed.model,
        tools: wrapTools(tools, context, (id, name) =>
          ledger.executed(id, name),
        ),
        signal: context.signal,
        context,
        onStepEnd: (step) =>
          ledger.markInvalid(
            step.toolCalls
              .filter((call: any) => call.invalid)
              .map((call: any) => call.toolCallId),
          ),
      });
    } catch (error) {
      const failure = observed.failure();
      // A declared failure that escapes is the agent not handling it.
      if (failure && !context.signal.aborted && !expected(failure.error))
        throw providerFailure(failure.error);
      throw error;
    } finally {
      // A failed generation can leave requests that no step reported.
      if (!context.signal.aborted) ledger.settle();
      restore();
    }
    context.signal.throwIfAborted();
    // An application that swallows an outage still could not be judged.
    const failure = observed.failure();
    if (failure && !expected(failure.error))
      throw providerFailure(failure.error);
    if (observed.openStreams())
      context.unobservable(
        "The agent returned before a model stream ended; consume streams before returning",
      );
    if (!observed.calls())
      context.unobservable(
        "The agent never called the instrumented model, so its behavior was not observed",
      );
    if (observed.unusedResponses())
      context.unobservable(
        `Model replay: ${observed.unusedResponses()} recorded model responses were not used`,
      );
    observed.reportUsage();
    return output as JsonValue;
  };
  return Object.assign(handler, { [declaredTools]: Object.keys(tools) });
}
