// V3-08: every artifact says which version produced it.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { executePlan, openProcess } from "../../packages/core/dist/index.js";
import { causignVersion } from "../../packages/protocol/dist/index.js";
import { expect as contract } from "../../packages/sdk/dist/index.js";
import { run } from "./p0-helpers.js";

const done = { assertions: [contract.output().toEqual("done")] };

describe("V3-08 version stamp", () => {
  // Without this, a missing export compares undefined with a missing stamp.
  it("exports the version of the protocol package", () => {
    const manifest = readFileSync("packages/protocol/package.json", "utf8");
    expect(causignVersion).toBe(JSON.parse(manifest).version);
  });

  it("records the producing version in plan, trace and result", async () => {
    const s = await run("v030-agent", "done", done);
    for (const artifact of [s.plan, s.trace, s.result])
      expect(artifact?.metadata?.["causign.version"]).toBe(causignVersion);
  });

  it("records it on a result that never reached a run", async () => {
    const s = await run("v030-agent", "done", { ...done, skipReason: "later" });
    expect(s.result.metadata?.["causign.version"]).toBe(causignVersion);
  });

  it("keeps a replayed plan's own value and stamps what the replay produced", async () => {
    const { plan } = await run("v030-agent", "done", done);
    const old = {
      ...plan!,
      metadata: { "causign.version": "0.0.1", owner: "kept" },
    };
    const agent = {
      command: process.execPath,
      args: [resolve("fixtures/v030-agent.mjs"), "done"],
    };
    let replayed, trace;
    const result = await executePlan(old, openProcess(agent), {
      onPlan: (value) => {
        replayed = value;
      },
      onTrace: (value) => {
        trace = value;
      },
    });
    expect(result.status).toBe("PASS");
    expect(replayed).toMatchObject({ metadata: old.metadata });
    for (const artifact of [trace, result])
      expect(artifact).toMatchObject({
        metadata: { "causign.version": causignVersion },
      });
  });
});
