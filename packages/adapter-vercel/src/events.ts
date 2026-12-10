import { wrapLanguageModel } from "ai";
import { providerFailure, type AgentContext } from "@causign/sdk";
import type { JsonValue, Usage } from "@causign/protocol";
import {
  recorded,
  recordedError,
  replayedError,
  requestDigest,
  revived,
} from "./replay.js";
export type VercelModel = Parameters<typeof wrapLanguageModel>[0]["model"];
export interface ModelObserver {
  /** A new response begins; earlier tool calls have had their chance to run. */
  started?: () => void;
  /** Called before the SDK can act on the part. */
  /** The instrumented model is the one being called. */
  instrumented?(): void;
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
  /** Recorded responses that a replay has not used. */
  unusedResponses(): number;
} {
  let failed: { error: unknown } | undefined;
  let calls = 0,
    open = 0;
  let inputTokens = 0,
    outputTokens = 0,
    inputKnown = true,
    outputKnown = true;
  const control = context.models;
  const replaying = control?.mode === "replay" ? control.calls : undefined;
  const recording = control?.mode === "record";
  let used = 0;
  /** What each operation asked for, while recording. */
  const requests = new Map<
    string,
    { request: string; kind: "generate" | "stream" }
  >();
  const start = (current: { modelId: string; provider: string }) => {
    calls++;
    observer.started?.();
    return context.modelStarted({
      model: current.modelId,
      provider: current.provider,
      ...(replaying ? { metadata: { "causign.replayed": true } } : {}),
    });
  };
  const callOf = (operation: string, outcome: object) => {
    const asked = requests.get(operation);
    return asked && ({ ...asked, ...outcome } as unknown as JsonValue);
  };
  const fail = (
    operation: string,
    error: unknown,
    /** The request itself failed, before any part of an answer. */
    outcome: object = recordedError(error),
  ) => {
    failed = { error };
    if (context.signal.aborted) return;
    context.modelFailed(operation, message(error), {
      code: providerFailure(error).code,
      call: callOf(operation, outcome),
    });
  };
  /** The recorded answer to this request. Never calls the provider: a request
   * that was not recorded ends the run. */
  const answer = (
    operation: string,
    kind: "generate" | "stream",
    current: { modelId: string; provider: string },
    params: object,
  ): any => {
    const call = replaying![used++];
    if (!call)
      return context.unobservable(
        "Model replay: the agent made more model calls than were recorded",
      );
    if (call.request !== requestDigest(kind, current, params))
      context.unobservable(
        `Model replay: model call ${used} differs from the recorded request (model, prompt, tools or settings). Record again if the change is intended`,
      );
    if (call.unreplayable)
      context.unobservable(
        `Model replay: this response cannot be replayed because ${call.unreplayable}`,
      );
    if (call.error !== undefined) {
      const error = replayedError(call.error);
      fail(operation, error);
      throw error;
    }
    return structuredClone(call.response);
  };
  const complete = (
    operation: string,
    text: string[],
    result: any,
    outcome?: object,
  ) => {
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
    const call = outcome && callOf(operation, outcome);
    context.modelCompleted(operation, {
      output: text,
      // Replayed tokens were spent when recorded, not by this run.
      ...(replaying
        ? {
            usage: {},
            metadata: { "causign.replayedUsage": { ...usage } as JsonValue },
          }
        : { usage }),
      ...(call ? { metadata: { "causign.call": call } } : {}),
    });
    observer.finished?.(result.finishReason.unified);
  };
  const wrapped = wrapLanguageModel({
    model,
    middleware: {
      wrapGenerate: async ({ doGenerate, model, params }) => {
        observer.instrumented?.();
        const operation = start(model);
        if (recording)
          requests.set(operation, {
            request: requestDigest("generate", model, params),
            kind: "generate",
          });
        let result: Awaited<ReturnType<typeof doGenerate>>;
        if (replaying) {
          result = answer(operation, "generate", model, params);
          revived(result.response);
        } else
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
          recording
            ? recorded(
                {
                  content: result.content,
                  finishReason: result.finishReason,
                  usage: result.usage,
                  warnings: result.warnings,
                  providerMetadata: result.providerMetadata,
                  // Without headers and bodies, which can carry credentials.
                  response: result.response && {
                    id: result.response.id,
                    modelId: result.response.modelId,
                    timestamp: result.response.timestamp,
                  },
                },
                result.content,
              )
            : undefined,
        );
        return result;
      },
      wrapStream: async ({ doStream, model, params }) => {
        observer.instrumented?.();
        const operation = start(model);
        if (recording)
          requests.set(operation, {
            request: requestDigest("stream", model, params),
            kind: "stream",
          });
        let result: Awaited<ReturnType<typeof doStream>>;
        if (replaying) {
          // The recorded parts in their order; their timing is not recorded.
          const { parts } = answer(operation, "stream", model, params);
          result = {
            stream: new ReadableStream({
              start(controller) {
                for (const part of parts)
                  controller.enqueue(
                    part.type === "response-metadata" ? revived(part) : part,
                  );
                controller.close();
              },
            }),
          };
        } else
          try {
            result = await doStream();
          } catch (error) {
            fail(operation, error);
            throw error;
          }
        // Replaying only the error would drop what the agent had already read.
        const broken = {
          unreplayable: "the stream failed after it started",
        };
        open++;
        let settled = false;
        const settle = () => {
          settled = true;
          open--;
        };
        const text: string[] = [];
        const parts: any[] = [];
        const reader = result.stream.getReader();
        const stream: typeof result.stream = new ReadableStream({
          async pull(controller) {
            let next;
            try {
              next = await reader.read();
            } catch (error) {
              if (!settled) {
                settle();
                fail(operation, error, broken);
              }
              throw error;
            }
            if (next.done) {
              if (!settled) {
                settle();
                fail(
                  operation,
                  new Error("The model stream ended unfinished"),
                  broken,
                );
              }
              controller.close();
              return;
            }
            const part = next.value;
            if (part.type === "text-delta") text.push(part.delta);
            if (recording && part.type !== "raw") parts.push(part);
            if (!settled && part.type === "error") {
              settle();
              fail(operation, part.error, broken);
            }
            // Recorded first: the SDK may execute a tool as soon as it sees it.
            observer.part?.(part);
            if (!settled && part.type === "finish") {
              settle();
              complete(
                operation,
                text.length ? [text.join("")] : [],
                part,
                recording ? recorded({ parts }, parts) : undefined,
              );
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
    unusedResponses: () => Math.max(0, (replaying?.length ?? 0) - used),
    reportUsage() {
      if (replaying) return context.reportUsage({});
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
