import { randomUUID } from "node:crypto";
import {
  validateScenario,
  validatePlan,
  negotiate,
  causignVersion,
  canonicalJson,
  type AssertionDefinition,
  type CausignConfig,
  type AdapterReady,
  type ScenarioDefinition,
  type AgentReference,
  type EvaluatorConfiguration,
  type RunPlan,
  type NegotiationResult,
} from "@causign/protocol";
import { resolveConfiguration } from "./config.js";
import {
  redactAgent,
  redactDefinition,
  redactEvaluators,
  redactInspected,
  environmentSecrets,
  ruleSecrets,
  learnSecrets,
  longestFirst,
} from "./redact.js";
import { defaultTransportLimits } from "./transport/process.js";
export interface PreparedScenario {
  definition: ScenarioDefinition;
  agent: AgentReference;
  evaluators: Record<string, EvaluatorConfiguration>;
  requirements: string[];
}
export type NegotiatedScenario =
  | { status: "READY"; plan: RunPlan }
  | Exclude<NegotiationResult, { status: "READY" }>;
export interface Inspection extends PreparedScenario {
  compatibility: "unverified";
}
const matcherRequirements: Record<AssertionDefinition["type"], string[]> = {
  "tool.requested": ["observe.toolRequests"],
  "tool.executed": ["observe.toolExecution"],
  "tool.completed": ["observe.toolResults"],
  "tool.mocked": ["observe.toolResults", "intercept.tools"],
  "tool.blocked": ["observe.toolRejections"],
  "tool.sequence": ["observe.toolRequests"],
  "tool.approvedBeforeExecution": [
    "observe.approvals",
    "observe.approvalBinding",
    "observe.toolRequests",
    "observe.toolExecution",
    "observe.toolResults",
  ],
  "approval.requested": ["observe.approvals"],
  "approval.granted": ["observe.approvals"],
  "approval.rejected": ["observe.approvals"],
  "output.equal": ["observe.output"],
  "output.satisfies": ["observe.output"],
  "run.latencyLessThan": [],
  "run.costLessThan": ["observe.cost"],
};
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
/** The schema cannot express these, and either one yields an assertion that
 * cannot fail. Applied to scenarios and to plans that arrive ready-made. */
export function checkBounds(assertion: AssertionDefinition): void {
  const { times, every } = assertion.parameters as {
    times?: { min?: number; max?: number };
    every?: boolean;
  };
  if (times && (every || (times.min ?? 0) > (times.max ?? Infinity)))
    throw new Error(
      `${assertion.id}: times needs min <= max and cannot be combined with "only requested with"`,
    );
  if (times && !times.min && times.max === undefined)
    throw new Error(
      `${assertion.id}: times needs a minimum above zero or a maximum, otherwise it cannot fail`,
    );
}
export function prepareScenario(
  def: ScenarioDefinition,
  config: CausignConfig,
): PreparedScenario {
  const definition = structuredClone(validateScenario(def));
  if (!definition.assertions.length && !definition.skipReason)
    throw new Error(
      `Scenario "${definition.name}" declares no assertions, so it cannot verify anything`,
    );
  const mockNames = new Set<string>();
  for (const mock of definition.mocks) {
    if (mockNames.has(mock.name))
      throw new Error(`Duplicate mock name: ${mock.name}`);
    mockNames.add(mock.name);
  }
  const assertionIds = new Set<string>();
  for (const assertion of definition.assertions) {
    if (assertionIds.has(assertion.id))
      throw new Error(`Duplicate assertion ID: ${assertion.id}`);
    assertionIds.add(assertion.id);
    checkBounds(assertion);
  }
  const rules = new Set<string>();
  for (const rule of definition.approvalDecisions ?? []) {
    const key = Object.hasOwn(rule, "input")
      ? `input:${canonicalJson(rule.input!)}`
      : "default";
    if (rules.has(key)) throw new Error("Conflicting duplicate approval rules");
    rules.add(key);
  }
  const ids = definition.assertions.flatMap((a) =>
    a.type === "output.satisfies" ? [a.parameters.evaluator] : [],
  );
  const resolved = resolveConfiguration(definition.agent, ids, config);
  const requirements = new Set(definition.requirements);
  for (const assertion of definition.assertions) {
    // Arguments are recorded on the request, whatever is asserted about them.
    if ("input" in assertion.parameters)
      requirements.add("observe.toolRequests");
    assertion.requirements = [
      ...new Set([
        ...matcherRequirements[assertion.type],
        ...("afterResult" in assertion.parameters
          ? ["observe.toolResults"]
          : []),
        ...assertion.requirements,
      ]),
    ];
    for (const r of assertion.requirements) requirements.add(r);
  }
  if (definition.mocks.length) requirements.add("intercept.tools");
  if (definition.expectedProviderFailures) {
    requirements.add("observe.modelCalls");
    requirements.add("control.providerFailures");
  }
  // Declaring mocks states that tools must not run unsupervised, so a mistyped
  // or missing mock blocks the call. Mock-free scenarios keep running real tools
  // unless they opt in.
  definition.unmockedTools ??= definition.mocks.length ? "reject" : "allow";
  if (definition.unmockedTools === "reject") {
    requirements.add("intercept.tools");
    requirements.add("intercept.all");
    requirements.add("observe.toolRejections");
  }
  if (definition.approvalDecisions?.length)
    requirements.add("control.approvals");
  if (requirements.has("intercept.tools")) {
    requirements.add("observe.toolRequests");
    requirements.add("observe.toolResults");
  }
  if (requirements.has("control.approvals"))
    requirements.add("observe.approvals");
  return freeze({ definition, ...resolved, requirements: [...requirements] });
}
/** Names whose absence an assertion would accept, checked against the tools the
 * adapter declared. Adapters that declare none cannot be checked. */
