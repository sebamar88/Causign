// DX-03: the application's own generateText and streamText calls are tested.
import { describe, it, expect } from "vitest";
import { expect as contract } from "../../packages/sdk/dist/index.js";
import { run } from "./p0-helpers.js";

const t = contract.tool("lookup");
const go = (mode: string, assertions: unknown[]) =>
  run("dx-agent", mode, { input: { question: "q" }, assertions });
const completed = t.toHaveBeenCompleted({ input: { id: 1 } });

describe("DX-03 user-owned AI SDK calls", () => {
  it("keeps temperature, structured output and the agent's output shape", async () => {
    const s = await go("generate", [
      completed,
      contract.output().toEqual({ answer: "found", temperature: 0.25 }),
    ]);
    expect(s.result.status).toBe("PASS");
    expect(s.events("model.completed")).toHaveLength(2);
  });

  it("observes streamText and its tools", async () => {
    const s = await go("stream", [
      completed,
      contract.output().toEqual({ answer: "found" }),
    ]);
    expect(s.result.status).toBe("PASS");
    expect(s.events("model.completed")).toHaveLength(2);
    expect(s.events("tool.requested")).toHaveLength(1);
  });

  it("records a streamed request with invalid arguments", async () => {
    const s = await go("streamInvalid", [t.not.toHaveBeenRequested()]);
    expect(s.result.status).toBe("FAIL");
    expect(s.events("tool.started")).toHaveLength(0);
    expect(s.events("tool.rejected")[0].payload.reason).toMatch(
      /^invalid-arguments:/,
    );
  });

  it("does not report an error the application retried successfully", async () => {
    const s = await go("retried", [t.not.toHaveBeenRequested()]);
    expect(s.result.status).toBe("PASS");
  });

  it.each(["swallowed", "streamOutage", "streamBreaks"])(
    "reads ERROR when the last model call failed: %s",
    async (mode) => {
      const s = await go(mode, [t.not.toHaveBeenRequested()]);
      expect(s.result.status).toBe("ERROR");
      expect(s.result.diagnostics.map((d) => d.kind)).toContain(
        "provider-unavailable",
      );
    },
  );

  it("keeps an application bug a FAIL", async () => {
    const s = await go("appBug", [t.not.toHaveBeenRequested()]);
    expect(s.result.status).toBe("FAIL");
  });

  it.each(["unconsumed", "bypassed"])(
    "never passes what it could not observe: %s",
    async (mode) => {
      const s = await go(mode, [t.not.toHaveBeenRequested()]);
      expect(s.result.status).toBe("ERROR");
      expect(s.result.diagnostics.map((d) => d.kind)).toContain("unobservable");
    },
  );
});
