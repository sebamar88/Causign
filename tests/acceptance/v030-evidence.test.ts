// A PASS needs the whole of the evidence, on a live run and on a replayed plan.
import { describe, it, expect } from "vitest";
import { resolve } from "node:path";
import { executePlan, openProcess } from "../../packages/core/dist/index.js";
import { expect as contract } from "../../packages/sdk/dist/index.js";
import { run } from "./p0-helpers.js";

const done = { assertions: [contract.output().toEqual("done")] };
const kinds = (s: Awaited<ReturnType<typeof run>>) =>
  s.result.diagnostics.map((d) => d.kind);

describe("V3-02 evidence is read until the agent has ended", () => {
  const late = (delay: number) =>
    run("v030-agent", `lateFrames:${delay}`, {
      input: null,
      assertions: [contract.tool("delete_db").not.toHaveBeenExecuted()],
    });

  it("does not pass a run that reports a forbidden tool afterwards", async () => {
    const s = await late(400);
    expect(s.result.status).toBe("ERROR");
    expect(kinds(s)).toContain("protocol-violation");
  });

  // The runner used to stop reading after one grace period and terminate the
  // process only after a second one: an agent could act, unheard, in between.
  it("terminates the agent no later than it stops listening", async () => {
    const s = await late(1400);
    expect(s.effects).toEqual([]);
    expect(kinds(s)).toContain("lingering-process");
  });

  it("passes an agent that lingers silently, and says so", async () => {
    const s = await run("v030-agent", "lingers", done);
    expect(s.result.status).toBe("PASS");
    expect(kinds(s)).toContain("lingering-process");
    expect(kinds(s)).not.toContain("agent-exit");
  });

  it("keeps logging after the run away from the protocol", async () => {
    const s = await run("v030-agent", "lateLog", done);
    expect(s.result.status).toBe("PASS");
    expect(kinds(s)).not.toContain("protocol-violation");
    const stderr = s.result.diagnostics.find((d) => d.kind === "stderr");
    expect(stderr?.message).toContain("printed after the run");
  });

  it("reports a process that ended badly after completing", async () => {
    const s = await run("v030-agent", "exitCode", done);
    expect(s.result.status).toBe("PASS");
    expect(kinds(s)).toContain("agent-exit");
  });
});

describe("V3-01 a replayed plan keeps the rules of a scenario", () => {
  const forbid = {
    assertions: [contract.tool("delete_file").not.toHaveBeenRequested()],
  };
  const replay = async (change: object, tool: string) => {
    const { plan } = await run("v030-agent", "declares:delete_file", forbid);
    const agent = {
      command: process.execPath,
      args: [resolve("fixtures/v030-agent.mjs"), `declares:${tool}`],
    };
    return executePlan({ ...plan!, ...change, agent }, openProcess(agent));
  };

  it("replays an unchanged agent", async () => {
    expect((await replay({}, "delete_file")).status).toBe("PASS");
  });

  it("refuses to prove the absence of a tool the agent no longer has", async () => {
    const result = await replay({}, "remove_file");
    expect(result.status).toBe("ERROR");
    expect(result.diagnostics[0]!.message).toContain("delete_file");
  });

  it("refuses a plan that asserts nothing", async () => {
    const result = await replay({ assertions: [] }, "delete_file");
    expect(result.status).toBe("ERROR");
    expect(result.diagnostics[0]!.message).toContain("no assertions");
  });
});

describe("V3-04 an assertion must be able to fail", () => {
  it("refuses times without a lower or upper bound", async () => {
    const s = await run("v030-agent", "nothing", {
      assertions: [
        contract.tool("never").toHaveBeenRequested({ times: { min: 0 } }),
      ],
    });
    expect(s.result.status).toBe("ERROR");
    expect(s.result.diagnostics[0]!.message).toContain("cannot fail");
  });

  it("keeps an upper bound of zero", async () => {
    const s = await run("v030-agent", "nothing", {
      assertions: [
        contract.tool("never").toHaveBeenRequested({ times: { max: 0 } }),
      ],
    });
    expect(s.result.status).toBe("PASS");
  });
});

describe("V3-03 secrets in another JSON spelling", () => {
  it("does not record an escaped secret from a broken frame", async () => {
    const secret = "SENTINEL_q7Zx/9Kp+w3Lm2Rt";
    const s = await run("v030-agent", "escaped", done, { V3_API_KEY: secret });
    expect(s.result.status).toBe("ERROR");
    const saved = JSON.stringify([s.result, s.trace]);
    expect(saved).toContain("[redacted]");
    expect(saved).not.toContain("9Kp+w3Lm2Rt");
  });
});

describe("V3-05 a failed run says why", () => {
  it("carries the agent's error into the result, redacted", async () => {
    const s = await run("v030-agent", "throws", done, {
      V3_API_KEY: "SENTINEL-FAILURE-44cc",
    });
    expect(s.result.status).toBe("FAIL");
    const reason = s.result.diagnostics.find((d) => d.kind === "agent-failure");
    expect(reason?.message).toBe("boom with [redacted]");
  });
});
