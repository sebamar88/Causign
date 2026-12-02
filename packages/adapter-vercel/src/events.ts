import { wrapLanguageModel } from "ai";
import type { AgentContext } from "@causign/sdk";
import type { Usage } from "@causign/protocol";
export type VercelModel = Parameters<typeof wrapLanguageModel>[0]["model"];
export interface ModelObserver {
  /** A new response begins; earlier tool calls have had their chance to run. */
  started?: () => void;
  /** Called before the SDK can act on the part. */
  part?: (part: any) => void;
  finished?: (finishReason: string) => void;
}
const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
export function observeModel(
  model: VercelModel,
  context: AgentContext,
  observer: ModelObserver = {},
): {
  model: ReturnType<typeof wrapLanguageModel>;
  reportUsage(): void;
  /** The error of the last model call, if that call failed. */
  failure(): { error: unknown } | undefined;
  calls(): number;
  /** Streams that have neither finished nor failed. */
  openStreams(): number;
} {
  let failed: { error: unknown } | undefined;
  let calls = 0,
    open = 0;
  let inputTokens = 0,
    outputTokens = 0,
    inputKnown = true,
    outputKnown = true;
  const start = (current: { modelId: string; provider: string }) => {
    calls++;
    observer.started?.();
    return context.modelStarted({
      model: current.modelId,
      provider: current.provider,
    });
  };
  const fail = (operation: string, error: unknown) => {
    failed = { error };
    if (!context.signal.aborted) context.modelFailed(operation, message(error));
  };
  const complete = (operation: string, text: string[], result: any) => {
    failed = undefined;
    const usage: Usage = {};
    if (result.usage.inputTokens.total !== undefined) {
      usage.inputTokens = result.usage.inputTokens.total;
      inputTokens += result.usage.inputTokens.total;
    } else inputKnown = false;
    if (result.usage.outputTokens.total !== undefined) {
      usage.outputTokens = result.usage.outputTokens.total;
      outputTokens += result.usage.outputTokens.total;
    } else outputKnown = false;
    if (usage.inputTokens !== undefined && usage.outputTokens !== undefined)
      usage.totalTokens = usage.inputTokens + usage.outputTokens;
    context.modelCompleted(operation, { output: text, usage });
    observer.finished?.(result.finishReason.unified);
  };
  const wrapped = wrapLanguageModel({
    model,
    middleware: {
      wrapGenerate: async ({ doGenerate, model }) => {
        const operation = start(model);
        let result;
        try {
          result = await doGenerate();
        } catch (error) {
          fail(operation, error);
          throw error;
        }
        result.content.forEach((part) => observer.part?.(part));
        complete(
          operation,
          result.content.flatMap((p) => (p.type === "text" ? [p.text] : [])),
          result,
        );
        return result;
      },
      wrapStream: async ({ doStream, model }) => {
        const operation = start(model);
        let result;
        try {
          result = await doStream();
        } catch (error) {
          fail(operation, error);
          throw error;
        }
        open++;
        let settled = false;
        const settle = () => {
          settled = true;
          open--;
        };
        const text: string[] = [];
        const reader = result.stream.getReader();
        const stream: typeof result.stream = new ReadableStream({
          async pull(controller) {
            let next;
            try {
              next = await reader.read();
            } catch (error) {
              if (!settled) {
                settle();
                fail(operation, error);
              }
              throw error;
            }
            if (next.done) {
              if (!settled) {
                settle();
                fail(operation, new Error("The model stream ended unfinished"));
              }
              controller.close();
              return;
            }
            const part = next.value;
            if (part.type === "text-delta") text.push(part.delta);
            if (!settled && part.type === "error") {
              settle();
              fail(operation, part.error);
            }
            // Recorded first: the SDK may execute a tool as soon as it sees it.
            observer.part?.(part);
            if (!settled && part.type === "finish") {
              settle();
              complete(operation, text.length ? [text.join("")] : [], part);
            }
            controller.enqueue(part);
          },
          cancel: (reason) => reader.cancel(reason),
        });
        return { ...result, stream };
      },
    },
  });
  return {
    model: wrapped,
    failure: () => failed,
    calls: () => calls,
    openStreams: () => open,
    reportUsage() {
      context.reportUsage({
        ...(inputKnown ? { inputTokens } : {}),
        ...(outputKnown ? { outputTokens } : {}),
        ...(inputKnown && outputKnown
          ? { totalTokens: inputTokens + outputTokens }
          : {}),
      });
    },
  };
}
