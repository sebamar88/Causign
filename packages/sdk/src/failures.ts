/** Why a run could not be judged. Sent as `error.code` on `run.errored`. */
export type InfrastructureCode =
  | "provider-unavailable"
  | "provider-rate-limited"
  | "provider-authentication"
  | "provider-timeout"
  | "provider-error";

// A registered symbol, so that two installed copies of the SDK agree.
const marker = Symbol.for("causign.infrastructure");

/** Throw from a handler when the run failed for a reason outside the behavior
 * under test. The scenario reads ERROR instead of FAIL. Any other exception is a
 * failure of the agent. */
export class InfrastructureError extends Error {
  readonly [marker] = true;
  constructor(
    readonly code: InfrastructureCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "InfrastructureError";
  }
}

export function isInfrastructureError(
  value: unknown,
): value is InfrastructureError {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as Record<symbol, unknown>)[marker] === true
  );
}

const unreachable = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EPIPE",
  "UND_ERR_SOCKET",
]);
const slow = new Set([
  "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);

function classify(error: unknown): InfrastructureCode {
  let current: any = error;
  // HTTP clients wrap the network error that explains the failure.
  // AI SDK retry wrappers keep the explanation in `lastError`.
  for (
    let depth = 0;
    current && depth < 5;
    depth++, current = current.lastError ?? current.cause
  ) {
    const status = current.statusCode ?? current.status;
    if (typeof status === "number") {
      if (status === 401 || status === 403) return "provider-authentication";
      if (status === 429) return "provider-rate-limited";
      if (status === 408 || status === 504) return "provider-timeout";
      if (status >= 500) return "provider-unavailable";
      return "provider-error";
    }
    if (current.name === "TimeoutError" || slow.has(current.code))
      return "provider-timeout";
    if (unreachable.has(current.code)) return "provider-unavailable";
  }
  return "provider-error";
}

/** Classifies a failed model or provider call. Use it only around such calls:
 * the same status from one of your tools is behavior under test. */
export function providerFailure(error: unknown): InfrastructureError {
  if (isInfrastructureError(error)) return error;
  let code: InfrastructureCode = "provider-error";
  let message = "The provider call failed";
  try {
    code = classify(error);
    const text = error instanceof Error ? error.message : String(error);
    if (text) message = text;
  } catch {
    // Inspecting a thrown value can itself throw.
  }
  return new InfrastructureError(code, message, { cause: error });
}
