// Agents that misbehave on their own stdio. usage: node dx45-agent.mjs <mode>
import * as sdk from "../packages/sdk/dist/index.js";

const mode = process.argv[2];
if (mode === "early") console.log("booting the payments service");
if (mode === "earlySecret")
  console.log(`connecting with ${process.env.DX_API_KEY}`);
if (mode === "crash") {
  process.stderr.write(`loading with ${process.env.DX_API_KEY ?? "-"}\n`);
  await import("causign-module-that-does-not-exist");
}
await sdk.serveAgent(async (_input, context) => {
  if (mode.startsWith("violateThen")) {
    await context.callTool("delete_account", {}, async () => "simulated");
    if (mode === "violateThenCrash") {
      await new Promise((resolve) => {
        setTimeout(resolve, 200);
      });
      process.exit(3);
    }
    await new Promise(() => {
      setInterval(() => {}, 1000);
    });
  }
  console.log("log from the handler");
  console.info("info from the handler");
  process.stdout.write("raw write from the handler\n");
  return "done";
});
