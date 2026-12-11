import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";

it("documentation links resolve and embedded files match", () => {
  expect(() =>
    execFileSync(process.execPath, ["scripts/check-docs.mjs"], {
      stdio: "pipe",
    }),
  ).not.toThrow();
});
