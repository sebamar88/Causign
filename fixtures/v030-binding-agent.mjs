// An SDK agent that binds tool calls to approvals, rightly or wrongly.
// usage: node v030-binding-agent.mjs <mode>
import * as sdk from "../packages/sdk/dist/index.js";

const [mode] = process.argv.slice(2);
const args = { amount: 5 };
const transfer = async () => "sent";

await sdk.serveAgent(async (_input, context) => {
  const call = (approval) =>
    context.callTool("transfer", args, transfer, { approval });
  const ask = () => context.requestToolApproval("transfer", args);
  switch (mode) {
    case "good": {
      const approval = await ask();
      if (approval.decision === "grant") await call(approval);
      break;
    }
    case "ignoresRejection":
      await call(await ask());
      break;
    case "shared": {
      const approval = await ask();
      await Promise.all([call(approval), call(approval)]);
      break;
    }
    case "each": {
      const [a, b] = await Promise.all([ask(), ask()]);
      await Promise.all([call(a), call(b)]);
      break;
    }
    case "foreign":
      try {
        await call({ decision: "grant" });
      } catch {
        // The agent swallows the error; the run must still end as ERROR.
      }
      break;
  }
  return "done";
});
