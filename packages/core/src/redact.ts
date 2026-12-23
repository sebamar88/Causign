import type {
  AgentReference,
  Diagnostic,
  EvaluatorConfiguration,
  RedactionRules,
  RunPlan,
  ScenarioDefinition,
  ScenarioResult,
  Trace,
} from "@causign/protocol";
import { validateConfig } from "@causign/protocol";

/** Marker stored in place of configured agent environment values. */
export const REDACTED = "[redacted]";

const sensitiveName = /KEY|TOKEN|SECRET|PASS|PWD|CREDENTIAL|AUTH|COOKIE/i;

/** Values worth removing from persisted data. Very short, ordinary settings such
 * as "1" or "true" are left alone so that evidence stays readable. Programs
 * often trim or re-break what they read, and raw frames and nested JSON hold the
 * escaped spelling, so those copies are included. */
export function secretValues(env: AgentReference["env"]): string[] {
  const values = new Set<string>();
  for (const [name, value] of Object.entries(env ?? {})) {
    if (value === REDACTED) continue;
    const length = value.trim().length;
    if (length < 8 && !(length >= 4 && sensitiveName.test(name))) continue;
    const lines = value.replaceAll("\r\n", "\n");
    for (const copy of [value, lines, lines.replaceAll("\n", "\r\n")])
      for (const spelling of [copy, copy.trim()]) {
        values.add(spelling);
        values.add(JSON.stringify(spelling).slice(1, -1));
      }
  }
  return longestFirst(values);
}

/* Inherited variables are mostly ordinary settings, so only credential-looking
 * names count. "PWD" and "OLDPWD" are directories and are left readable. */
const credentialName = /KEY|TOKEN|SECRET|PASS|_PWD|CREDENTIAL|AUTH|COOKIE/i;
/** A connection URL that carries a password, under any name. */
const passwordUrl = /:\/\/[^/\s:@]*:([^/\s@]+)@/;

/** Everything to remove when an agent runs with the parent environment: the
 * configured values and inherited values whose names look like credentials.
 * Best effort: a credential under an unremarkable name is not recognized. */
export function environmentSecrets(
  env: AgentReference["env"],
  parent: Record<string, string | undefined> = process.env,
): string[] {
  const inherited = Object.fromEntries(
    Object.entries(parent).filter(
      (entry): entry is [string, string] =>
        (entry[1]?.trim().length ?? 0) >= 8 &&
        (credentialName.test(entry[0]) || passwordUrl.test(entry[1]!)),
    ),
  );
  // A client may report the password of a connection URL without the URL.
  const passwords = Object.values(inherited).flatMap((value) => {
    const raw = passwordUrl.exec(value)?.[1];
    if (!raw || raw.length < 8) return [];
    try {
      return [raw, decodeURIComponent(raw)];
    } catch {
      return [raw];
    }
  });
  // Separately: an agent value may override an inherited one of the same name.
  return longestFirst([
    ...secretValues(env),
    ...secretValues(inherited),
    ...passwords,
  ]);
}

/** Both sets apply: rules passed as options never replace declared ones. */
export function mergeRules(
  ...sets: (RedactionRules | undefined)[]
): RedactionRules | undefined {
  const present = sets.filter((rules) => rules !== undefined);
  if (present.length < 2) return present[0];
  const merged: Record<string, string[]> = {};
  for (const rules of present)
    for (const [kind, list] of Object.entries(rules))
      merged[kind] = [...new Set([...(merged[kind] ?? []), ...list])];
  return merged;
}

/** Rules can also arrive as options, which no schema has checked. */
export function checkRules(rules: RedactionRules | undefined): void {
  if (rules)
    validateConfig({
      schemaVersion: "1",
      agents: {},
      evaluators: {},
      redaction: rules,
    });
}

/** Secrets the user declared by variable name or literal value. */
export function ruleSecrets(
  rules: RedactionRules | undefined,
  env: AgentReference["env"],
): string[] {
  const parent = { ...process.env, ...env };
  return spellings([
    ...(rules?.values ?? []),
    ...(rules?.env ?? []).map((name) => parent[name] ?? ""),
  ]);
}

