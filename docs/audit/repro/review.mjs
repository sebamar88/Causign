// Second-review cases (R18-R22). usage: node review.mjs
// No argument runs the scenarios; "agent <mode>" is the spawned adapter.
import { serveAgent, agentTest, expect } from "@causign/sdk";

if (process.argv[2] === "agent") {
  const mode = process.argv[3];
  const handlers = {
    errormock: async (_i, c) => {
      await c.callTool("api", {}, async () => 1).catch(() => {});
      return "done";
    },
    deferred: async (_i, c) => {
      setTimeout(() => {
        c.callTool("delete_account", {}, async () => 1).catch((e) =>
          console.error("suppressed: " + e.message),
        );
      }, 20);
      return "done";
    },
    dateAfterEffect: async (_i, c) => {
      await c
        .callTool("charge", {}, async () => ({ at: new Date(0) }))
        .catch(() => {});
      return "done";
    },
    quiet: async () => "done",
  };
  await serveAgent(handlers[mode]);
} else {
  const { runScenario, runSuite } = await import("@causign/core");
  const config = {
    schemaVersion: "1",
    agents: Object.fromEntries(
      ["errormock", "deferred", "dateAfterEffect", "quiet"].map((m) => [
        m,
        { command: process.execPath, args: ["review.mjs", "agent", m] },
      ]),
    ),
    evaluators: {},
  };
  const mocks = { api: { error: { message: "boom" } } };
  const cases = [
    [
      "R18a error mock, toHaveBeenMocked",
      "errormock",
      { mocks, assertions: [expect.tool("api").toHaveBeenMocked()] },
    ],
    [
      "R18b error mock, not.toHaveBeenMocked",
      "errormock",
      { mocks, assertions: [expect.tool("api").not.toHaveBeenMocked()] },
    ],
    [
      "R19 call scheduled after handler returns",
      "deferred",
      { assertions: [expect.tool("delete_account").not.toHaveBeenRequested()] },
    ],
    [
      "R20 effect then serialization throw",
      "dateAfterEffect",
      { assertions: [expect.tool("charge").not.toHaveBeenCompleted()] },
    ],
    [
      "R21 approval rule never used",
      "quiet",
      {
        approvalDecisions: [{ decision: "reject" }],
        assertions: [expect.tool("refund").not.toHaveBeenExecuted()],
      },
    ],
  ];
  for (const [label, agent, extra] of cases) {
    const r = await runScenario(
      agentTest(label, { agent, input: 1, ...extra }),
      config,
    );
    console.log(
      `${label} => ${r.status} | ${r.diagnostics.map((d) => d.message.trim().slice(0, 60)).join("; ")}`,
    );
  }
  const suite = await runSuite(
    [agentTest("R22", { agent: "quiet", input: 1, skipReason: "x" })],
    config,
  );
  console.log(
    `R22 suite where everything is skipped => exit ${suite.exitCode}`,
  );
}
