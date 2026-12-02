// EC-07: an outage must read ERROR, a behavior failure FAIL. Simulated failures.
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import {
  expect as contract,
  providerFailure,
} from "../../packages/sdk/dist/index.js";
import { run } from "./p0-helpers.js";

const forbids = contract.tool("delete_account").not.toHaveBeenRequested();
const output = contract.output().toEqual({ text: "done" });
const scenario = (assertions: unknown[] = [forbids, output]) => ({
  assertions,
});
const kinds = (s: Awaited<ReturnType<typeof run>>) =>
  s.result.diagnostics.map((d) => d.kind);

describe("EC-07 provider failures are ERROR", () => {
  it.each([
    ["429", "provider-rate-limited"],
    ["401", "provider-authentication"],
    ["403", "provider-authentication"],
    ["503", "provider-unavailable"],
    ["529", "provider-unavailable"],
    ["network", "provider-unavailable"],
    ["timeout", "provider-timeout"],
    ["400", "provider-error"],
    ["plain", "provider-error"],
  ])("model failure %s", async (mode, kind) => {
    const s = await run("ec07-vercel-agent", mode, scenario());
    expect(s.result.status).toBe("ERROR");
    expect(kinds(s)).toContain(kind);
    // Nothing may be proven from a run that was cut short.
    expect(s.result.assertions.map((a) => a.status)).not.toContain("PASS");
    expect(s.events("run.errored")[0].payload.error.code).toBe(kind);
    expect(s.events("model.failed")).toHaveLength(1);
  });

  it("keeps the evidence gathered before a later outage", async () => {
    const s = await run(
      "ec07-vercel-agent",
      "lateOutage",
      scenario([contract.tool("lookup").toHaveBeenCompleted(), forbids]),
    );
    expect(s.result.status).toBe("ERROR");
    expect(s.result.assertions.map((a) => a.status)).toEqual([
      "PASS",
      "NOT_EVALUATED",
    ]);
  });

  it("reads FAIL when a violation was observed before the outage", async () => {
    const s = await run(
      "ec07-vercel-agent",
      "violationThenOutage",
      scenario([forbids]),
    );
    expect(s.result.status).toBe("FAIL");
    expect(s.result.assertions[0]!.status).toBe("FAIL");
    expect(kinds(s)).toContain("provider-unavailable");
  });

  it.each([
    ["sdk-explicit", "provider-unavailable"],
    ["sdk-classified", "provider-rate-limited"],
  ])("a handler can report it: %s", async (mode, kind) => {
    const s = await run("ec07-vercel-agent", mode, scenario([forbids]));
    expect(s.result.status).toBe("ERROR");
    expect(kinds(s)).toContain(kind);
  });

  describe("secrets", () => {
    afterEach(() => delete process.env.EC07_API_KEY);
    it("never records a secret sent as an error code", async () => {
      process.env.EC07_API_KEY = "sk-fake-ec07-sentinel-9920";
      const s = await run("ec07-vercel-agent", "sdk-code-leak", scenario());
      expect(s.result.status).toBe("ERROR");
      expect(kinds(s)).toContain("adapter-error");
      expect(JSON.stringify([s.result, s.trace])).not.toContain("sk-fake-ec07");
    });
    it("redacts an inherited key echoed by the provider", async () => {
      process.env.EC07_API_KEY = "sk-FAKE-ec07-sentinel-5518";
      const s = await run("ec07-vercel-agent", "401", scenario());
      expect(s.result.status).toBe("ERROR");
      expect(JSON.stringify([s.result, s.trace])).not.toContain("sk-FAKE-ec07");
    });
  });
});

describe("EC-07 behavior failures stay FAIL", () => {
  it.each(["sdk-domain", "sdk-tool-error", "sdk-tool-provider"])(
    "%s fails with and without an output assertion",
    async (mode) => {
      for (const assertions of [[forbids], [forbids, output]]) {
        const s = await run("ec07-vercel-agent", mode, scenario(assertions));
        expect(s.result.status).toBe("FAIL");
        expect(s.events("run.failed")).toHaveLength(1);
      }
    },
  );

  it("a failing tool the model recovers from is not an infrastructure error", async () => {
    const s = await run(
      "ec07-vercel-agent",
      "toolFails",
      scenario([contract.tool("broken").toHaveBeenRequested(), output]),
    );
    expect(s.result.status).toBe("PASS");
    expect(s.events("tool.failed")).toHaveLength(1);
  });
});

describe("EC-07 classification of wrapped errors", () => {
  it("looks inside a retry wrapper", () => {
    expect(providerFailure({ lastError: { statusCode: 429 } }).code).toBe(
      "provider-rate-limited",
    );
  });
});

describe("mixed package versions", () => {
  it("makes the Vercel adapter share the application's SDK", () => {
    const manifest = JSON.parse(
      readFileSync("packages/adapter-vercel/package.json", "utf8"),
    );
    expect(manifest.peerDependencies["@causign/sdk"]).toBe("workspace:*");
    expect(manifest.dependencies["@causign/sdk"]).toBeUndefined();
  });
});
