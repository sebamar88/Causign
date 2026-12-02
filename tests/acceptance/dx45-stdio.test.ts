// DX-04 and DX-05: logging must not break a run; startup failures name a cause.
import { describe, it, expect, afterEach } from "vitest";
import { expect as contract } from "../../packages/sdk/dist/index.js";
import { run } from "./p0-helpers.js";

const go = (mode: string) =>
  run("dx45-agent", mode, {
    input: null,
    assertions: [contract.output().toEqual("done")],
  });
const text = (s: Awaited<ReturnType<typeof run>>, kind: string) =>
  s.result.diagnostics
    .filter((d) => d.kind === kind)
    .map((d) => d.message)
    .join("\n");
const key = "sk-FAKE-dx-sentinel-3307";
afterEach(() => delete process.env.DX_API_KEY);

describe("DX-04 logging to stdout", () => {
  it("passes, and keeps the logs as stderr", async () => {
    const s = await go("handler");
    expect(s.result.status).toBe("PASS");
    for (const line of ["log from", "info from", "raw write from"])
      expect(text(s, "stderr")).toContain(`${line} the handler`);
  });

  it("shows the line when something logged before serveAgent", async () => {
    const s = await go("early");
    expect(s.result.status).toBe("ERROR");
    expect(text(s, "setup-error")).toContain("booting the payments service");
    expect(text(s, "setup-error")).toContain("stdout");
  });

  it("redacts a secret on that line", async () => {
    process.env.DX_API_KEY = key;
    const s = await go("earlySecret");
    expect(text(s, "setup-error")).toContain("connecting with");
    expect(JSON.stringify(s.result)).not.toContain("sk-FAKE-dx");
  });
});

describe("DX-05 startup failures", () => {
  it("reports the exit code and the agent's stderr", async () => {
    process.env.DX_API_KEY = key;
    const s = await go("crash");
    expect(s.result.status).toBe("ERROR");
    expect(text(s, "setup-error")).toMatch(/exit(ed with)? code 1/);
    expect(text(s, "setup-error")).toContain("dx45-agent.mjs");
    expect(text(s, "stderr")).toContain("causign-module-that-does-not-exist");
    expect(JSON.stringify(s.result)).not.toContain("sk-FAKE-dx");
  });

  it("names a command that cannot be started", async () => {
    const { runScenario } = await import("../../packages/core/dist/index.js");
    const { agentTest } = await import("../../packages/sdk/dist/index.js");
    const result = await runScenario(
      agentTest("x", {
        agent: "a",
        input: null,
        assertions: [contract.output().toEqual("done")],
      }),
      {
        schemaVersion: "1",
        agents: { a: { command: "causign-no-such-binary", args: [] } },
        evaluators: {},
      },
    );
    expect(result.status).toBe("ERROR");
    expect(result.diagnostics[0]!.message).toContain("causign-no-such-binary");
  });
});
