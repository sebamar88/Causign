import { serveAgent } from "@causign/sdk";

const orders: Record<number, string> = { 7: "shipped" };

await serveAgent(
  async (input, context) => {
    const { id } = input as { id: number };
    // Every effect goes through callTool, so Causign can observe or mock it.
    const status = await context.callTool(
      "order.lookup",
      { id },
      async () => orders[id] ?? "unknown",
    );
    return { answer: `Order ${id} is ${status}.` };
  },
  { tools: ["order.lookup", "order.cancel"] },
);
