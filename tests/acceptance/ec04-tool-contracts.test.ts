// EC-02, EC-03, EC-04 and EC-17, end to end against the built packages.
import { describe, it, expect, afterEach } from "vitest";
import { expect as contract } from "../../packages/sdk/dist/index.js";
import { run } from "./p0-helpers.js";

const t = contract.tool;
const statuses = async (mode: string, assertions: unknown[], extra = {}) => {
  const s = await run("ec04-agent", mode, { assertions, ...extra });
  return { ...s, statuses: s.result.assertions.map((a) => a.status) };
};
const full = { amount: 500, to: { id: "a", tags: ["x", "y"] }, note: null };

describe("EC-04 argument contracts", () => {
  it("matches partially through nested objects and arrays", async () => {
    const s = await statuses("traffic", [
      t("refund").toHaveBeenRequested({ input: { to: { id: "a" } } }),
      t("refund").toHaveBeenRequested({ input: { to: { tags: ["x", "y"] } } }),
      t("refund").toHaveBeenRequested({ input: full, exact: true }),
      t("refund").toHaveBeenRequested({ input: { amount: 500 }, exact: true }),
      t("refund").toHaveBeenRequested({ input: { to: { tags: ["x"] } } }),
      t("refund").toHaveBeenRequested({ input: { missing: null } }),
      t("refund").not.toHaveBeenRequested({ input: { amount: 501 } }),
    ]);
    expect(s.statuses).toEqual([
      "PASS",
      "PASS",
      "PASS",
      "FAIL",
      "FAIL",
      "FAIL",
      "PASS",
    ]);
    expect(s.result.assertions[0]!.evidence.length).toBeGreaterThan(0);
  });

  it("keeps requested, rejected, executed, completed and mocked apart", async () => {
    const bad = { input: { amount: "lots" } };
    const s = await statuses(
      "traffic",
      [
        t("refund").toHaveBeenRequested(bad),
        t("refund").not.toHaveBeenRequested(bad),
        t("refund").toHaveBeenBlocked(bad),
        t("refund").toHaveBeenExecuted(bad),
        t("refund").not.toHaveBeenExecuted(bad),
        t("refund").toHaveBeenCompleted({ input: { amount: 500 } }),
        t("search").toHaveBeenMocked({ input: { query: "q" } }),
        t("search").toHaveBeenCompleted({ input: { query: "q" } }),
        t("search").not.toHaveBeenExecuted({ input: { query: "q" } }),
      ],
      {
        mocks: { search: { result: "mocked" } },
        unmockedTools: "allow",
      },
    );
    expect(s.statuses).toEqual([
      "PASS",
      "FAIL",
      "PASS",
      "FAIL",
      "PASS",
      "PASS",
      "PASS",
      "FAIL",
      "PASS",
    ]);
  });

  it("does not forgive an invalid request because a retry succeeded", async () => {
    const s = await statuses("traffic", [
      t("analyze").toHaveBeenCompleted({ input: { id: "alpha" } }),
      t("analyze").toOnlyHaveBeenRequestedWith({ id: "alpha" }),
      t("search").toOnlyHaveBeenRequestedWith({ query: "q" }),
      // No request at all is not "only with".
      t("explode").toOnlyHaveBeenRequestedWith({}),
    ]);
    expect(s.statuses).toEqual(["PASS", "FAIL", "PASS", "FAIL"]);
  });

  it("never decides about arguments that were not recorded", async () => {
    const s = await statuses("unrecorded", [
      t("refund").toHaveBeenRequested({ input: { amount: 10 } }),
      t("refund").not.toHaveBeenRequested({ input: { amount: 10 } }),
      t("refund").toOnlyHaveBeenRequestedWith({ amount: 10 }),
      t("refund").toHaveBeenRequested(),
    ]);
    expect(s.statuses).toEqual([
      "NOT_EVALUATED",
      "NOT_EVALUATED",
      "NOT_EVALUATED",
      "PASS",
    ]);
    expect(s.result.status).toBe("ERROR");
  });

  describe("secrets", () => {
    afterEach(() => delete process.env.EC04_API_KEY);
    it("matches the real value and records only the redacted one", async () => {
      const key = "sk-FAKE-ec04-sentinel-7731";
      process.env.EC04_API_KEY = key;
      const s = await statuses("secret", [
        t("search").toHaveBeenRequested({ input: { key } }),
      ]);
      expect(s.statuses).toEqual(["PASS"]);
      expect(JSON.stringify([s.result, s.plan, s.trace])).not.toContain(
        "sk-FAKE-ec04",
      );
    });
  });
});

