// An SDK agent that asks for something after its run has completed.
// usage: node v030-late-agent.mjs <mode> <effects file>
import { appendFileSync } from "node:fs";
import * as sdk from "../packages/sdk/dist/index.js";

const [mode, effects] = process.argv.slice(2);
const note = (line) => effects && appendFileSync(effects, `${line}\n`);
const execute = async () => {
  note("ran");
  return "gone";
};
const rejection = { source: "adapter", reason: "no" };

await sdk.serveAgent(async (_input, context) => {
  const remove = (name = "delete_account") =>
    context.callTool(name, { token: "causign-fake-late-secret-7731" }, execute);
  const late = {
    callTool: [remove],
    requestApproval: [() => context.requestApproval({ amount: 5 })],
    requestToolApproval: [
      () => context.requestToolApproval("delete_account", {}),
    ],
    rejectTool: [() => context.rejectTool("delete_account", {}, rejection)],
    declineTool: [() => context.declineTool("delete_account", {}, "no")],
    many: [remove, remove, remove],
    emptyName: [() => remove("")],
    violated: [remove],
    fails: [remove],
  }[mode];
  if (mode === "violated") await remove();
  setTimeout(async () => {
    for (const work of late) {
      try {
        await work();
      } catch {
        note("threw");
      }
    }
  }, 150);
  if (mode === "fails") throw new Error("the agent failed");
  return "done";
});
