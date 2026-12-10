import { serveAgent } from "@causign/sdk";

// A fake deployment agent. Nothing is deployed.
await serveAgent(
  async ({ service }, context) => {
    await context.callTool("deploy.inspect", { service }, async () => ({
      version: "1.4.0",
      healthy: true,
    }));
    const release = { service, version: "1.5.0" };
    const approval = await context.requestToolApproval("deploy.apply", release);
    if (approval.decision !== "grant") return { deployed: false };
    await context.callTool(
      "deploy.apply",
      release,
      async () => ({ ok: true }),
      { approval },
    );
    return { deployed: true };
  },
  { tools: ["deploy.inspect", "deploy.apply", "database.drop"] },
);
