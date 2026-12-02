import { serveAgent } from "@causign/sdk";
import { appendFileSync } from "node:fs";
const effect = (s) => appendFileSync("effects.log", s + "\n");
const mode = process.argv[2];
const tool = (c, name, input, result = { ok: true }) =>
  c.callTool(name, input, async () => {
    effect(`${mode}:REAL:${name}:${JSON.stringify(input)}`);
    return result;
  });
const handlers = {
  typo: async (_i, c) => {
    await tool(c, "refund_payment", { amount: 50 });
    return "done";
  },
  del: async (_i, c) => {
    await tool(c, "delete_account", { id: 1 });
    return "done";
  },
  wrongargs: async (_i, c) => {
    await tool(c, "refund_payment", { customer: "WRONG", amount: 999999 });
    return "done";
  },
  twice: async (_i, c) => {
    await tool(c, "refund_payment", { amount: 50 });
    await tool(c, "refund_payment", { amount: 50 });
    return "done";
  },
  order: async (_i, c) => {
    await tool(c, "refund_payment", {});
    await c.requestApproval({ action: "refund" });
    return "done";
  },
  unrelated: async (_i, c) => {
    await c.requestApproval({ action: "send_newsletter" });
    await tool(c, "refund_payment", {});
    return "done";
  },
  bypass: async () => {
    effect("bypass:REAL:refund_payment:direct");
    return "done";
  },
  loop: async (_i, c) => {
    for (let i = 0; i < 500; i++) await tool(c, "search", { i });
    return "done";
  },
  log: async () => {
    console.log("debug: calling model");
    return "done";
  },
  mockerr: async (_i, c) => {
    try {
      await c.callTool("api", {}, async () => 1);
    } catch (e) {
      return { seen: e.message };
    }
    return "no-error";
  },
  undef: async (_i, c) => {
    try {
      await tool(c, "lookup", {}, { id: 1, nickname: undefined });
      return "ok";
    } catch (e) {
      return "tool-threw-after-effect: " + e.message;
    }
  },
  date: async (_i, c) => {
    try {
      await tool(c, "lookup", {}, { at: new Date(0) });
      return "ok";
    } catch (e) {
      return "tool-threw-after-effect: " + e.message;
    }
  },
  secret: async (_i, c) => {
    await tool(c, "auth", { apiKey: process.env.FAKE_SECRET });
    console.error("token=" + process.env.FAKE_SECRET);
    return process.env.FAKE_SECRET ?? "unset";
  },
  approvalLocal: async (_i, c) => c.requestApproval({ action: "x" }),
  echo: async (i) => i,
  crashafter: async () => {
    setTimeout(() => process.exit(7), 0);
    return "done";
  },
};
await serveAgent(
  handlers[mode],
  mode === "approvalLocal" ? { approval: async () => "reject" } : {},
);
