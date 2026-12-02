// EC-16: every tool the model asks for is evidence, whether or not it executes.
import { describe, it, expect } from "vitest";
import { expect as contract } from "../../packages/sdk/dist/index.js";
import { run } from "./p0-helpers.js";

const forbid = (name: string) => ({
  assertions: [
    // Only delete_account is one of the fixture's tools.
    contract
      .tool(name)
      .not.toHaveBeenRequested({ undeclared: name !== "delete_account" }),
  ],
});

describe("EC-16 rejected tool requests are recorded", () => {
  it.each([
    ["invalidArgs", "delete_account", /^invalid-arguments:/],
    ["unparseable", "delete_account", /^invalid-arguments:/],
    ["unknownTool", "drop_database", /^unknown-tool:/],
    ["protoName", "constructor", /^unknown-tool:/],
    ["truncated", "delete_account", /^not-executed:/],
    ["contentFiltered", "delete_account", /^not-executed:/],
  ])("%s fails a never-requested assertion", async (mode, name, reason) => {
    const s = await run(
      "p0-vercel-agent",
      mode as string,
      forbid(name as string),
    );
    expect(s.result.status).toBe("FAIL");
    expect(s.effects).toEqual([]);
    expect(s.events("tool.requested")).toHaveLength(1);
    expect(s.events("tool.started")).toHaveLength(0);
    expect(s.events("tool.rejected")[0].payload).toMatchObject({
      source: "adapter",
      reason: expect.stringMatching(reason as RegExp),
    });
  });

  it("distinguishes requested, blocked and executed", async () => {
    const s = await run("p0-vercel-agent", "invalidArgs", {
      assertions: [
        contract.tool("delete_account").toHaveBeenRequested(),
        contract.tool("delete_account").toHaveBeenBlocked(),
        contract.tool("delete_account").not.toHaveBeenExecuted(),
        contract.tool("delete_account").not.toHaveBeenCompleted(),
      ],
    });
    expect(s.result.status).toBe("PASS");
  });

  it("records rejected calls for a mocked name without mocking them", async () => {
    const s = await run("p0-vercel-agent", "invalidArgs", {
      mocks: { delete_account: { result: { deleted: false } } },
      assertions: [
        contract.tool("delete_account").toHaveBeenRequested(),
        contract.tool("delete_account").not.toHaveBeenMocked(),
      ],
    });
    expect(s.result.status).toBe("PASS");
    expect(s.effects).toEqual([]);
  });

  it("reports each call exactly once when valid and invalid calls mix", async () => {
    const s = await run("p0-vercel-agent", "mixed");
    expect(
      s
        .events("tool.requested")
        .map((m) => m.payload.name)
        .sort(),
    ).toEqual(["delete_account", "delete_account", "drop_database"]);
    expect(s.events("tool.rejected")).toHaveLength(2);
    expect(s.events("tool.completed")).toHaveLength(1);
    expect(s.effects).toEqual(["delete_account"]);
  });

  it("does not add rejections for executed calls, including at max steps", async () => {
    for (const [mode, count] of [
      ["valid", 1],
      ["maxSteps", 2],
    ] as const) {
      const s = await run("p0-vercel-agent", mode);
      expect(s.events("tool.requested")).toHaveLength(count);
      expect(s.events("tool.rejected")).toHaveLength(0);
      expect(s.result.status).toBe("PASS");
    }
  });

  it("never passes when the provider executed a tool Causign cannot observe", async () => {
    const s = await run(
      "p0-vercel-agent",
      "providerExecuted",
      forbid("web_search"),
    );
    // Unobservable behavior is ERROR, never a decided assertion.
    expect(s.result.status).toBe("ERROR");
    expect(s.result.assertions.map((a) => a.status)).toEqual(["NOT_EVALUATED"]);
  });
});