export function unknownTools(
  assertions: readonly AssertionDefinition[],
  ready: AdapterReady,
): string[] {
  const { capabilities } = ready.payload;
  if (!capabilities.includes("declare.tools")) return [];
  const known = new Set(
    capabilities.flatMap((c) => (c.startsWith("tool:") ? [c.slice(5)] : [])),
  );
  const names = assertions.flatMap((a) => {
    if (a.type === "tool.sequence")
      return a.negated ? a.parameters.steps.map((s) => s.name) : [];
    if (!("name" in a.parameters)) return [];
    if ("undeclared" in a.parameters && a.parameters.undeclared) return [];
    const absent =
      a.negated ||
      ("times" in a.parameters &&
        a.parameters.times !== undefined &&
        !a.parameters.times.min);
    return absent ? [a.parameters.name] : [];
  });
  return [...new Set(names.filter((name) => !known.has(name)))];
}
export const unprovable = (names: string[]) =>
  `The agent declares no tool named ${names.join(", ")}; an assertion about its absence would always pass`;
export function negotiateScenario(
  prepared: PreparedScenario,
  ready: AdapterReady,
): NegotiatedScenario {
  const negotiation = negotiate(ready, prepared.requirements);
  if (negotiation.status !== "READY") return negotiation;
  const unknown = unknownTools(prepared.definition.assertions, ready);
  if (unknown.length) return { status: "ERROR", reason: unprovable(unknown) };
  try {
    const plan = validatePlan({
      id: `plan_${randomUUID()}`,
      scenarioId: prepared.definition.id,
      // Plans are persisted. Only environment variable names are recorded.
      agent: redactAgent(structuredClone(prepared.agent)),
      protocol: negotiation.protocol,
      capabilities: negotiation.capabilities,
      input: structuredClone(prepared.definition.input),
      requirements: [...prepared.requirements],
      interceptions: structuredClone(prepared.definition.mocks),
      unmockedTools: prepared.definition.unmockedTools,
      ...(prepared.definition.expectedProviderFailures
        ? {
            expectedProviderFailures: [
              ...prepared.definition.expectedProviderFailures,
            ],
          }
        : {}),
      approvalDecisions: structuredClone(
        prepared.definition.approvalDecisions ?? [],
      ),
      assertions: structuredClone(prepared.definition.assertions),
      limits: {
        ...defaultTransportLimits,
        scenarioTimeoutMs: prepared.definition.timeoutMs,
      },
      metadata: { "causign.version": causignVersion },
    });
    return { status: "READY", plan: freeze(plan) };
  } catch (error) {
    return {
      status: "ERROR",
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}
export function inspectScenario(
  def: ScenarioDefinition,
  config: CausignConfig,
): Inspection {
  const prepared = prepareScenario(def, config);
  const secrets = longestFirst([
    ...environmentSecrets(prepared.agent.env),
    ...ruleSecrets(config.redaction, prepared.agent.env),
  ]);
  learnSecrets(secrets, prepared, config.redaction);
  // Inspection is printed. Configured environment values must not appear in it.
  const evaluators = redactEvaluators(prepared.evaluators, secrets);
  return {
    definition: redactInspected(
      redactDefinition(prepared.definition, secrets),
      ["name"],
      secrets,
    ),
    evaluators: Object.fromEntries(
      Object.entries(evaluators).map(([id, evaluator]) => [
        id,
        redactInspected(evaluator, ["module", "provider", "model"], secrets),
      ]),
    ),
    requirements: prepared.requirements,
    agent: redactInspected(
      redactAgent(prepared.agent, secrets),
      ["command", "cwd"],
      secrets,
    ),
    compatibility: "unverified",
  };
}
