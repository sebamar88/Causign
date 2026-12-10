import { createHash } from "node:crypto";
import { APICallError } from "ai";
import { canonicalJson, type JsonValue } from "@causign/protocol";

const maxResponseBytes = 262144;

/** Identifies a model request. Headers and the abort signal are left out: they
 * carry credentials and run state, not what was asked. */
export function requestDigest(
  kind: "generate" | "stream",
  model: { provider: string; modelId: string },
  params: object,
): string {
  const {
    abortSignal: _signal,
    headers: _headers,
    includeRawChunks: _raw,
    ...asked
  } = params as Record<string, unknown>;
  const request = JSON.parse(
    JSON.stringify({
      kind,
      provider: model.provider,
      model: model.modelId,
      ...asked,
    }),
  ) as JsonValue;
  return `sha256:${createHash("sha256").update(canonicalJson(request)).digest("hex")}`;
}

/** The JSON form of a response, or why it cannot be replayed faithfully. */
export function recorded(
  response: unknown,
  parts: readonly { type: string }[],
): { response: JsonValue } | { unreplayable: string } {
  if (parts.some((part) => part.type.endsWith("file")))
    return { unreplayable: "the response contains a file" };
  const text = JSON.stringify(response);
  return Buffer.byteLength(text) > maxResponseBytes
    ? { unreplayable: "the response is too large to record" }
    : { response: JSON.parse(text) as JsonValue };
}

/** What failure classification reads, gathered along the chain of causes. */
export function recordedError(error: unknown): JsonValue {
  const found: Record<string, JsonValue> = {
    name: error instanceof Error ? error.name : "Error",
    message: error instanceof Error ? error.message : String(error),
  };
  let current: any = error;
  for (
    let depth = 0;
    current && depth < 5;
    depth++, current = current.lastError ?? current.cause
  )
    for (const key of ["statusCode", "status", "code", "isRetryable"])
      if (["string", "number", "boolean"].includes(typeof current[key]))
        found[key] ??= current[key];
  return found;
}

export function replayedError(error: any): Error {
  if (error.name === "AI_APICallError")
    return new APICallError({
      message: error.message,
      url: "https://replayed.invalid",
      requestBodyValues: {},
      statusCode: error.statusCode,
      isRetryable: error.isRetryable,
    });
  return Object.assign(new Error(error.message), error);
}

/** JSON turns the response time into text; the SDK expects a Date. */
export function revived(value: any): any {
  if (value?.timestamp !== undefined)
    value.timestamp = new Date(value.timestamp);
  return value;
}
