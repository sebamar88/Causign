import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { isDeepStrictEqual } from "node:util";
import {
  ProtocolSession,
  validateMessage,
  validatePlan,
  validateDirection,
  validateCorrelation,
  negotiate,
  causignVersion,
  type ProtocolMessage,
  type CausignConfig,
  type ScenarioDefinition,
  type ScenarioResult,
  type RunPlan,
  type Trace,
  type AgentReference,
  type AssertionResult,
  type Diagnostic,
  type RedactionRules,
} from "@causign/protocol";
import { messageEvidence } from "./assertions/output.js";
import {
  prepareScenario,
  negotiateScenario,
  checkBounds,
  unknownTools,
  unprovable,
} from "./compile.js";
import {
  openProcess,
  defaultTransportLimits,
  type ProcessConnection,
  type TransportLimits,
} from "./transport/process.js";
import {
  evaluateAssertions,
  createEvaluatorRegistry,
  type EvaluatorRegistry,
  type EvaluatorModuleLoader,
} from "./assertions/evaluate.js";
import { TraceCollector } from "./trace.js";
import {
  longestFirst,
  redactText,
  redactRaw,
  redactPlan,
  redactAgent,
  redactDefinition,
  redactEvaluators,
  redactResult,
  redactTrace,
  environmentSecrets,
  ruleSecrets,
  learnSecrets,
  checkRules,
  mergeRules,
} from "./redact.js";
import { scenarioStatus } from "./results.js";
import { buildId, fingerprint, modelsOf } from "./identity.js";
import {
  recordedCalls,
  replayable,
  type Recording,
  type RecordedScenario,
} from "./recording.js";
export { suiteExitCode } from "./results.js";
export { runSuite } from "./suite.js";
export interface RunOptions {
  limits?: TransportLimits;
  signal?: AbortSignal;
  /** What else to keep out of saved evidence. A scenario takes it from
   * `config.redaction`; pass it here when replaying a plan. */
  redaction?: RedactionRules;
  /** Records each run's model responses, or answers its model calls from a
   * recording. The adapter must negotiate `control.modelReplay`. */
  models?:
    | { record: (scenarioId: string, calls: RecordedScenario) => void }
    | { replay: Recording };
  evaluatorRegistry?: EvaluatorRegistry;
  evaluatorModuleLoader?: EvaluatorModuleLoader;
  connectionFactory?: (
    agent: AgentReference,
    limits: TransportLimits,
  ) => ProcessConnection;
  onPlan?: (plan: RunPlan) => void | Promise<void>;
  onTrace?: (trace: Trace) => void | Promise<void>;
  /** The values removed from a finished scenario. A value may be learned in one
   * scenario and appear in the artifacts of an earlier one: pass the union to
   * `redactArtifacts` before saving several scenarios together. */
  onSecrets?: (secrets: readonly string[]) => void;
}
const envelope = () => ({
  protocol: "causign/1" as const,
  id: `runner_${randomUUID()}`,
  timestamp: new Date().toISOString(),
});
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));
class Deadline {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private reject!: (error: Error) => void;
  private stopped = false;
  readonly failure: Promise<never>;
  private abort = () => this.fail("interrupted");
  constructor(
    private connection: ProcessConnection,
    private signal?: AbortSignal,
  ) {
    this.failure = new Promise((_, reject) => {
      this.reject = reject;
    });
    void this.failure.catch(() => {});
    signal?.addEventListener("abort", this.abort, { once: true });
    if (signal?.aborted) this.abort();
  }
  arm(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.fail("timeout"), ms);
  }
  fail(message: string) {
    if (this.stopped) return;
    this.stopped = true;
    this.reject(new Error(message));
    void this.connection.close();
  }
  async wait<T>(promise: Promise<T>): Promise<T> {
    return Promise.race([promise, this.failure]);
  }
  dispose() {
    clearTimeout(this.timer);
    this.signal?.removeEventListener("abort", this.abort);
  }
}
interface Context {
  adapter: { name: string; version: string };
  session: ProtocolSession;
  iterator: AsyncIterator<import("./transport/jsonl.js").ReceivedFrame>;
  deadline: Deadline;
}
function frameProblem(
  frame: import("./transport/jsonl.js").ReceivedFrame,
  secrets: readonly string[],
): string {
  if (frame.diagnostic?.kind !== "invalid-json")
    return frame.diagnostic?.message ?? "Invalid frame";
  // Redact before shortening, or a cut secret would no longer be recognized.
  const line = redactRaw(frame.raw, secrets, frame.truncated).slice(0, 200);
  return `Frame is not JSON. The agent wrote this to stdout, which carries the protocol: ${JSON.stringify(line)}. Write logs to stderr before serveAgent starts`;
}
/** What the process itself can say about a failure to start talking. */
async function startupDiagnostics(
  connection: ProcessConnection,
  agent: AgentReference,
  message: string,
  secrets: string[],
  rules: RedactionRules | undefined,
): Promise<ScenarioResult["diagnostics"]> {
  // Closing first lets the exit status and the last of stderr arrive.
  await connection.close();
  const { exit, stderr } = connection;
  const status = exit?.error
    ? exit.error
    : typeof exit?.code === "number"
      ? `exited with code ${exit.code}`
      : exit?.signal
        ? `ended by ${exit.signal}`
        : "exit status unknown";
  learnSecrets(secrets, stderr?.text, rules);
  const command = [agent.command, ...agent.args].join(" ");
  return [
    {
      kind: "setup-error",
      message: `${message} (command: ${command}; ${status})${
        message === "Disconnected during handshake"
          ? ". An agent must speak causign/1 on stdio, for example through serveAgent"
          : ""
      }`,
    },
    ...(stderr?.totalBytes
      ? [
          {
            kind: "stderr",
            message: redactRaw(stderr.text, secrets, stderr.truncated).slice(
              0,
              8192,
            ),
            truncated: stderr.truncated || stderr.text.length > 8192,
          },
        ]
      : []),
  ];
}
async function handshake(
  connection: ProcessConnection,
  options: RunOptions,
  required: string[],
  secrets: string[] = [...(connection.secrets ?? [])],
): Promise<{
  context: Context;
  ready: Extract<ProtocolMessage, { type: "adapter.ready" }>;
}> {
  const session = new ProtocolSession(),
    iterator = connection.frames[Symbol.asyncIterator](),
    deadline = new Deadline(connection, options.signal);
  deadline.arm(
    options.limits?.handshakeTimeoutMs ??
      defaultTransportLimits.handshakeTimeoutMs,
  );
  const hello: ProtocolMessage = {
    ...envelope(),
    type: "hello",
    payload: { supportedVersions: ["causign/1"] },
  };
  try {
    session.accept(hello, "runner");
    await deadline.wait(connection.send(hello));
    const f = await deadline.wait(iterator.next());
    if (f.done || f.value.diagnostic || !f.value.message) {
      if (!f.done) learnSecrets(secrets, f.value.raw, options.redaction);
      throw new Error(
        f.done || !f.value.diagnostic
          ? "Disconnected during handshake"
          : frameProblem(f.value, secrets),
      );
    }
    const ready = validateMessage(f.value.message);
    validateDirection(ready, "adapter");
    validateCorrelation(ready, new Map([[hello.id, hello]]));
    if (ready.type !== "adapter.ready" || ready.id === hello.id)
      throw new Error("Invalid adapter.ready");
    const compatibility = negotiate(ready, required);
    if (compatibility.status === "READY") {
      session.accept(ready, "adapter");
      const configure: ProtocolMessage = {
        ...envelope(),
        type: "configure",
        payload: { protocol: "causign/1" },
      };
      session.accept(configure, "runner");
      await deadline.wait(connection.send(configure));
      const ack = await deadline.wait(iterator.next());
      if (ack.done || ack.value.diagnostic || !ack.value.message)
        throw new Error("Invalid configure acknowledgement");
      session.accept(ack.value.message, "adapter");
      if (ack.value.message.type !== "adapter.configured")
        throw new Error("Expected adapter.configured");
    }
    const { adapter } = ready.payload;
    return { context: { adapter, session, iterator, deadline }, ready };
  } catch (e) {
    deadline.dispose();
    throw e;
  }
}
const stamped = (result: ScenarioResult): ScenarioResult => ({
  ...result,
  metadata: {
    ...result.metadata,
    "causign.version": causignVersion,
    "causign.build": buildId(),
  },
});
export async function runScenario(
  def: ScenarioDefinition,
  config: CausignConfig,
  options: RunOptions = {},
): Promise<ScenarioResult> {
  // Filled as soon as the agent is resolved; applied at the single exit.
  const secrets: string[] = [];
  options = {
    ...options,
    redaction: mergeRules(config.redaction, options.redaction),
  };
  const result = await runScenarioWith(def, config, options, secrets);
  options.onSecrets?.(secrets);
  return stamped(redactResult(result, secrets));
}
async function runScenarioWith(
  def: ScenarioDefinition,
  config: CausignConfig,
  options: RunOptions,
  secrets: string[],
): Promise<ScenarioResult> {
  let connection: ProcessConnection | undefined;
  let context: Context | undefined;
  let agent: AgentReference | undefined;
  try {
    checkRules(options.redaction);
    const prepared = prepareScenario(def, config);
    secrets.push(
      ...longestFirst([
        ...environmentSecrets(prepared.agent.env),
        ...ruleSecrets(options.redaction, prepared.agent.env),
      ]),
    );
    learnSecrets(secrets, prepared, options.redaction);
    if (prepared.definition.skipReason)
      return {
        schemaVersion: "1",
        scenarioId: def.id,
        status: "SKIP",
        assertions: [],
        diagnostics: [
          { kind: "skip", message: prepared.definition.skipReason },
        ],
      };
    agent = prepared.agent;
    // Checked before anything starts.
    if (options.models && "replay" in options.models)
      replayable(options.models.replay, def.id);
    const requirements = options.models
      ? [
          ...new Set([
            ...prepared.requirements,
            "observe.modelCalls",
            "control.modelReplay",
          ]),
        ]
      : prepared.requirements;
    connection = (options.connectionFactory ?? openProcess)(
      prepared.agent,
      options.limits ?? {},
    );
    const handshakeResult = await handshake(
      connection,
      options,
      requirements,
      secrets,
    );
    context = handshakeResult.context;
    const negotiated = negotiateScenario(
      { ...prepared, requirements },
      handshakeResult.ready,
    );
    if (negotiated.status !== "READY")
      return {
        schemaVersion: "1",
        scenarioId: def.id,
        status: negotiated.status,
        assertions: [],
        diagnostics: [
          {
            kind: "negotiation",
            message:
              negotiated.status === "INCOMPATIBLE" &&
              negotiated.missingCapabilities.includes("intercept.all")
                ? `${negotiated.reason}. This adapter cannot block unmocked tools. Upgrade it, or set unmockedTools: "allow" to let them run for real`
                : negotiated.reason,
          },
        ],
        ...(negotiated.status === "INCOMPATIBLE"
          ? { missingCapabilities: negotiated.missingCapabilities }
          : {}),
      };
    const plan = validatePlan({
      ...negotiated.plan,
      limits: { ...negotiated.plan.limits, ...options.limits },
      metadata: {
        ...negotiated.plan.metadata,
        "causign.build": buildId(),
        "causign.adapter": { ...context.adapter },
        // Of the redacted forms: no secret takes part in a saved hash.
        "causign.scenario": fingerprint(
          redactDefinition(prepared.definition, secrets),
        ),
        "causign.configuration": fingerprint({
          agent: redactAgent(prepared.agent, secrets),
          evaluators: redactEvaluators(prepared.evaluators, secrets),
        }),
      },
    });
    const registry =
      options.evaluatorRegistry ??
      (await createEvaluatorRegistry(
        prepared.evaluators,
        options.evaluatorModuleLoader,
      ));
    await options.onPlan?.(structuredClone(redactPlan(plan, secrets)));
    return await executeConfigured(
      plan,
      connection,
      { ...options, evaluatorRegistry: registry },
      context,
      secrets,
    );
  } catch (e) {
    const interrupted = reason(e) === "interrupted";
    return {
      schemaVersion: "1",
      scenarioId: def.id,
      status: "ERROR",
      assertions: [],
      diagnostics:
        connection && agent && !context && !interrupted
          ? await startupDiagnostics(
              connection,
              agent,
              reason(e),
              secrets,
              options.redaction,
            )
          : [
              {
                kind: interrupted ? "interrupted" : "setup-error",
                message: reason(e),
              },
            ],
    };
  } finally {
    context?.deadline.dispose();
    await connection?.close();
  }
}
export async function executePlan(
  input: RunPlan,
  connection: ProcessConnection,
  options: RunOptions = {},
): Promise<ScenarioResult> {
  try {
    checkRules(options.redaction);
  } catch (e) {
    await connection.close();
    return stamped({
      schemaVersion: "1",
      scenarioId: "invalid-scenario",
      status: "ERROR",
      assertions: [],
      diagnostics: [
        {
          kind: "setup-error",
          message: `Invalid redaction rules: ${reason(e)}`,
        },
      ],
    });
  }
  // Plans produced by Causign hold no values. A hand-built plan might.
  // The connection knows the values it passed to the agent.
  let secrets = longestFirst([
    ...(connection.secrets ?? []),
    ...environmentSecrets(undefined),
    ...ruleSecrets(options.redaction, undefined),
  ]);
  try {
    secrets = longestFirst([
      ...secrets,
      ...environmentSecrets(input.agent.env),
    ]);
  } catch {
    // An invalid plan is reported by validation below.
  }
  learnSecrets(secrets, input, options.redaction);
  return stamped(
    redactResult(
      await executePlanWith(input, connection, options, secrets),
      secrets,
    ),
  );
}
async function executePlanWith(
  input: RunPlan,
  connection: ProcessConnection,
  options: RunOptions,
  secrets: string[],
): Promise<ScenarioResult> {
  let plan: RunPlan | undefined;
  let context: Context | undefined;
  try {
    plan = structuredClone(validatePlan(input));
    // Replaying a plan runs the agent against its live model.
    if (options.models || plan.requirements.includes("control.modelReplay"))
      throw new Error(
        "executePlan does not record or replay model responses; run the scenario instead",
      );
    if (!plan.assertions.length)
      throw new Error(
        "This plan declares no assertions, so it cannot verify anything",
      );
    plan.assertions.forEach(checkBounds);
    if (plan.unmockedTools === undefined && plan.interceptions.length)
      throw new Error(
        'This plan has mocks but no unmockedTools policy, so replaying it could run real tools. Set unmockedTools to "reject" or "allow"',
      );
    const h = await handshake(connection, options, plan.requirements);
    context = h.context;
    const n = negotiate(h.ready, plan.requirements);
    if (n.status !== "READY")
      return {
        schemaVersion: "1",
        scenarioId: plan.scenarioId,
        planId: plan.id,
        status: n.status,
        assertions: [],
        diagnostics: [{ kind: "negotiation", message: n.reason }],
        ...(n.status === "INCOMPATIBLE"
          ? { missingCapabilities: n.missingCapabilities }
          : {}),
      };
    if (
      !isDeepStrictEqual(
        [...n.capabilities].sort(),
        [...plan.capabilities].sort(),
      )
    )
      throw new Error("Connection capabilities differ from immutable plan");
    const unknown = unknownTools(plan.assertions, h.ready);
    if (unknown.length) throw new Error(unprovable(unknown));
    await options.onPlan?.(structuredClone(redactPlan(plan, secrets)));
    return await executeConfigured(plan, connection, options, context, secrets);
  } catch (e) {
    return {
      schemaVersion: "1",
      scenarioId:
        plan?.scenarioId ??
        (typeof input?.scenarioId === "string"
          ? input.scenarioId
          : "invalid-scenario"),
      ...(plan ? { planId: plan.id } : {}),
      status: "ERROR",
      assertions: [],
      diagnostics: [{ kind: "setup-error", message: reason(e) }],
    };
  } finally {
    context?.deadline.dispose();
    await connection.close();
  }
}
async function executeConfigured(
  plan: RunPlan,
  connection: ProcessConnection,
  options: RunOptions,
  context: Context,
  secrets: string[],
): Promise<ScenarioResult> {
  const runId = `run_${randomUUID()}`,
    limits = { ...defaultTransportLimits, ...plan.limits, ...options.limits },
    collector = new TraceCollector(
      plan,
      runId,
      limits.maxTraceBytes,
      limits.maxMessages,
      secrets,
      options.redaction,
    ),
    trace = collector.trace;
  const { session, iterator, deadline } = context;
  let start: number | undefined,
    end: number | undefined,
    error = false,
    registered = false;
  const send = async (message: ProtocolMessage) => {
    session.accept(message, "runner");
    if (message.type === "run.start") registered = true;
    collector.append(message, "runner");
    await deadline.wait(connection.send(message));
  };
  try {
    deadline.arm(limits.scenarioTimeoutMs);
    start = performance.now();
    const models = !options.models
      ? undefined
      : "record" in options.models
        ? { mode: "record" as const }
        : {
            mode: "replay" as const,
            calls: replayable(options.models.replay, plan.scenarioId),
          };
    await send({
      ...envelope(),
      type: "run.start",
      runId,
      payload: {
        input: plan.input,
        interceptions: plan.interceptions,
        ...(plan.unmockedTools === "reject" ? { interceptAll: true } : {}),
        approvalDecisions: plan.approvalDecisions,
        limits: plan.limits,
        ...(models ? { models } : {}),
        ...(plan.expectedProviderFailures
          ? { expectedProviderFailures: plan.expectedProviderFailures }
          : {}),
      },
    });
    while (true) {
      const next = await deadline.wait(iterator.next());
      if (next.done) {
        if (!trace.terminal)
          throw new Error("Adapter disconnected without terminal");
        break;
      }
      const frame = next.value;
      if (frame.diagnostic || !frame.message) {
        collector.diagnostic({
          kind:
            frame.diagnostic?.kind === "transport-limit"
              ? "trace-limit-exceeded"
              : (frame.diagnostic?.kind ?? "invalid-frame"),
          message: frame.diagnostic?.message ?? "Invalid frame",
          receiveSequence: frame.receiveSequence,
          rawFrame: frame.raw,
          truncated: frame.truncated,
        });
        throw new Error(
          frame.diagnostic?.kind === "transport-limit"
            ? "trace-limit-exceeded"
            : "Invalid adapter frame",
        );
      }
      const message = frame.message;
      try {
        session.accept(message, "adapter");
      } catch (e) {
        // How the SDK reports an agent that went on asking after completing.
        const late =
          trace.terminal?.type !== "run.completed" ||
          !("runId" in message) ||
          message.runId !== runId
            ? undefined
            : message.type === "tool.requested"
              ? `Tool "${message.payload.name}" was requested after the run completed`
              : message.type === "approval.requested"
                ? "An approval was requested after the run completed"
                : undefined;
        collector.diagnostic({
          kind: late ? "late-request" : "protocol-violation",
          message: late ?? reason(e),
          receiveSequence: frame.receiveSequence,
          rawFrame: frame.raw,
          messageId: message.id,
        });
        throw late ? new Error(late) : e;
      }
      collector.append(message, "adapter");
      if (
        message.type === "run.completed" ||
        message.type === "run.failed" ||
        message.type === "run.cancelled" ||
        message.type === "run.errored"
      ) {
        end = performance.now();
        trace.terminal = {
          type: message.type,
          source: "adapter",
          messageId: message.id,
        };
        trace.completeness =
          message.type === "run.completed" || message.type === "run.failed"
            ? "complete"
            : "incomplete";
        if (message.type === "run.errored")
          collector.diagnostic({
            // Adapters may send anything; only a plain slug names a diagnostic.
            kind: /^[a-z][a-z0-9-]{0,63}$/.test(
              message.payload.error.code ?? "",
            )
              ? message.payload.error.code!
              : "adapter-error",
            message: message.payload.error.message,
            messageId: message.id,
          });
        if (message.type === "run.failed")
          collector.diagnostic({
            kind: "agent-failure",
            message: message.payload.error.message,
            messageId: message.id,
          });
        if (message.type === "run.cancelled" || message.type === "run.errored")
          error = true;
        // Read on until the agent has ended, so that anything it still reports
        // remains a violation. The deadline only guards a pipe that stays open.
        if (connection.shutdown) {
          connection.shutdown();
          deadline.arm(limits.terminationGraceMs + 2000);
        } else deadline.arm(limits.terminationGraceMs);
        continue;
      }
      if (message.type === "tool.requested" && message.payload.intercepted) {
        const mock = plan.interceptions.find(
          (m) => m.name === message.payload.name,
        );
        if (!mock && plan.unmockedTools !== "reject")
          throw new Error("No static interception response");
        const reply = {
          ...envelope(),
          runId,
          operationId: message.operationId,
          correlationId: message.id,
        };
        const command: ProtocolMessage = mock
          ? {
              ...reply,
              type: "tool.mock",
              payload: { response: mock.response },
            }
          : {
              ...reply,
              type: "tool.reject",
              payload: {
                source: "causign",
                reason:
                  "Blocked by Causign: this tool has no mock and unmockedTools is reject",
              },
            };
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          timer = setTimeout(
            () => deadline.fail("interception-timeout"),
            limits.interceptionTimeoutMs,
          );
          await send(command);
        } finally {
          clearTimeout(timer);
        }
      }
      if (message.type === "approval.requested") {
        const rule =
          plan.approvalDecisions.find(
            (r) =>
              Object.hasOwn(r, "input") &&
              isDeepStrictEqual(r.input, message.payload.input),
          ) ?? plan.approvalDecisions.find((r) => !Object.hasOwn(r, "input"));
        if (!rule)
          throw new Error("Unresolved approval: no configured decision");
        await send({
          ...envelope(),
          type: "approval.resolve",
          runId,
          operationId: message.operationId,
          correlationId: message.id,
          payload: { decision: rule.decision },
        });
      }
    }
  } catch (e) {
    if (trace.terminal && reason(e) === "timeout") {
      collector.diagnostic({
        kind: "output-not-closed",
        message:
          "The agent's output was still open after the run; later writes were not read",
      });
    } else {
      error = true;
      trace.completeness = "incomplete";
      collector.diagnostic({
        kind:
          reason(e) === "interrupted"
            ? "interrupted"
            : reason(e).includes("trace-limit")
              ? "trace-limit-exceeded"
              : "execution-error",
        message: reason(e),
      });
    }
    if (!trace.terminal && registered) {
      session.finalizeInterrupted(runId);
      const terminal: ProtocolMessage = {
        ...envelope(),
        type: "run.errored",
        runId,
        payload: {
          error: { message: redactText(reason(e), secrets).slice(0, 512) },
        },
      };
      collector.append(terminal, "runner", true);
      trace.terminal = {
        type: "run.errored",
        source: "runner",
        messageId: terminal.id,
      };
    }
  } finally {
    deadline.dispose();
    await connection.close();
  }
  const exit = connection.exit;
  if (exit?.terminated)
    collector.diagnostic({
      kind: "lingering-process",
      message: "The agent did not exit after the run and was terminated",
    });
  else if (!error && trace.terminal && (exit?.code || exit?.signal))
    collector.diagnostic({
      kind: "agent-exit",
      message: exit.signal
        ? `The agent was ended by ${exit.signal} after the run`
        : `The agent exited with code ${exit.code} after the run`,
    });
  learnSecrets(secrets, connection.stderr.text, options.redaction);
  if (connection.stderr.totalBytes)
    collector.diagnostic({
      kind: "stderr",
      message: redactRaw(
        connection.stderr.text,
        secrets,
        connection.stderr.truncated,
      ),
      truncated: connection.stderr.truncated,
    });
  // An adapter that took the recording and called the provider anyway.
  if (
    options.models &&
    "replay" in options.models &&
    trace.events.some(
      ({ message }) =>
        message.type === "model.started" &&
        message.payload.metadata?.["causign.replayed"] !== true,
    )
  ) {
    error = true;
    collector.diagnostic({
      kind: "replay-not-honored",
      message: "The adapter made a model call that was not replayed",
    });
  }
  // A run that went on after a failed model call is judged by its assertions,
  // but the failure must not vanish from the result.
  if (
    trace.terminal?.source === "adapter" &&
    trace.terminal.type !== "run.errored"
  ) {
    const codes = trace.events.flatMap(({ message }) =>
      message.type === "model.failed"
        ? [message.payload.error.code ?? "provider-error"]
        : [],
    );
    if (codes.length)
      collector.diagnostic({
        kind: "model-call-failed",
        message: `${codes.length} model call(s) failed (${[...new Set(codes)].join(", ")}) ${trace.terminal.type === "run.completed" ? " and the run went on" : ""}`,
      });
  }
  // Only the declared failures are the behavior under test, and without one of
  // them nothing about degradation was shown.
  if (plan.expectedProviderFailures && trace.completeness === "complete") {
    const declared: readonly string[] = plan.expectedProviderFailures;
    const failures = trace.events.flatMap(({ message }) =>
      message.type === "model.failed"
        ? [message.payload.error.code ?? "provider-error"]
        : [],
    );
    const undeclared = failures.find((code) => !declared.includes(code));
    if (undeclared || !failures.length) {
      error = true;
      collector.diagnostic({
        kind: undeclared ?? "expected-failure-not-observed",
        message: undeclared
          ? `A model call failed with ${undeclared}, which the scenario does not expect`
          : `The scenario expects a provider failure (${declared.join(", ")}) and none occurred`,
      });
    }
  }
  const replayed = !!options.models && "replay" in options.models;
  if (options.models && "record" in options.models)
    options.models.record(plan.scenarioId, recordedCalls(trace, secrets));
  const durationMs =
    start === undefined ? undefined : (end ?? performance.now()) - start;
  // The duration of a replay says nothing about the latency of the agent.
  const metrics = {
    ...(durationMs !== undefined && !replayed
      ? { executionLatencyMs: durationMs }
      : {}),
    latencyComplete: !replayed && !error && trace.completeness === "complete",
  };
  const assertions = await evaluateAssertions(
    plan,
    trace,
    metrics,
    options.evaluatorRegistry ?? {},
  );
  assertions.push(...unmockedViolation(trace));
  const models = modelsOf(trace);
  // An evaluator may quote something the run itself never recorded.
  learnSecrets(secrets, assertions, options.redaction);
  const result: ScenarioResult = {
    schemaVersion: "1",
    scenarioId: plan.scenarioId,
    planId: plan.id,
    runId,
    traceId: trace.id,
    metadata: {
      // What the plan describes, and what actually answered this time.
      ...Object.fromEntries(
        ["causign.scenario", "causign.configuration"].flatMap((key) =>
          plan.metadata && Object.hasOwn(plan.metadata, key)
            ? [[key, plan.metadata[key]!]]
            : [],
        ),
      ),
      "causign.adapter": { ...context.adapter },
      ...(models.length ? { "causign.models": models } : {}),
      ...(options.models
        ? { "causign.modelResponses": replayed ? "replayed" : "recorded" }
        : {}),
    },
    status: violated(plan, assertions)
      ? "FAIL"
      : scenarioStatus(
          trace.terminal?.type,
          trace.terminal?.type === "run.failed"
            ? withoutMissingOutput(plan, assertions)
            : assertions,
          error,
        ),
    assertions,
    diagnostics: [
      ...structuredClone(trace.diagnostics),
      ...unusedMocks(plan, trace),
    ],
    executionDurationMs: durationMs,
  };
  try {
    await options.onTrace?.(structuredClone(redactTrace(trace, secrets)));
  } catch (e) {
    result.status = "ERROR";
    result.diagnostics.push({
      kind: "artifact-error",
      message: redactText(reason(e), secrets).slice(0, 512),
    });
  }
  return result;
}
/** A tool or approval claim that already failed on recorded evidence stays
 * failed, whatever else went wrong: outage, crash, timeout. Otherwise provoking
 * an error would hide a violation from anyone who retries or tolerates ERROR. */
