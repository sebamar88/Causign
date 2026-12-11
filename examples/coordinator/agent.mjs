import { serveAgent } from "@causign/sdk";
await serveAgent(async (_, context) =>
  Promise.all(
    ["research", "review"].map((role) =>
      context.callTool("worker", { role }, async () => ({ role, fake: true })),
    ),
  ),
);
