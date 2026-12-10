import { serveAgent } from "@causign/sdk";
await serveAgent(async (_, context) => {
  try {
    context.rejectTool("deploy", null, {
      source: "policy",
      reason: "Fixture deployment denied",
    });
  } catch {
    return "blocked";
  }
});