// Raw frames and nested JSON hold the escaped spelling.
const spellings = (values: string[]) =>
  longestFirst(
    values
      .filter((value) => value.length >= 4 && value !== REDACTED)
      .flatMap((value) => [value, JSON.stringify(value).slice(1, -1)]),
  );

const tokenCharacter = /[A-Za-z0-9._+/=-]/;

/** The text with the JSON escapes `\\\\`, `\\/` and `\\uXXXX` read. */
const unescaped = (text: string) =>
  text.replace(/\\(?:\\|\/|u([0-9a-fA-F]{4}))/g, (match, hex?: string) =>
    hex
      ? String.fromCharCode(parseInt(hex, 16))
      : match === "\\/"
        ? "/"
        : match,
  );

/** Adds to `secrets` what the field and prefix rules find in a value: text under
 * a declared field name, and tokens that start with a declared prefix. Once
 * learned, a value is removed wherever it is written, not only where it was
 * found. Prefixes are scanned, not compiled, so no rule can be made slow. */
export function learnSecrets(
  secrets: string[],
  value: unknown,
  rules: RedactionRules | undefined,
): void {
  if (!rules?.fields?.length && !rules?.prefixes?.length) return;
  const fieldNames = new Set(rules.fields?.map((name) => name.toLowerCase()));
  const found: string[] = [];
  const queue: [unknown, boolean][] = [[value, false]];
  while (queue.length) {
    const [item, sensitive] = queue.pop()!;
    if (typeof item === "string") {
      if (sensitive) found.push(item);
      // A log line may spell part of a token with escapes.
      for (const text of new Set([item, unescaped(item)]))
        for (const prefix of rules.prefixes ?? [])
          for (
            let start = text.indexOf(prefix), end = 0;
            start >= 0;
            start = text.indexOf(prefix, end)
          ) {
            end = start + prefix.length;
            while (end < text.length && tokenCharacter.test(text[end]!)) end++;
            found.push(text.slice(start, end));
          }
      continue;
    }
    if (!item || typeof item !== "object") continue;
    for (const [key, child] of Object.entries(item)) {
      if (!Array.isArray(item)) queue.push([key, false]);
      queue.push([child, sensitive || fieldNames.has(key.toLowerCase())]);
    }
  }
  const added = spellings(found).filter((one) => !secrets.includes(one));
  if (added.length)
    secrets.splice(0, secrets.length, ...longestFirst([...secrets, ...added]));
}

// A secret that contains another one must be removed whole.
export function longestFirst(values: Iterable<string>): string[] {
  return [...new Set(values)].sort((a, b) => b.length - a.length);
}

export function redactText(
  text: string,
  secrets: readonly string[],
  truncated = false,
): string {
  for (const secret of secrets) text = text.split(secret).join(REDACTED);
  if (truncated && secrets.length) {
    // A capture limit may have cut a secret, possibly inside a character;
    // remove the surviving beginning.
    const cut = text.replace(/�+$/, "");
    for (const secret of secrets)
      for (let size = secret.length - 1; size >= 4; size--)
        if (cut.endsWith(secret.slice(0, size)))
          return cut.slice(0, -size) + REDACTED;
  }
  return text;
}

/** For lines that may hold JSON spelled differently from ours, such as "\/" or
 * "\u0041". If decoding those reveals a secret, the decoded text is kept. */
export function redactRaw(
  text: string,
  secrets: readonly string[],
  truncated = false,
): string {
  // Decoded first: a cut token can match the literal text and leave its tail.
  const decoded = unescaped(text);
  const found = redactText(decoded, secrets, truncated);
  return found === decoded ? redactText(text, secrets, truncated) : found;
}

export function redactDeep<T>(value: T, secrets: readonly string[]): T {
  if (!secrets.length) return value;
  if (typeof value === "string") return redactText(value, secrets) as T;
  if (Array.isArray(value))
    return value.map((item) => redactDeep(item, secrets)) as T;
  if (value && typeof value === "object") {
    // Keys that become equal once redacted must not overwrite each other.
    const taken = new Set<string>();
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => {
        const clean = redactText(key, secrets);
        let unique = clean;
        for (let n = 2; taken.has(unique); n++) unique = `${clean}#${n}`;
        taken.add(unique);
        return [unique, redactDeep(item, secrets)];
      }),
    ) as T;
  }
  return value;
}