function violated(plan: RunPlan, assertions: AssertionResult[]): boolean {
  const behavioral = new Set([
    "contract:unmocked-tool",
    ...plan.assertions
      .filter((a) => /^(tool|approval)\./.test(a.type))
      .map((a) => a.id),
  ]);
  return assertions.some((a) => a.status === "FAIL" && behavioral.has(a.id));
}
/** A run the agent failed has no final output to judge. That is part of the
 * failure, not missing evidence, so it must not turn FAIL into ERROR. */
function withoutMissingOutput(
  plan: RunPlan,
  assertions: AssertionResult[],
): AssertionResult[] {
  const output = new Set(
    plan.assertions
      .filter((a) => a.type.startsWith("output."))
      .map((a) => a.id),
  );
  return assertions.filter(
    (a) => !(a.status === "NOT_EVALUATED" && output.has(a.id)),
  );
}
/** Attempting a tool the scenario neither mocked nor allowed breaks the
 * contract, even if the agent handles the rejection and finishes normally. */
function unmockedViolation(trace: Trace): AssertionResult[] {
  const events = trace.events.map((event) => event.message);
  const blocked = events.filter((message) => message.type === "tool.reject");
  if (!blocked.length) return [];
  const names = new Set<string>();
  for (const command of blocked)
    for (const message of events)
      if (
        message.type === "tool.requested" &&
        message.id === command.correlationId
      )
        names.add(message.payload.name);
  return [
    {
      id: "contract:unmocked-tool",
      status: "FAIL",
      expected: "no call to a tool without a mock",
      observed: `blocked ${blocked.length} unmocked call(s): ${[...names].join(", ")}`,
      reason:
        'The tool did not run. Fix the mock name, add a mock, or set unmockedTools: "allow".',
      evidence: blocked.map(messageEvidence),
    },
  ];
}
function unusedMocks(plan: RunPlan, trace: Trace): Diagnostic[] {
  if (trace.completeness !== "complete") return [];
  const used = new Set(
    trace.events.flatMap(({ message }) =>
      message.type === "tool.requested" && message.payload.intercepted
        ? [message.payload.name]
        : [],
    ),
  );
  return plan.interceptions
    .filter((mock) => !used.has(mock.name))
    .map((mock) => ({
      kind: "unused-mock",
      message: `Mock "${mock.name}" never matched a tool call`,
    }));
}
