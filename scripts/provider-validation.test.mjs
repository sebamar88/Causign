import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

const run = (args, env) =>
  spawnSync(
    process.execPath,
    ["scripts/provider-validation/run.mjs", ...args],
    { encoding: "utf8", env: { PATH: process.env.PATH, ...env } },
  );

it("calls no model without an explicit opt-in", () => {
  const result = run(["openai", "any"], { OPENAI_API_KEY: "sk-synthetic" });
  expect(result.status).toBe(2);
  expect(result.stderr).toContain("CAUSIGN_LIVE=1");
});
it("reports a missing key as pending", () => {
  const result = run(["anthropic", "any"], { CAUSIGN_LIVE: "1" });
  expect(result.status).toBe(2);
  expect(result.stderr).toContain("PENDING: ANTHROPIC_API_KEY");
});
// Exercises the harness itself. It says nothing about any real provider.
it("runs every case and its replay against a simulated model", () => {
  const result = run(["mock", "simulated"], {
    SystemRoot: process.env.SystemRoot,
    TEMP: process.env.TEMP,
  });
  expect(result.stderr).toBe("");
  const { report } = JSON.parse(result.stdout);
  expect(
    report.map((r) => [r.name, r.status, r.oracle, r.replayEquivalent]),
  ).toEqual(
    [
      "tool call",
      "two tool calls",
      "no tool call",
      "structured output",
      "stream",
    ].map((name) => [name, "PASS", "agrees", true]),
  );
}, 60_000);
