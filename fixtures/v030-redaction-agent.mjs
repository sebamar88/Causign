// An SDK agent that handles synthetic credentials the runner has no env for.
import * as sdk from "../packages/sdk/dist/index.js";

const password = "synthetic-pass-9911";
const token = "tok_synthetic_abcdef123456";

await sdk.serveAgent(async (_input, context) => {
  process.stderr.write(`login with ${password} and ${token}\n`);
  await context.callTool(
    "login",
    // Two different secret keys must not collapse into one.
    { user: "ana", password, [token]: "a", [`${token}_2`]: "b" },
    async () => ({ session: [{ apiKey: password }], note: `issued ${token}` }),
  );
  return { reply: `used ${password} / ${token} / literal-synthetic-value` };
});
