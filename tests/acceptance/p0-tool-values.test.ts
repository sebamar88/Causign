// EC-13: instrumentation must not change what a tool receives, returns or throws.
import { describe, it, expect } from "vitest";
import { expect as contract } from "../../packages/sdk/dist/index.js";
import { run } from "./p0-helpers.js";

const completed = {
  assertions: [contract.tool("probe").toHaveBeenCompleted()],
};
const output = (s: Awaited<ReturnType<typeof run>>) =>
  s.events("run.completed")[0]?.payload.output;

describe("EC-13 tool values pass through unchanged", () => {
  it.each([
    "undefinedProperty",
    "date",
    "voidTool",
    "classInstance",
    "bigint",
    "cycle",
    "huge",
    "inputUndefined",
    "inputDate",
    "inputHuge",
  ])(
    "%s: agent gets the same value and evidence says completed",
    async (mode) => {
      const s = await run("p0-agent", mode, completed);
      expect(output(s)).toBe("same-value");
      expect(s.result.status).toBe("PASS");
      expect(s.effects).toEqual(["probe"]);
      expect(s.events("tool.requested")).toHaveLength(1);
      expect(s.events("tool.failed")).toHaveLength(0);
    },
  );

  it("survives many concurrent large results", async () => {
    const s = await run("p0-agent", "manyLarge", completed);
    expect(output(s)).toBe(Array(8).fill("same-value").join(","));
    expect(s.result.status).toBe("PASS");
  });

  it("records a JSON projection, not an invented value", async () => {
    const undef = await run("p0-agent", "undefinedProperty");
    expect(undef.events("tool.completed")[0].payload.output).toEqual({ id: 1 });
    const date = await run("p0-agent", "date");
    expect(date.events("tool.completed")[0].payload.output).toEqual({
      at: "1970-01-01T00:00:00.000Z",
    });
    const nothing = await run("p0-agent", "voidTool");
    expect(nothing.events("tool.completed")[0].payload.output).toBeNull();
    const input = await run("p0-agent", "inputDate");
    expect(input.events("tool.requested")[0].payload.input).toEqual({
      since: "1970-01-01T00:00:00.000Z",
    });
  });

  it.each(["bigint", "cycle", "huge"])(
    "%s: marks unrecordable evidence explicitly",
    async (mode) => {
      const s = await run("p0-agent", mode);
      expect(s.events("tool.completed")[0].payload.output).toEqual({
        "causign.unrecorded": expect.any(String),
      });
    },
  );

  it.each(["emptyError", "oddThrow"])(
    "%s: the agent catches the original thrown value",
    async (mode) => {
      const s = await run("p0-agent", mode, {
        assertions: [contract.tool("probe").not.toHaveBeenCompleted()],
      });
      expect(output(s)).toBe("same-error");
      expect(s.events("tool.failed")).toHaveLength(1);
      expect(s.result.status).toBe("PASS");
    },
  );

  it("records intent for a forbidden call even when its input is not plain JSON", async () => {
    const s = await run("p0-agent", "inputDate", {
      assertions: [contract.tool("probe").not.toHaveBeenRequested()],
    });
    expect(s.result.status).toBe("FAIL");
  });
});
