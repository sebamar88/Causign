import { describe, it, expect } from "vitest";
import {
  redactDeep,
  redactText,
  secretValues,
  redactRaw,
} from "../src/redact.js";
import { openProcess } from "../src/transport/process.js";
import { runScenario } from "../src/execute.js";
import { resolve } from "node:path";

describe("secret selection", () => {
  it("keeps ordinary short settings readable", () => {
    expect(
      secretValues({ DEBUG: "1", MODE: "test", TOKEN: "abc", X: "1234567" }),
    ).toEqual([]);
  });
  it("selects long values and short values with sensitive names", () => {
    expect(
      secretValues({ ANY: "12345678", API_KEY: "ab12", DB_PASSWORD: "p@ss" }),
    ).toEqual(["12345678", "ab12", "p@ss"]);
  });
  it("covers the JSON escaped spelling and ignores the placeholder", () => {
    expect(secretValues({ KEY: 'a"b\\c', OLD: "[redacted]" })).toEqual([
      'a\\"b\\\\c',
      'a"b\\c',
    ]);
  });
  it("removes the longer of two overlapping secrets whole", () => {
    const secrets = secretValues({ A: "abcdefgh", B: "abcdefghIJKL" });
    expect(redactText("x abcdefghIJKL y", secrets)).toBe("x [redacted] y");
  });
  it("removes a cut-off beginning only when text was truncated", () => {
    const secrets = ["sk-123456789"];
    expect(redactText("tail sk-1234", secrets, true)).toBe("tail [redacted]");
    expect(redactText("tail sk-1234", secrets)).toBe("tail sk-1234");
  });
  it("redacts object keys and nested values", () => {
    expect(
      redactDeep({ "k-secretvalue": [{ v: "secretvalue" }] }, ["secretvalue"]),
    ).toEqual({ "k-[redacted]": [{ v: "[redacted]" }] });
  });
});

describe("redaction boundaries in the runner", () => {
  it("refuses to launch from a recorded plan instead of passing placeholders", () => {
    expect(() =>
      openProcess({
        command: process.execPath,
        args: [],
        env: { API_KEY: "[redacted]" },
      }),
    ).toThrow("redacted placeholders");
  });
  it("redacts evaluator explanations, which see real output", async () => {
    const secret = "sk-FAKE-evaluator-55aa";
    const result = await runScenario(
      {
        schemaVersion: "1",
        id: "e",
        name: "e",
        agent: "a",
        input: null,
        mocks: [],
        requirements: [],
        timeoutMs: 10000,
        assertions: [
          {
            id: "j",
            type: "output.satisfies",
            parameters: { evaluator: "judge", criteria: "c" },
            negated: false,
            requirements: [],
          },
        ],
      },
      {
        schemaVersion: "1",
        agents: {
          a: {
            command: process.execPath,
            args: [resolve("fixtures/p0-agent.mjs"), "leak"],
            env: { CAUSIGN_TEST_TOKEN: secret },
          },
        },
        evaluators: { judge: { module: "judge" } },
      },
      {
        evaluatorModuleLoader: async () => ({
          createEvaluator: () => ({
            evaluate: async (output) => ({
              status: "FAIL" as const,
              explanation: `saw ${JSON.stringify(output)}`,
            }),
          }),
        }),
      },
    );
    expect(result.status).toBe("FAIL");
    expect(result.assertions[0].reason).toContain("[redacted]");
    expect(JSON.stringify(result)).not.toContain(secret);
  });
});

describe("secrets in another JSON spelling", () => {
  const secret = "SENTINEL/9f3k-value";
  it("finds unicode escapes and keeps unrelated text as written", () => {
    expect(redactRaw('{"k":"\\u0053ENTINEL\\/9f3k-value"}', [secret])).toBe(
      '{"k":"[redacted]"}',
    );
    const untouched = "a \\/ b \\u0041";
    expect(redactRaw(untouched, [secret])).toBe(untouched);
  });
  it("does not decode an escaped backslash", () => {
    const text = "C:\\\\/temp";
    expect(redactRaw(text, [secret])).toBe(text);
  });
  it("still removes a literal secret that contains a backslash", () => {
    expect(redactRaw("x a\\/bcdefgh y", ["a\\/bcdefgh"])).toBe(
      "x [redacted] y",
    );
  });
});
