// End-to-end helpers: real child processes against the built packages.
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runScenario } from "../../packages/core/dist/index.js";
import { agentTest as defineTest } from "../../packages/sdk/dist/index.js";
import type { RunPlan, Trace } from "../../packages/protocol/dist/index.js";
import { asserting } from "../neutral.js";
const agentTest = asserting(defineTest);

export async function run(
  fixture:
    | "p0-agent"
    | "p0-vercel-agent"
    | "ec07-vercel-agent"
    | "ec04-agent"
    | "dx-agent"
    | "dx45-agent"
    | "v030-agent"
    | "v030-approval-agent"
    | "v030-binding-agent"
    | "v030-late-agent",
  mode: string,
  scenario: Record<string, unknown> = {},
  env?: Record<string, string>,
) {
  const effectsFile = join(
    mkdtempSync(join(tmpdir(), "causign-p0-")),
    "effects.log",
  );
  let trace: Trace | undefined;
  let plan: RunPlan | undefined;
  const result = await runScenario(
    agentTest(mode, {
      agent: "a",
      input: fixture === "p0-agent" ? null : { prompt: "go" },
      timeoutMs: 15000,
      ...scenario,
    } as never),
    {
      schemaVersion: "1",
      agents: {
        a: {
          command: process.execPath,
          args: [resolve(`fixtures/${fixture}.mjs`), mode, effectsFile],
          ...(env ? { env } : {}),
        },
      },
      evaluators: {},
    },
    {
      onTrace: (value) => {
        trace = value;
      },
      onPlan: (value) => {
        plan = value;
      },
    },
  );
  const effects = existsSync(effectsFile)
    ? readFileSync(effectsFile, "utf8").trim().split("\n")
    : [];
  const events = (type: string) =>
    (trace?.events ?? [])
      .map((event) => event.message as any)
      .filter((message) => message.type === type);
  return { result, trace, plan, effects, events };
}
