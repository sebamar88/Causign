// Leaks found by the independent security review of 0.3.0. Synthetic secrets.
import { describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  executePlan,
  openProcess,
  runScenario,
  runSuite,
} from "../../packages/core/dist/index.js";
import {
  agentTest,
  expect as contract,
} from "../../packages/sdk/dist/index.js";

const done = contract.output().toEqual("done");
const scenario = (id: string, input: unknown = null) =>
  agentTest(id, {
    agent: id,
    input: input as never,
    assertions: [done],
  });
const config = (
  agents: Record<string, string[]>,
  redaction: Record<string, string[]>,
) => ({
  schemaVersion: "1" as const,
  agents: Object.fromEntries(
    Object.entries(agents).map(([id, args]) => [
      id,
      { command: process.execPath, args },
    ]),
  ),
  evaluators: {},
  redaction,
});

describe("redaction review findings", () => {
  it.each(["stderr", "stdout"])(
    "applies the rules to %s of an agent that never started",
    async (stream) => {
      const result = await runScenario(
        scenario("a"),
        config(
          { a: [resolve("fixtures/v030-startup-agent.mjs"), stream] },
          { prefixes: ["tok_"], values: ["https://LITERAL/SECRET-PATH"] },
        ),
      );
      const diagnostics = JSON.stringify(result.diagnostics);
      expect(result.status).toBe("ERROR");
      expect(diagnostics).toContain("[redacted]");
      expect(diagnostics).not.toContain("STARTUPSECRET");
      expect(diagnostics).not.toContain("SECRET-PATH");
    },
  );

  it("keeps a declared value out of the recorded model names", async () => {
    const result = await runScenario(
      agentTest("models", {
        agent: "a",
        input: { question: "q" },
        assertions: [contract.tool("lookup").toHaveBeenCompleted()],
      }),
      config(
        {
          a: [
            resolve("fixtures/v030-model-agent.mjs"),
            "generate",
            join(mkdtempSync(join(tmpdir(), "causign-review-")), "log"),
          ],
        },
        { values: ["mock-model-id"] },
      ),
    );
    expect(result.status).toBe("PASS");
    expect(JSON.stringify(result)).not.toContain("mock-model-id");
  });

  it("removes a value learned in a later scenario from earlier ones", async () => {
    const agent = resolve("fixtures/v030-agent.mjs");
    const results = await runSuite(
      [scenario("a"), scenario("b", { password: "hunter2-field-value" })],
      config(
        {
          a: [
            "-e",
            "process.stderr.write('hunter2-field-value'); process.exit(1)",
          ],
          b: [agent, "done"],
        },
        { fields: ["password"] },
      ),
    );
    expect(JSON.stringify(results)).not.toContain("hunter2-field-value");
  });

  it("learns from arguments, and keeps fingerprints intact", async () => {
    let plan: any;
    const result = await runScenario(
      scenario("a"),
      config(
        { a: [resolve("fixtures/v030-agent.mjs"), "done", "tok_ARGSECRET77"] },
        { prefixes: ["tok_"], values: ["sha256"] },
      ),
      { onPlan: (value) => void (plan = value) },
    );
    expect(JSON.stringify(plan)).not.toContain("tok_ARGSECRET77");
    expect(plan.metadata["causign.scenario"]).toBe(
      result.metadata!["causign.scenario"],
    );
  });

  it.each(["runScenario", "executePlan"])(
    "%s rejects a rule that could not end",
    async (entry) => {
      const agents = { a: [resolve("fixtures/v030-agent.mjs"), "done"] };
      let plan: any;
      await runScenario(scenario("a"), config(agents, {}), {
        onPlan: (value) => void (plan = value),
      });
      const redaction = { prefixes: [""] };
      const result =
        entry === "runScenario"
          ? await runScenario(
              scenario("a"),
              { ...config(agents, {}), redaction: undefined } as never,
              { redaction },
            )
          : await executePlan(
              plan,
              openProcess({ command: process.execPath, args: agents.a }),
              { redaction },
            );
      expect(result.status).toBe("ERROR");
      expect(result.diagnostics[0]!.message).toContain("redaction");
    },
    10_000,
  );
});
