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

/** Headers an application may act on. The rest can carry credentials. */
const keptHeader = /^(retry-after(-ms)?|x-should-retry|x-ratelimit-.*)$/i;
const errorFields = [
  "statusCode",
  "status",
  "code",
  "isRetryable",
  "responseBody",
  "data",
] as const;

/** The error and its chain of causes, as far as classification and a handler
 * can read it. Flattening the chain would change which cause wins. */
function describeError(error: any, depth: number): Record<string, JsonValue> {
  const found: Record<string, JsonValue> = {
    name: typeof error?.name === "string" ? error.name : "Error",
    message: typeof error?.message === "string" ? error.message : String(error),
  };
  for (const key of errorFields)
    if (error?.[key] !== undefined)
      try {
        found[key] = JSON.parse(JSON.stringify(error[key])) as JsonValue;
      } catch {
        // A value JSON cannot hold is not part of the recorded error.
      }
  const headers = Object.entries(error?.responseHeaders ?? {}).filter(
    ([name]) => keptHeader.test(name),
  );
  if (headers.length)
    found.responseHeaders = Object.fromEntries(headers) as JsonValue;
  // Classification follows `lastError ?? cause`, so a primitive ends the chain
  // there and must end it here too.
  for (const link of ["lastError", "cause"]) {
    const next = error?.[link];
    if (depth >= 4 || next === undefined || next === null) continue;
    found[link] =
      typeof next === "object"
        ? describeError(next, depth + 1)
        : (String(next) as JsonValue);
  }
  return found;
}

export function recordedError(
  error: unknown,
): { error: JsonValue } | { unreplayable: string } {
  const found = describeError(error, 0);
  return Buffer.byteLength(JSON.stringify(found)) > maxResponseBytes
    ? { unreplayable: "the error is too large to record" }
    : { error: found };
}

export function replayedError(recorded: any): Error {
  const { name, message, lastError, cause, ...fields } = recorded;
  const revive = (link: unknown) =>
    typeof link === "object" ? replayedError(link) : link;
  const options = cause !== undefined ? { cause: revive(cause) } : {};
  const error: any =
    name === "AI_APICallError"
      ? new APICallError({
          message,
          url: "https://replayed.invalid",
          requestBodyValues: {},
          ...fields,
          ...options,
        })
      : Object.assign(new Error(message, options), { name });
  Object.assign(error, fields);
  if (lastError !== undefined) error.lastError = revive(lastError);
  return error as Error;
}

/** JSON turns the response time into text; the SDK expects a Date. */
export function revived(value: any): any {
  if (value?.timestamp !== undefined)
    value.timestamp = new Date(value.timestamp);
  return value;
}
