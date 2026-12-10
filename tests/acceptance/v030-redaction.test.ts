import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { runScenario } from "../../packages/core/dist/index.js";
import {
  agentTest,
  expect as contract,
} from "../../packages/sdk/dist/index.js";

const secrets = [
  "synthetic-pass-9911",
  "tok_synthetic_abcdef123456",
  "literal-synthetic-value",
];

describe("configured redaction", () => {
  it("keeps declared secrets out of everything saved, without changing verdicts", async () => {
    const saved: unknown[] = [];
    const result = await runScenario(
      agentTest("redaction", {
        agent: "a",
        input: { prompt: "go", password: secrets[0] },
        assertions: [
          // Evaluated on the real values.
          contract.tool("login").toHaveBeenRequested({
            input: { password: secrets[0] },
          }),
          contract.output().toEqual({
            reply: `used ${secrets[0]} / ${secrets[1]} / ${secrets[2]}`,
          }),
          contract.output().not.toEqual({ reply: "something else" }),
        ],
      }),
      {
        schemaVersion: "1",
        agents: {
          a: {
            command: process.execPath,
            args: [resolve("fixtures/v030-redaction-agent.mjs")],
          },
        },
        evaluators: {},
        redaction: {
          fields: ["password", "apiKey"],
          prefixes: ["tok_"],
          values: [secrets[2]!],
        },
      },
      {
        onPlan: (plan) => void saved.push(plan),
        onTrace: (trace) => void saved.push(trace),
      },
    );
    expect(result.status).toBe("PASS");
    const text = JSON.stringify([result, saved]);
    for (const secret of secrets) expect(text).not.toContain(secret);
    expect(text).toContain("[redacted]");
    const request = (saved[1] as any).events.find(
      (event: any) => event.message.type === "tool.requested",
    ).message.payload;
    expect(request.name).toBe("login");
    expect(request.input.user).toBe("ana");
    expect(Object.values(request.input).sort()).toEqual([
      "[redacted]",
      "a",
      "ana",
      "b",
    ]);
  });
});
