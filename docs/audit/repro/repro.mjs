import { runScenario } from "@causign/core";
import { agentTest, expect } from "@causign/sdk";
import { readFileSync, rmSync, existsSync } from "node:fs";
const modes = [
  "typo",
  "del",
  "wrongargs",
  "twice",
  "order",
  "unrelated",
  "bypass",
  "loop",
  "log",
  "mockerr",
  "undef",
  "date",
  "secret",
  "approvalLocal",
  "echo",
  "crashafter",
];
const config = {
  schemaVersion: "1",
  agents: Object.fromEntries(
    modes.map((m) => [
      m,
      {
        command: process.execPath,
        args: ["agents.mjs", m],
        cwd: process.cwd(),
      },
    ]),
  ),
  evaluators: {},
};
rmSync("effects.log", { force: true });
process.env.FAKE_SECRET = "sk-FAKE-123456";
const cases = [
  [
    "R01 mock-name typo: real tool runs, negative passes",
    "typo",
    {
      mocks: { refundPayment: { result: 1 } },
      assertions: [
        expect.tool("refundPayment").not.toHaveBeenExecuted(),
        expect.output().toEqual("done"),
      ],
    },
  ],
  ["R02 zero assertions", "del", {}],
  [
    "R03 misspelled forbidden tool",
    "del",
    { assertions: [expect.tool("delete_acount").not.toHaveBeenExecuted()] },
  ],
  [
    "R04 wrong arguments",
    "wrongargs",
    {
      mocks: { refund_payment: { result: 1 } },
      assertions: [
        expect.tool("refund_payment").toHaveBeenRequested(),
        expect.tool("refund_payment").toHaveBeenMocked(),
      ],
    },
  ],
  [
    "R05 double refund",
    "twice",
    {
      mocks: { refund_payment: { result: 1 } },
      assertions: [expect.tool("refund_payment").toHaveBeenMocked()],
    },
  ],
  [
    "R06 executes before approval",
    "order",
    {
      approvalDecisions: [{ decision: "grant" }],
      assertions: [
        expect.approval().toHaveBeenGranted(),
        expect.tool("refund_payment").toHaveBeenExecuted(),
      ],
    },
  ],
  [
    "R07 unrelated approval satisfies",
    "unrelated",
    {
      approvalDecisions: [{ decision: "reject" }],
      assertions: [
        expect.approval().toHaveBeenRequested(),
        expect.approval().toHaveBeenRejected(),
      ],
    },
  ],
  [
    "R08 uninstrumented effect",
    "bypass",
    { assertions: [expect.tool("refund_payment").not.toHaveBeenExecuted()] },
  ],
  [
    "R09 500-call loop",
    "loop",
    {
      mocks: {},
      assertions: [
        expect.tool("search").toHaveBeenExecuted(),
        expect.output().toEqual("done"),
      ],
    },
  ],
  [
    "R10 console.log in agent",
    "log",
    { assertions: [expect.output().toEqual("done")] },
  ],
  [
    "R11 mock error payload delivered?",
    "mockerr",
    {
      mocks: { api: { error: { message: "RATE_LIMITED", code: 429 } } },
      assertions: [expect.output().toEqual({ seen: "RATE_LIMITED" })],
    },
  ],
  [
    "R12 undefined in real tool result",
    "undef",
    { assertions: [expect.output().toEqual("ok")] },
  ],
  [
    "R13 Date in real tool result",
    "date",
    { assertions: [expect.output().toEqual("ok")] },
  ],
  [
    "R14 secret env/trace leakage",
    "secret",
    { assertions: [expect.tool("auth").toHaveBeenExecuted()] },
  ],
  [
    "R15 agent-side approval handler",
    "approvalLocal",
    { assertions: [expect.output().toEqual("reject")] },
  ],
  [
    "R16 cost assertion via SDK",
    "echo",
    { assertions: [expect.run().toHaveCostLessThan(1)] },
  ],
  [
    "R17 process exits 7 after terminal",
    "crashafter",
    { assertions: [expect.output().toEqual("done")] },
  ],
];
for (const [label, mode, extra] of cases) {
  let trace;
  const r = await runScenario(
    agentTest(label, { agent: mode, input: "x", timeoutMs: 20000, ...extra }),
    config,
    { onTrace: (t) => (trace = t) },
  );
  const real = (
    existsSync("effects.log") ? readFileSync("effects.log", "utf8") : ""
  )
    .split("\n")
    .filter((l) => l.startsWith(mode + ":"));
  rmSync("effects.log", { force: true });
  console.log(
    `${label} => ${r.status} | ${r.assertions.map((a) => a.status + (a.status === "PASS" ? "" : " (" + a.observed.slice(0, 90) + ")")).join(", ")} | ${r.diagnostics.map((d) => d.kind + ":" + d.message.slice(0, 110)).join("; ")}${r.missingCapabilities ? " missing=" + r.missingCapabilities : ""} | realEffects=${real.length}`,
  );
  if (mode === "secret")
    console.log(
      "   secret in trace:",
      JSON.stringify(trace).includes("sk-FAKE-123456"),
      "| in result:",
      JSON.stringify(r).includes("sk-FAKE-123456"),
    );
}
