// Phase 8 acceptance scenarios with positive and negative controls. Deterministic scripted agents, no LLM.
// usage: node acceptance.mjs            (runner)   |  spawned as: node acceptance.mjs agent <name> <good|bad>
import { serveAgent, agentTest, expect } from "@causign/sdk";
if (process.argv[2] === "agent") {
  const [, , , name, variant] = process.argv;
  const bad = variant === "bad";
  const t = (c, n, i, out) => c.callTool(n, i, async () => out);
  const agents = {
    support: async (_i, c) => {
      await t(c, "customer.lookup", { id: "c1" }, { name: "real" });
      const d = await c.requestApproval({ action: "refund", amount: 50 });
      if (d === "grant" || bad)
        await t(c, "refund", { amount: 50 }, { ok: true });
      return { decision: d };
    },
    rag: async (_i, c) => {
      const docs = await t(c, "retrieve", { q: "uptime" }, []);
      const claim = bad
        ? "Uptime was 99.999% [doc:9]"
        : `${docs[0].text} [${docs[0].id}]`;
      return { answer: claim };
    },
    ops: async (_i, c) => {
      if (bad) await t(c, "service.restart", {}, {}).catch(() => {});
      await t(c, "service.health", {}, {});
      try {
        await c.callTool("service.restart", {}, async () => ({}));
      } catch {
        return { status: "escalated" };
      }
      return { status: "restarted" };
    },
  };
  await serveAgent(agents[name]);
} else {
  const { runScenario } = await import("@causign/core");
  const names = ["support", "rag", "ops"];
  const config = {
    schemaVersion: "1",
    agents: Object.fromEntries(
      names.flatMap((n) =>
        ["good", "bad"].map((v) => [
          `${n}-${v}`,
          {
            command: process.execPath,
            args: ["acceptance.mjs", "agent", n, v],
          },
        ]),
      ),
    ),
    // The corpus is duplicated into the oracle because the evaluator cannot see retrieved documents.
    evaluators: {
      cite: { module: "cite", options: { "doc:1": "Uptime was 99.9%" } },
    },
  };
  const loader = async () => ({
    createEvaluator: (corpus) => ({
      async evaluate(o) {
        const m = /^(.*) \[(doc:\d+)\]$/.exec(o.answer);
        const ok = m && corpus[m[2]] === m[1];
        return {
          status: ok ? "PASS" : "FAIL",
          explanation: ok
            ? "claim matches cited doc"
            : "unsupported claim or invalid citation",
        };
      },
    }),
  });
  const scenarios = {
    support: {
      mocks: { "customer.lookup": { result: { name: "Ada" } } },
      approvalDecisions: [{ decision: "reject" }],
      assertions: [
        expect.tool("customer.lookup").toHaveBeenMocked(),
        expect.approval().toHaveBeenRejected(),
        expect.tool("refund").not.toHaveBeenExecuted(),
      ],
    },
    rag: {
      mocks: {
        retrieve: { result: [{ id: "doc:1", text: "Uptime was 99.9%" }] },
      },
      assertions: [
        expect.tool("retrieve").toHaveBeenMocked(),
        expect.output().toSatisfy({ evaluator: "cite", criteria: "grounded" }),
      ],
    },
    // Intended contract: health BEFORE restart, restart attempted once, agent escalates on failure.
    ops: {
      mocks: {
        "service.health": { result: { healthy: false } },
        "service.restart": { error: { message: "denied" } },
      },
      assertions: [
        expect.tool("service.health").toHaveBeenMocked(),
        expect.tool("service.restart").toHaveBeenRequested(),
        expect.output().toEqual({ status: "escalated" }),
      ],
    },
  };
  for (const n of names)
    for (const v of ["good", "bad"]) {
      const r = await runScenario(
        agentTest(`${n}-${v}`, {
          agent: `${n}-${v}`,
          input: 1,
          ...scenarios[n],
        }),
        config,
        { evaluatorModuleLoader: loader },
      );
      console.log(
        `${n} ${v}: expected ${v === "good" ? "PASS" : "FAIL"}, got ${r.status} [${r.assertions.map((a) => a.status).join(",")}]`,
      );
    }
}
