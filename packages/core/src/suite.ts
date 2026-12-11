import {
  validateScenarioCollection,
  type ScenarioDefinition,
  type CausignConfig,
  type ScenarioResult,
  type Diagnostic,
} from "@causign/protocol";
import { runScenario, type RunOptions } from "./execute.js";
import { suiteExitCode } from "./results.js";
import { redactResult, longestFirst } from "./redact.js";
import { prepareScenario } from "./compile.js";
export interface SuiteResult {
  schemaVersion: "1";
  results: ScenarioResult[];
  diagnostics: Diagnostic[];
  exitCode: number;
  interrupted: boolean;
}
export interface SuiteOptions extends RunOptions {
  /** Exit 0 for a suite in which every scenario was skipped. */
  allowAllSkipped?: boolean;
}
export async function runSuite(
  defs: ScenarioDefinition[],
  config: CausignConfig,
  options: SuiteOptions = {},
): Promise<SuiteResult> {
  validateScenarioCollection(defs);
  for (const def of defs) prepareScenario(def, config);
  const results: ScenarioResult[] = [];
  const diagnostics: Diagnostic[] = [];
  if (!defs.length)
    diagnostics.push({ kind: "configuration-error", message: "Empty suite" });
  const learned = new Set<string>();
  const onSecrets = (secrets: readonly string[]) => {
    for (const secret of secrets) learned.add(secret);
    options.onSecrets?.(secrets);
  };
  for (const def of defs) {
    if (options.signal?.aborted) break;
    results.push(await runScenario(def, config, { ...options, onSecrets }));
    if (options.signal?.aborted) break;
  }
  const interrupted = options.signal?.aborted ?? false;
  if (
    results.some(
      (result) => result.metadata?.["causign.modelResponses"] === "replayed",
    )
  )
    diagnostics.push({
      kind: "model-replay",
      message:
        "Model responses were replayed from a recording. These are not new inferences, and no usage, cost or latency of a live run was measured",
    });
  if (
    !interrupted &&
    !options.allowAllSkipped &&
    results.length &&
    results.every((r) => r.status === "SKIP")
  )
    diagnostics.push({
      kind: "all-skipped",
      message:
        "Every scenario was skipped, so nothing was verified. Remove a skipReason, or pass --allow-all-skipped (allowAllSkipped) if this is intended",
    });
  return {
    schemaVersion: "1",
    results: results.map((result) =>
      redactResult(result, longestFirst(learned)),
    ),
    diagnostics,
    exitCode: suiteExitCode(results, interrupted, options.allowAllSkipped),
    interrupted,
  };
}
