// AUD-08: a scenario can declare that a provider failure is what it tests.
import { describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runScenario } from "../../packages/core/dist/index.js";
import {
  agentTest,
  expect as contract,
} from "../../packages/sdk/dist/index.js";

const log = join(mkdtempSync(join(tmpdir(), "causign-failure-")), "provider");
const cached = contract.output().toEqual({ reply: "cached" });
const run = (
  mode: string,
  expectedProviderFailures?: string[],
  fixture = "v030-model-agent",
  assertions: unknown[] = [cached],
) =>
  runScenario(
    agentTest("failure", {
      agent: "a",
      input: { question: "q" },
      assertions: assertions as never,
      ...(expectedProviderFailures
        ? { expectedProviderFailures: expectedProviderFailures as never }
        : {}),
    }),
    {
      schemaVersion: "1",
      agents: {
        a: {
          command: process.execPath,
          args: [resolve(`fixtures/${fixture}.mjs`), mode, log],
        },
      },
      evaluators: {},
    },
  );
const kinds = (result: Awaited<ReturnType<typeof run>>) =>
  result.diagnostics.map((d) => d.kind);

describe("expected provider failures", () => {
  it("judges graceful degradation when the failure is declared", async () => {
    const result = await run("fallback", ["provider-unavailable"]);
    expect(result.status).toBe("PASS");
  });
  it.each([
    ["nothing is declared", undefined],
    ["another failure is declared", ["provider-rate-limited"]],
  ] as const)("stays ERROR when %s", async (_name, declared) => {
    const result = await run("fallback", declared && [...declared]);
    expect(result.status).toBe("ERROR");
    expect(kinds(result)).toContain("provider-unavailable");
  });
  it("is not a PASS when the declared failure never happens", async () => {
    const result = await run(
      "generate",
      ["provider-unavailable"],
      "v030-model-agent",
      [contract.tool("lookup").toHaveBeenCompleted()],
    );
    expect(result.status).toBe("ERROR");
    expect(kinds(result)).toContain("expected-failure-not-observed");
  });
  it("is FAIL when the agent does not handle the declared failure", async () => {
    const result = await run("outage", ["provider-unavailable"]);
    expect(result.status).toBe("FAIL");
  });
  it("is FAIL when the agent rethrows the declared failure", async () => {
    const result = await run("rethrowInfra", ["provider-unavailable"]);
    expect(result.status).toBe("FAIL");
  });
  it("stays ERROR when another, undeclared failure also happened", async () => {
    const result = await run("mixed", ["provider-unavailable"]);
    expect(result.status).toBe("ERROR");
    expect(kinds(result)).toContain("provider-authentication");
  });
  it("keeps a recovered failure visible without changing the verdict", async () => {
    const result = await run("retry");
    expect(result.status).not.toBe("ERROR");
    expect(kinds(result)).toContain("model-call-failed");
  });
  it("needs an adapter that supports it", async () => {
    const result = await run("done", ["provider-unavailable"], "v030-agent");
    expect(result.status).toBe("INCOMPATIBLE");
    expect(result.missingCapabilities).toContain("control.providerFailures");
  });
});
