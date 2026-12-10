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