describe("EC-04 counts and order", () => {
  it("counts requests apart from executions", async () => {
    const s = await statuses("traffic", [
      t("refund").toHaveBeenRequested({ times: 2 }),
      t("refund").toHaveBeenExecuted({ times: 1 }),
      t("analyze").toHaveBeenRequested({ times: { max: 1 } }),
      t("analyze").toHaveBeenRequested({ input: { id: "alpha" }, times: 1 }),
      t("explode").toHaveBeenRequested({ times: 0 }),
    ]);
    expect(s.statuses).toEqual(["PASS", "PASS", "FAIL", "PASS", "PASS"]);
    // The offending messages are the evidence.
    expect(s.result.assertions[2]!.evidence).toHaveLength(2);
  });

  it("checks the order of requests", async () => {
    const s = await statuses("traffic", [
      contract.sequence(["refund", "search", "analyze"]),
      contract.sequence([
        { name: "refund", input: { amount: "lots" } },
        "analyze",
      ]),
      contract.sequence(["search", "refund"]),
      contract.sequence(["analyze", "analyze", "analyze"]),
    ]);
    expect(s.statuses).toEqual(["PASS", "PASS", "FAIL", "FAIL"]);
  });

  const afterResult = { afterResult: true };
  it("tells a request made after the result from one made before it", async () => {
    const parallel = await statuses("parallel", [
      contract.sequence(["refund", "search"]),
      contract.sequence(["refund", "search"], afterResult),
    ]);
    expect(parallel.statuses).toEqual(["PASS", "FAIL"]);
    // The recorded plan keeps the option.
    expect(parallel.plan!.assertions[1]!.parameters).toMatchObject(afterResult);
    const traffic = await statuses("traffic", [
      contract.sequence(["refund", "search", "analyze"], afterResult),
    ]);
    expect(traffic.statuses).toEqual(["PASS"]);
  });

  it("needs a successful result, except from the last step", async () => {
    const s = await statuses("retried", [
      // Only the second refund succeeded, after the search.
      contract.sequence(["refund", "search"], afterResult),
      contract.sequence(["refund", "analyze"], afterResult),
      contract.sequence(
        [{ name: "refund", input: { try: 1 } }, "analyze"],
        afterResult,
      ),
    ]);
    expect(s.statuses).toEqual(["FAIL", "PASS", "FAIL"]);
  });

  it("accepts a mocked result", async () => {
    const s = await statuses(
      "traffic",
      [contract.sequence(["search", "analyze"], afterResult)],
      { mocks: { search: { result: "mocked" } }, unmockedTools: "allow" },
    );
    expect(s.statuses).toEqual(["PASS"]);
  });
});

describe("EC-17 error mocks are mocks", () => {
  it("counts a mocked error as mocked", async () => {
    const s = await statuses(
      "errorMock",
      [t("search").toHaveBeenMocked(), t("search").not.toHaveBeenMocked()],
      { mocks: { search: { error: "down" } } },
    );
    expect(s.statuses).toEqual(["PASS", "FAIL"]);
  });
});

describe("EC-02 a scenario must assert something", () => {
  it("is an error without assertions", async () => {
    const s = await statuses("traffic", []);
    expect(s.result.status).toBe("ERROR");
    expect(s.result.diagnostics[0]!.message).toMatch(/traffic.*no assertions/);
  });
});

describe("EC-03 unknown tool names", () => {
  it("rejects a forbidding assertion about a tool that does not exist", async () => {
    const s = await statuses("inventory", [
      t("refnud").not.toHaveBeenExecuted(),
    ]);
    expect(s.result.status).toBe("ERROR");
    expect(JSON.stringify(s.result.diagnostics)).toContain("refnud");
  });

  it("accepts declared tools, and any name when nothing is declared", async () => {
    const declared = await statuses("inventory", [
      t("explode").not.toHaveBeenRequested(),
    ]);
    expect(declared.result.status).toBe("PASS");
    const unknown = await statuses("traffic", [
      t("refnud").not.toHaveBeenRequested(),
    ]);
    expect(unknown.result.status).toBe("PASS");
  });

  it("takes the inventory from the Vercel adapter", async () => {
    const s = await run("ec07-vercel-agent", "toolFails", {
      assertions: [t("delete_acount").not.toHaveBeenRequested()],
    });
    expect(s.result.status).toBe("ERROR");
  });
});
