import { serveAgent } from "@causign/sdk";
await serveAgent(async (input, context) => ({
  answer: "Fixture answer",
  citations: await context.callTool("retrieve", input, async () => [
    "fake document",
  ]),
}));
