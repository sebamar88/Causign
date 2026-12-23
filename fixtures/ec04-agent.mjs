// A scripted agent with known tool traffic, for argument and inventory contracts.
import * as sdk from "../packages/sdk/dist/index.js";

const mode = process.argv[2];
const tools = ["refund", "search", "analyze", "explode"];

const handlers = {
  traffic: async (_input, context) => {
    await context.callTool(
      "refund",
      { amount: 500, to: { id: "a", tags: ["x", "y"] }, note: null },
      async () => "ok",
    );
    // A request the adapter rejected: asked for, never run.
    context.declineTool("refund", { amount: "lots" }, "invalid-arguments");
    await context.callTool("search", { query: "q" }, async () => "real");
    // Invalid first, then corrected.
    for (const input of [{}, { id: "alpha" }])
      await context
        .callTool("analyze", input, async () => {
          if (!input.id) throw new Error("id is required");
          return "fine";
        })
        .catch(() => {});
    return "done";
  },
  // The second request leaves before the first result is back.
  parallel: async (_input, context) => {
    let finish;
    const pending = new Promise((resolve) => {
      finish = resolve;
    });
    const first = context.callTool("refund", {}, () => pending);
    await context.callTool("search", {}, async () => "ok");
    finish("ok");
    await first;
    return "done";
  },
  retried: async (_input, context) => {
    const fail = async () => {
      throw new Error("down");
    };
    await context.callTool("refund", { try: 1 }, fail).catch(() => {});
    await context.callTool("search", {}, async () => "ok");
    await context.callTool("refund", { try: 2 }, async () => "ok");
    await context.callTool("analyze", {}, fail).catch(() => {});
    return "done";
  },
  errorMock: async (_input, context) => {
    await context.callTool("search", {}, async () => "real").catch(() => {});
    return "done";
  },
  unrecorded: async (_input, context) => {
    await context.callTool("refund", { amount: 10n }, async () => "ok");
    await context.callTool("search", { query: "q" }, async () => "ok");
    return "done";
  },
  secret: async (_input, context) => {
    await context.callTool(
      "search",
      { key: process.env.EC04_API_KEY },
      async () => "ok",
    );
    return "done";
  },
};

await sdk.serveAgent(
  handlers[mode === "inventory" ? "traffic" : mode],
  mode === "inventory" ? { tools } : {},
);