/* Only free-form data is rewritten. Types, identifiers, tool names, enums and
 * capabilities are left intact: rewriting them would invalidate artifacts and
 * break the references between plan, trace and result. */
function fields<T extends object>(
  value: T,
  names: readonly string[],
  secrets: readonly string[],
): T {
  const copy: Record<string, unknown> = { ...(value as object) };
  for (const name of names)
    if (Object.hasOwn(copy, name)) copy[name] = redactDeep(copy[name], secrets);
  return copy as T;
}

type Mocks = RunPlan["interceptions"];
type Decisions = RunPlan["approvalDecisions"];
type Assertions = RunPlan["assertions"];
const mockValues = (mocks: Mocks, secrets: readonly string[]): Mocks =>
  mocks.map((mock) => ({
    ...mock,
    response: fields(mock.response, ["value"], secrets),
  }));
const decisionInputs = (
  decisions: Decisions,
  secrets: readonly string[],
): Decisions =>
  decisions.map((decision) => fields(decision, ["input"], secrets));
const assertionData = (
  assertions: Assertions,
  secrets: readonly string[],
): Assertions =>
  assertions.map(
    (assertion) =>
      ({
        ...assertion,
        parameters:
          assertion.type === "tool.sequence"
            ? {
                ...assertion.parameters,
                steps: assertion.parameters.steps.map((step) =>
                  fields(step, ["input"], secrets),
                ),
              }
            : fields(
                assertion.parameters,
                ["value", "criteria", "input"],
                secrets,
              ),
      }) as Assertions[number],
  );

export function redactAgent(
  agent: AgentReference,
  secrets: readonly string[] = environmentSecrets(agent.env),
): AgentReference {
  const copy = fields(agent, ["args", "metadata"], secrets);
  return agent.env
    ? {
        ...copy,
        env: Object.fromEntries(
          Object.keys(agent.env).map((name) => [name, REDACTED]),
        ),
      }
    : copy;
}

/** Digests and versions Causign writes itself; they hold no data. */
const ownKeys = [
  "causign.version",
  "causign.build",
  "causign.scenario",
  "causign.configuration",
];

export function redactPlan(plan: RunPlan, secrets: readonly string[]): RunPlan {
  const copy = fields(plan, ["input", "metadata"], secrets);
  for (const key of ownKeys)
    if (plan.metadata && Object.hasOwn(plan.metadata, key))
      copy.metadata = { ...copy.metadata, [key]: plan.metadata[key]! };
  return {
    ...copy,
    agent: redactAgent(plan.agent, secrets),
    interceptions: mockValues(plan.interceptions, secrets),
    approvalDecisions: decisionInputs(plan.approvalDecisions, secrets),
    assertions: assertionData(plan.assertions, secrets),
  };
}

/** Free text in an inspection. Identifiers, tool names and requirements are not
 * rewritten, because references between them must keep matching. */
export function redactInspected<T extends object>(
  value: T,
  names: readonly string[],
  secrets: readonly string[],
): T {
  return fields(value, names, secrets);
}

export function redactDefinition(
  definition: ScenarioDefinition,
  secrets: readonly string[],
): ScenarioDefinition {
  return {
    ...fields(definition, ["input", "metadata", "skipReason"], secrets),
    mocks: mockValues(definition.mocks, secrets),
    ...(definition.approvalDecisions
      ? {
          approvalDecisions: decisionInputs(
            definition.approvalDecisions,
            secrets,
          ),
        }
      : {}),
    assertions: assertionData(definition.assertions, secrets),
  };
}

export function redactEvaluators(
  evaluators: Record<string, EvaluatorConfiguration>,
  secrets: readonly string[],
): Record<string, EvaluatorConfiguration> {
  return Object.fromEntries(
    Object.entries(evaluators).map(([id, evaluator]) => [
      id,
      fields(evaluator, ["options", "metadata"], secrets),
    ]),
  );
}

const payloadData = [
  "input",
  "output",
  "content",
  "reason",
  "metadata",
  "model",
  "provider",
  "models",
];

