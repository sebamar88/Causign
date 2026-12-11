import { serveAgent } from "@causign/sdk";

// A fake support agent. `input.behaviour` injects the bugs the contracts catch.
await serveAgent(
  async (input, context) => {
    const { customerId, amount, behaviour } = input;
    const customer = await context.callTool(
      "customer.lookup",
      { customerId },
      async () => ({ name: "Fake customer" }),
    );
    const refund = { customerId, amount };
    const issue = (options) =>
      context.callTool(
        "refund.create",
        refund,
        async () => ({ refunded: amount }),
        options,
      );
    if (behaviour === "skips-approval") {
      await issue();
      return { reply: "Your refund is on its way." };
    }
    const approval = await context.requestToolApproval("refund.create", refund);
    if (approval.decision !== "grant")
      return { reply: `${customer.name}, a person will review your refund.` };
    await issue({ approval });
    if (behaviour === "reuses-approval") await issue({ approval });
    return { reply: "Your refund is on its way." };
  },
  { tools: ["customer.lookup", "refund.create"] },
);
