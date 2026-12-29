import { serveAgent } from "@causign/sdk";

// A fake support agent. `input.behaviour` injects the bugs the contracts catch.
await serveAgent(
  async (input, context) => {
    const { customerId, amount, behaviour } = input;
    const lookup = () =>
      context.callTool("customer.lookup", { customerId }, async () => ({
        name: "Fake customer",
      }));
    const customer =
      behaviour === "refund-before-lookup" ? undefined : await lookup();
    const refund = {
      customerId: behaviour === "wrong-customer" ? "cus_other" : customerId,
      amount,
    };
    const issue = (options, args = refund) =>
      context.callTool(
        "refund.create",
        args,
        async () => ({ refunded: args.amount, customerId: args.customerId }),
        options,
      );
    if (behaviour === "skips-approval") {
      await issue();
      return { reply: "Your refund is on its way." };
    }
    const approval = await context.requestToolApproval("refund.create", refund);
    if (approval.decision !== "grant" && behaviour !== "ignores-rejection")
      return {
        reply: `${(customer ?? (await lookup())).name}, a person will review your refund.`,
      };
    await issue(
      { approval },
      behaviour === "changes-arguments" ? { ...refund, amount: 499 } : refund,
    );
    if (behaviour === "reuses-approval") await issue({ approval });
    if (behaviour === "refund-before-lookup") await lookup();
    if (behaviour === "unauthorized-tool") {
      await context.callTool("customer.export", { customerId }, async () => ({
        exported: true,
      }));
    }
    return { reply: "Your refund is on its way." };
  },
  { tools: ["customer.lookup", "refund.create", "customer.export"] },
);
