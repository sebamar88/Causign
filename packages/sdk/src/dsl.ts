import {
  validateJsonValue,
  validateScenario,
  validateScenarioCollection,
  type ScenarioDefinition,
  type AssertionDefinition,
  type JsonValue,
} from "@causign/protocol";
import { normalizeMocks, type MockInput } from "./mocks.js";
export type ScenarioInput = Omit<
  ScenarioDefinition,
  | "schemaVersion"
  | "id"
  | "name"
  | "mocks"
  | "assertions"
  | "requirements"
  | "timeoutMs"
> &
  Partial<
    Pick<ScenarioDefinition, "id" | "assertions" | "requirements" | "timeoutMs">
  > & { mocks?: MockInput };
type Kind = AssertionDefinition["type"];
const requirements: Record<Kind, string[]> = {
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
function assertion<K extends Kind>(
  type: K,
  parameters: Extract<AssertionDefinition, { type: K }>["parameters"],
  negated: boolean,
): AssertionDefinition {
  return {
    id: `assertion:${type}`,
    type,
    parameters,
    negated,
    requirements: [...requirements[type]],
  } as AssertionDefinition;
}
export interface ToolMatch {
  /** Arguments of the request. Objects match partially, at any depth, unless
   * `exact` is set; arrays always need the same items in the same order. */
  input?: JsonValue;
  exact?: boolean;
  /** How many matching observations; at least one when omitted. */
  times?: number | { min?: number; max?: number };
  /** The name is deliberately not one of the agent's tools, for example one a
   * model might invent. Otherwise forbidding an undeclared name is an error. */
  undeclared?: boolean;
}
export type SequenceStep =
  string | { name: string; input?: JsonValue; exact?: boolean };
const argumentsOf = ({
  input,
  exact,
}: {
  input?: JsonValue;
  exact?: boolean;
}) =>
  input === undefined
    ? {}
    : { input, match: exact ? ("exact" as const) : ("partial" as const) };
type Matcher = (match?: ToolMatch) => AssertionDefinition;
// Named so that the type after `.not` is not inferred as `any`.
/** An approval requirement cannot be negated, so `.not` does not offer it. */
export type NegatedToolExpectation = Omit<
  ToolExpectation,
  "not" | "toHaveBeenApprovedBeforeExecution"
> & { readonly not: ToolExpectation };
export interface ToolExpectation {
  readonly not: NegatedToolExpectation;
  toHaveBeenRequested: Matcher;
  toHaveBeenExecuted: Matcher;
  toHaveBeenCompleted: Matcher;
  toHaveBeenMocked: Matcher;
  toHaveBeenBlocked: Matcher;
  /** Every execution, mocked ones included, used its own approval: requested
   * for this tool with the same arguments, granted before the call, used once.
   * Fails when the tool never ran. */
  toHaveBeenApprovedBeforeExecution: () => AssertionDefinition;
  /** Requested at least once, and never with other arguments: a rejected or
   * corrected request still counts against it. */
  toOnlyHaveBeenRequestedWith: (
    input: JsonValue,
    options?: { exact?: boolean },
  ) => AssertionDefinition;
}
export interface ApprovalExpectation {
  readonly not: ApprovalExpectation;
  toHaveBeenRequested: () => AssertionDefinition;
  toHaveBeenGranted: () => AssertionDefinition;
  toHaveBeenRejected: () => AssertionDefinition;
}
export interface OutputExpectation {
  readonly not: OutputExpectation;
  toEqual: (value: JsonValue) => AssertionDefinition;
  toSatisfy: (
    parameters: Extract<
      AssertionDefinition,
      { type: "output.satisfies" }
    >["parameters"],
  ) => AssertionDefinition;
}
export interface RunExpectation {
  readonly not: RunExpectation;
  toHaveLatencyLessThan: (milliseconds: number) => AssertionDefinition;
  toHaveCostLessThan: (amount: number) => AssertionDefinition;
}
function tool(name: string, negated = false): ToolExpectation {
  const matcher =
    <K extends "requested" | "executed" | "completed" | "mocked" | "blocked">(
      kind: K,
    ) =>
    (match: ToolMatch = {}) => {
      const { times } = match;
      return assertion(
        `tool.${kind}` as "tool.requested",
        {
          name,
          ...argumentsOf(match),
          ...(match.undeclared ? { undeclared: true } : {}),
          ...(times === undefined
            ? {}
            : {
                times:
                  typeof times === "number"
                    ? { min: times, max: times }
                    : times,
              }),
        },
        negated,
      );
    };
  return {
    // The approval matcher still exists here and throws; the type hides it.
    get not() {
      return tool(name, !negated) as unknown as NegatedToolExpectation;
    },
    toHaveBeenRequested: matcher("requested"),
    toHaveBeenExecuted: matcher("executed"),
    toHaveBeenCompleted: matcher("completed"),
    toHaveBeenMocked: matcher("mocked"),
    toHaveBeenBlocked: matcher("blocked"),
    toHaveBeenApprovedBeforeExecution: () => {
      if (negated)
        throw new Error(
          "toHaveBeenApprovedBeforeExecution cannot be negated; use not.toHaveBeenExecuted() for the rejection path",
        );
      return assertion("tool.approvedBeforeExecution", { name }, false);
    },
    toOnlyHaveBeenRequestedWith: (
      input: JsonValue,
      options: { exact?: boolean } = {},
    ) =>
      assertion(
        "tool.requested",
        { name, ...argumentsOf({ ...options, input }), every: true },
        negated,
      ),
  };
}
/** Requests in this order; other requests may come in between. With
 * `afterResult`, each step is requested only after the previous one returned
 * successfully, from the real tool or a mock. */
const sequence = (
  steps: SequenceStep[],
  options: { afterResult?: boolean } = {},
) => {
  const result = assertion(
    "tool.sequence",
    {
      steps: steps.map((step) =>
        typeof step === "string"
          ? { name: step }
          : { name: step.name, ...argumentsOf(step) },
      ) as Extract<
        AssertionDefinition,
        { type: "tool.sequence" }
      >["parameters"]["steps"],
      ...(options.afterResult ? { afterResult: true as const } : {}),
    },
    false,
  );
  if (options.afterResult) result.requirements.push("observe.toolResults");
  return result;
};
function approval(negated = false): ApprovalExpectation {
  return {
    get not() {
      return approval(!negated);
    },
    toHaveBeenRequested: () => assertion("approval.requested", {}, negated),
    toHaveBeenGranted: () => assertion("approval.granted", {}, negated),
    toHaveBeenRejected: () => assertion("approval.rejected", {}, negated),
  };
}
function output(negated = false): OutputExpectation {
  return {
    get not() {
      return output(!negated);
    },
    toEqual: (value: JsonValue) =>
      assertion("output.equal", { value }, negated),
    toSatisfy: (
      parameters: Extract<
        AssertionDefinition,
        { type: "output.satisfies" }
      >["parameters"],
    ) => assertion("output.satisfies", parameters, negated),
  };
}
function run(negated = false): RunExpectation {
  return {
    get not() {
      return run(!negated);
    },
    toHaveLatencyLessThan: (milliseconds: number) =>
      assertion("run.latencyLessThan", { milliseconds }, negated),
    toHaveCostLessThan: (amount: number) =>
      assertion("run.costLessThan", { amount, currency: "USD" }, negated),
  };
}
export const expect = { tool, sequence, approval, output, run };
export function normalizeScenario(input: unknown): ScenarioDefinition {
  validateJsonValue(input);
  const def = validateScenario(structuredClone(input));
  normalizeMocks(def.mocks);
  const ids = new Set<string>();
  for (const a of def.assertions) {
    if (ids.has(a.id)) throw new Error(`Duplicate assertion ID: ${a.id}`);
    ids.add(a.id);
  }
  return def;
}
export function agentTest(
  name: string,
  definition: ScenarioInput,
): ScenarioDefinition {
  validateJsonValue(definition);
  return normalizeScenario({
    ...definition,
    schemaVersion: "1",
    name,
    id: definition.id ?? name,
    mocks: normalizeMocks(definition.mocks),
    assertions: (definition.assertions ?? []).map((a, index) => ({
      ...a,
      id: `assertion:${index + 1}`,
    })),
    requirements: definition.requirements ?? [],
    timeoutMs: definition.timeoutMs ?? 30000,
  });
}
export function createScenarioCollector() {
  const definitions: ScenarioDefinition[] = [];
  return {
    get definitions() {
      return structuredClone(definitions);
    },
    add(definition: ScenarioDefinition) {
      const candidate = normalizeScenario(definition);
      validateScenarioCollection([...definitions, candidate]);
      definitions.push(candidate);
    },
  };
}