function redactPayload(
  payload: Record<string, any>,
  secrets: readonly string[],
): Record<string, unknown> {
  const copy = fields(payload, payloadData, secrets);
  if (copy.error)
    copy.error = fields(copy.error, ["message", "code", "details"], secrets);
  if (copy.usage) {
    copy.usage = fields(copy.usage, ["metadata"], secrets);
    // A free string in the schema; a real "USD" is too short ever to match.
    if (copy.usage.cost)
      copy.usage.cost = fields(copy.usage.cost, ["currency"], secrets);
  }
  // The mock command sent to the agent.
  if (copy.response) copy.response = fields(copy.response, ["value"], secrets);
  if (copy.interceptions)
    copy.interceptions = mockValues(copy.interceptions, secrets);
  if (copy.approvalDecisions)
    copy.approvalDecisions = decisionInputs(copy.approvalDecisions, secrets);
  return copy;
}

/** Message payload data is redacted. Diagnostics were redacted before they were
 * shortened; they are redacted again for values learned since then. */
/** Removes what only the recording needs: the responses are already in the
 * trace, and a digest of a prompt could be used to guess a secret in it. */
function withoutRecording(payload: Record<string, any>) {
  const copy = { ...payload };
  if (copy.metadata?.["causign.call"]) {
    const { "causign.call": _call, ...rest } = copy.metadata;
    copy.metadata = rest;
  }
  if (copy.error?.details?.["causign.call"]) {
    const { details: _details, ...rest } = copy.error;
    copy.error = rest;
  }
  if (copy.models?.mode === "replay")
    copy.models = { mode: "replay", calls: [] };
  return copy;
}

export function redactTrace(trace: Trace, secrets: readonly string[]): Trace {
  return {
    ...trace,
    diagnostics: (trace.diagnostics ?? []).map((item) =>
      redactDiagnostic(item, secrets),
    ),
    events: trace.events.map((event) => ({
      ...event,
      message: {
        ...event.message,
        payload: redactPayload(
          withoutRecording(event.message.payload),
          secrets,
        ),
      } as Trace["events"][number]["message"],
    })),
  };
}

function redactDiagnostic(
  diagnostic: Diagnostic,
  secrets: readonly string[],
): Diagnostic {
  const clean = (value: string) =>
    redactText(value, secrets, diagnostic.truncated);
  return {
    ...diagnostic,
    message: clean(diagnostic.message),
    ...(diagnostic.rawFrame !== undefined
      ? { rawFrame: clean(diagnostic.rawFrame) }
      : {}),
  };
}

export function redactResult(
  result: ScenarioResult,
  secrets: readonly string[],
): ScenarioResult {
  if (!secrets.length) return result;
  return {
    ...result,
    // The adapter and its models name themselves.
    ...(result.metadata
      ? {
          metadata: Object.fromEntries(
            Object.entries(result.metadata).map(([key, value]) => [
              key,
              key === "causign.adapter" || key === "causign.models"
                ? redactDeep(value, secrets)
                : value,
            ]),
          ),
        }
      : {}),
    assertions: result.assertions.map((assertion) => {
      // "[not ]tool.executed {...}": the matcher name is vocabulary, not data.
      const [, matcher = "", data] =
        /^((?:not )?[a-z]+\.[A-Za-z]+ )?([\s\S]*)$/.exec(assertion.expected)!;
      return {
        ...assertion,
        expected: matcher + redactText(data, secrets),
        observed: redactText(assertion.observed, secrets),
        reason: redactText(assertion.reason, secrets),
        evidence: assertion.evidence.map((item) =>
          item.kind === "evaluator"
            ? {
                ...item,
                ...(item.provider
                  ? { provider: redactText(item.provider, secrets) }
                  : {}),
                ...(item.model
                  ? { model: redactText(item.model, secrets) }
                  : {}),
              }
            : item,
        ),
      };
    }),
    diagnostics: result.diagnostics.map((item) =>
      redactDiagnostic(item, secrets),
    ),
  };
}

/** Applies everything learned across scenarios to artifacts saved together. */
export function redactArtifacts(
  plans: Map<string, RunPlan>,
  traces: Map<string, Trace>,
  secrets: Iterable<string>,
): void {
  const all = longestFirst(secrets);
  if (!all.length) return;
  for (const [id, plan] of plans) plans.set(id, redactPlan(plan, all));
  for (const [id, trace] of traces) traces.set(id, redactTrace(trace, all));
}
