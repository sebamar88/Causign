import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Tests spawn agent processes; the 5s default is too short on CI runners.
    testTimeout: 30_000,
    include: [
      "packages/*/test/**/*.test.ts",
      "tests/acceptance/**/*.test.ts",
      "scripts/*.test.mjs",
    ],
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**/*.ts"],
      exclude: ["packages/protocol/src/generated.ts"],
      reporter: ["text", "html", "json-summary", "lcov"],
      reportsDirectory: "coverage",
    },
  },
});
