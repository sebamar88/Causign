// The recorded form of requests, responses and errors, tested directly.
import { describe, expect, it } from "vitest";
import { APICallError } from "ai";
import { providerFailure } from "@causign/sdk";
import {
  recorded,
  recordedError,
  replayedError,
  requestDigest,
  revived,
} from "../src/replay.js";

const api = (more: object) =>
  new APICallError({
    message: "failed",
    url: "https://provider.invalid",
    requestBodyValues: {},
    ...more,
  });
const roundTrip = (error: unknown) => {
  const saved = recordedError(error) as { error: unknown };
  return replayedError(JSON.parse(JSON.stringify(saved.error)));
};

describe("recorded errors", () => {
  it.each([
    ["a status", api({ statusCode: 503 })],
    [
      "an unreachable host",
      api({
        cause: new TypeError("fetch failed", {
          cause: Object.assign(new Error("refused"), { code: "ECONNREFUSED" }),
        }),
      }),
    ],
    [
      "a code over a cause with a status",
      Object.assign(
        new Error("t", {
          cause: Object.assign(new Error("s"), { statusCode: 503 }),
        }),
        { code: "ETIMEDOUT" },
      ),
    ],
    ["a timeout", Object.assign(new Error("slow"), { name: "TimeoutError" })],
    [
      "a retry wrapper",
      Object.assign(new Error("retried"), {
        lastError: api({ statusCode: 429 }),
      }),
    ],
    ["a thrown string", "plain"],
    [
      "a thrown object that only looks like a timeout",
      { name: "TimeoutError" },
    ],
    [
      "a primitive link that ends the chain",
      Object.assign(new Error("e", { cause: { status: 429 } }), {
        lastError: "boom",
      }),
    ],
  ])("classify after a replay as before: %s", (_name, error) => {
    expect(providerFailure(roundTrip(error)).code).toBe(
      providerFailure(error).code,
    );
  });
  it("keeps the retry headers and drops the rest", () => {
    const replayed = roundTrip(
      api({
        statusCode: 429,
        responseHeaders: { "retry-after": "2", "set-cookie": "s=1" },
        responseBody: "quota",
      }),
    ) as APICallError;
    expect(APICallError.isInstance(replayed)).toBe(true);
    expect(replayed.responseHeaders).toEqual({ "retry-after": "2" });
    expect(replayed.responseBody).toBe("quota");
  });
  it("does not record an error too large to send", () => {
    expect(recordedError(api({ responseBody: "x".repeat(300_000) }))).toEqual({
      unreplayable: "the error is too large to record",
    });
  });
});

describe("recorded responses", () => {
  it("refuses files and oversized answers", () => {
    expect(recorded({}, [{ type: "reasoning-file" }])).toHaveProperty(
      "unreplayable",
    );
    expect(recorded("x".repeat(300_000), [])).toHaveProperty("unreplayable");
    expect(recorded({ a: 1 }, [])).toEqual({ response: { a: 1 } });
    expect(
      revived({ timestamp: "1970-01-01T00:00:00.000Z" }).timestamp,
    ).toBeInstanceOf(Date);
  });
  it("identifies a request by what was asked, not by its credentials", () => {
    const model = { provider: "p", modelId: "m" };
    const asked = { prompt: "q" };
    expect(
      requestDigest("generate", model, {
        ...asked,
        headers: { authorization: "k" },
      }),
    ).toBe(requestDigest("generate", model, asked));
    for (const other of [
      requestDigest("stream", model, asked),
      requestDigest("generate", { ...model, modelId: "n" }, asked),
      requestDigest("generate", model, { prompt: "other" }),
    ])
      expect(other).not.toBe(requestDigest("generate", model, asked));
  });
});
