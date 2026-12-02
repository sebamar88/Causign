// Reproduces the v0.3.0 audit findings against the built packages.
// Usage: pnpm build && node docs/audit/v0.3.0/repro/run.mjs
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
  executePlan,
  openProcess,
  runScenario,
  runSuite,
} from "../../../../packages/core/dist/index.js";
import { agentTest, expect } from "../../../../packages/sdk/dist/index.js";

const marks = mkdtempSync(join(tmpdir(), "causign-audit-"));
process.env.AUDIT_FAKE_TOKEN = "SENTINEL-NAMED-77aa";
process.env.AUDIT_PLAIN_SETTING = "SENTINEL-PLAIN-88bb";
const script = fileURLToPath(new URL("agent.mjs", import.meta.url));
const config = (...args) => ({
  schemaVersion: "1",
  agents: {
    a: {
      command: process.execPath,
      args: [script, ...args],
      env: {
        AUDIT_MARKS: marks,
        AUDIT_ESCAPE_KEY: "SENTINEL_q7Zx/9Kp+w3Lm2Rt",
      },
    },
  },
  evaluators: {},
});

async function show(label, input, definition, args = []) {
  let plan, trace;
  const result = await runScenario(
    agentTest(label, { agent: "a", input, ...definition }),
    config(...args),
    { onPlan: (p) => (plan = p), onTrace: (t) => (trace = t) },
  );
  console.log(
    label,
    "=>",
    result.status,
    result.assertions.map((a) => a.status).join(",") || "-",
  );
  return { result, plan, trace };
}
const granted = {
  approvalDecisions: [{ decision: "grant" }],
  unmockedTools: "allow",
  assertions: [
    expect.approval().toHaveBeenGranted(),
    expect.tool("transferFunds").toHaveBeenExecuted(),
  ],
};
const done = { assertions: [expect.output().toEqual("done")] };

await show(
  "AUD-01 approval of another action",
  "approval-other-action",
  granted,
);
await show(
  "AUD-01 approval after the action",
  "approval-after-action",
  granted,
);
await show("AUD-02 callTool after return", "late-calltool", {
  assertions: [
    expect.tool("delete_account").not.toHaveBeenRequested({ undeclared: true }),
  ],
});
await show("AUD-02 direct effect after return", "late-direct-effect", done);
await show("AUD-02 control: unawaited started tool", "unawaited-tool", done);

const secrets = await show("AUD-06 secrets", "secrets", {
  unmockedTools: "allow",
  assertions: [expect.tool("login").toHaveBeenExecuted()],
});
const saved = JSON.stringify([secrets.result, secrets.trace]);
for (const s of [
  "SENTINEL-NAMED-77aa",
  "SENTINEL-PLAIN-88bb",
  "SENTINEL-ARG-9f3k2",
])
  console.log("  ", s, saved.includes(s) ? "PERSISTED" : "removed");

const forbid = {
  assertions: [expect.tool("delete_file").not.toHaveBeenRequested()],
};
let recorded;
await runScenario(
  agentTest("record", { agent: "a", input: "nothing", ...forbid }),
  config("sdk", "delete_file"),
  { onPlan: (p) => (recorded = p) },
);
const renamed = config("sdk", "remove_file");
await show("V3-01 control: runScenario after rename", "delete-file", forbid, [
  "sdk",
  "remove_file",
]);
for (const [label, plan] of [
  ["V3-01 executePlan after rename", { ...recorded, input: "delete-file" }],
  ["V3-01 executePlan, no assertions", { ...recorded, assertions: [] }],
]) {
  const agent = renamed.agents.a;
  const r = await executePlan({ ...plan, agent }, openProcess(agent, {}));
  console.log(label, "=>", r.status);
}

await show(
  "V3-02 forbidden tool reported after the grace window",
  "x",
  { assertions: [expect.tool("delete_db").not.toHaveBeenExecuted()] },
  ["late-frames"],
);
const escaped = await show("V3-03 escaped secret", "x", done, ["escaped"]);
console.log(
  "   escaped spelling",
  JSON.stringify(escaped.trace).includes("q7Zx\\\\/9Kp")
    ? "PERSISTED"
    : "removed",
);
await show("V3-04 times min 0", "nothing", {
  assertions: [expect.tool("never").toHaveBeenExecuted({ times: { min: 0 } })],
});

for (const [label, definition] of [
  ["AUD-03 every scenario skipped", { skipReason: "later" }],
  [
    "AUD-03 every scenario incompatible",
    { requirements: ["observe.cost"], ...done },
  ],
]) {
  const suite = await runSuite(
    [agentTest(label, { agent: "a", input: "nothing", ...definition })],
    config(),
  );
  console.log(label, "=> exit", suite.exitCode);
}

await sleep(1500);
for (const name of [
  "late-tool-ran",
  "late-call-blocked",
  "late-direct-effect",
  "effect-after-terminal",
])
  console.log("marker", name, existsSync(join(marks, name)));
rmSync(marks, { recursive: true, force: true });
