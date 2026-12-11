import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import {
  ProtocolSession,
  validateMessage,
  validateJsonValue,
  type ProtocolMessage,
  type RunStart,
  type JsonValue,
  type Usage,
} from "@causign/protocol";
import type { AgentContext, ToolApproval } from "./instrument.js";
import { isInfrastructureError } from "./failures.js";
export interface BridgeOptions {
  input?: Readable;
  output?: Writable;
  diagnostics?: Writable;
  name?: string;
  version?: string;
  maxBufferedOutputBytes?: number;
  /** Every tool the agent can request. With it, the runner rejects assertions
   * that forbid a name the agent does not have, such as a typo. */
  tools?: readonly string[];
  /** Set by adapter option helpers that report requests they never execute. */
  recordsDeclinedRequests?: boolean;
  observations?: readonly (
    "observe.messages" | "observe.modelCalls" | "observe.usage"
  )[];
  approval?: (
    input: JsonValue,
    signal: AbortSignal,
  ) => Promise<"grant" | "reject">;
  controlApprovals?: boolean;
  observeApprovals?: boolean;
  /** Set by adapters that honor `context.expectedProviderFailures`. */
  controlProviderFailures?: boolean;
  /** Set by adapters that record and replay model responses. */
  controlModelReplay?: boolean;
}
// Why a value should not be serialized, found without doing the full work.
// Only own enumerable accessors are detected; as with JSON.stringify, toJSON and
// getters that it reads from a prototype still run.
const maxDepth = 100;
const maxNodes = 100_000;
const maxCharacters = 1_048_576;
function obstacle(value: unknown): string | undefined {
  const seen = new Set<object>();
  const queue: [unknown, number][] = [[value, 0]];
  let nodes = 0,
    characters = 0;
  while (queue.length) {
    const [item, depth] = queue.pop()!;
    // Serializing and validating are recursive; deep nesting overflows them.
    if (depth > maxDepth) return "value is nested too deeply to record";
    if (typeof item === "string") characters += item.length;
    if (++nodes > maxNodes || characters > maxCharacters)
      return "value is too large to record";
    if (item === null || typeof item !== "object" || seen.has(item)) continue;
    seen.add(item);
    if (ArrayBuffer.isView(item)) {
      if (item.byteLength > 65536)
        return `binary value of ${item.byteLength} bytes is too large to record`;
      continue;
    }
    if (Array.isArray(item) && item.length > maxNodes)
      return "value is too large to record";
    for (const descriptor of Object.values(
      Object.getOwnPropertyDescriptors(item),
    )) {
      if (!descriptor.enumerable) continue;
      if (!("value" in descriptor)) return "value contains accessors";
      queue.push([descriptor.value, depth + 1]);
    }
  }
  return undefined;
}
export type AgentHandler = (
  input: JsonValue,
  context: AgentContext,
) => Promise<JsonValue>;
/** An adapter that knows its tools attaches their names to its handler. */
export const declaredTools = Symbol.for("causign.tools");
class Interrupted extends Error {}
class TransportFailure extends Error {}
const capabilities = [
  "observe.output",
  "observe.toolRequests",
  "observe.toolExecution",
  "observe.toolResults",
  "observe.toolRejections",
  "intercept.tools",
  "intercept.all",
  "observe.approvals",
  "observe.approvalBinding",
  "control.cancel",
];
export async function serveAgent(
  handler: AgentHandler,
  options: BridgeOptions = {},
): Promise<void> {
  const input = options.input ?? process.stdin,
    output = options.output ?? process.stdout,
    diagnostics = options.diagnostics ?? process.stderr;
  if (
    options.observations?.some(
      (value) =>
        !["observe.messages", "observe.modelCalls", "observe.usage"].includes(
          value,
        ),
    )
  )
    throw new Error("Unsupported bridge observation capability");
  // @causign/adapter-vercel 0.1.1 loses rejected tool requests, so a forbidding
  // assertion would pass falsely. Its options carry no marker.
  if (options.name === "causign-vercel" && !options.recordsDeclinedRequests)
    throw new Error(
      "This version of @causign/adapter-vercel does not record rejected tool requests. Upgrade @causign/adapter-vercel together with @causign/sdk",
    );
  // On the process's own stdio, stdout carries the protocol. Keep a private
  // writer and send everything else that writes there, console.log included, to
  // stderr. The redirect stays after serveAgent returns: the runner reads until
  // the process ends. Writes to file descriptor 1 and by child processes are not
  // covered.
  const send = output.write.bind(output);
  const maxOutput = options.maxBufferedOutputBytes ?? 1048576;
  if (!Number.isSafeInteger(maxOutput) || maxOutput < 1)
    throw new Error("maxBufferedOutputBytes must be a positive integer");
  const session = new ProtocolSession(),
    runs = new Map<
      string,
      {
        active: boolean;
        completed: boolean;
        abort: AbortController;
        pending: Map<
          string,
          {
            resolve: (m: ProtocolMessage) => void;
            reject: (e: Error) => void;
            timer: ReturnType<typeof setTimeout>;
          }
        >;
        timer: ReturnType<typeof setTimeout>;
      }
    >();
  if (options.observeApprovals === false && options.controlApprovals === true)
    throw new Error("Approval control requires approval observation");
  const tools =
    options.tools ??
    (handler as { [declaredTools]?: readonly string[] })[declaredTools];
  const advertised = [
    ...(tools ? ["declare.tools", ...tools.map((name) => `tool:${name}`)] : []),
    ...capabilities.filter(
      (cap) =>
        options.observeApprovals !== false ||
        (cap !== "observe.approvals" && cap !== "observe.approvalBinding"),
    ),
    ...(options.controlApprovals === false || options.observeApprovals === false
      ? []
      : ["control.approvals"]),
    ...(options.observations ?? []),
    ...(options.controlModelReplay &&
    options.observations?.includes("observe.modelCalls")
      ? ["control.modelReplay"]
      : []),
    ...(options.controlProviderFailures &&
    options.observations?.includes("observe.modelCalls")
      ? ["control.providerFailures"]
      : []),
  ];
  // Evidence for one value. A quarter of the output buffer leaves room for
  // concurrent calls; whatever is already queued reduces the allowance.
  const record = (value: unknown): JsonValue => {
    const unrecorded = (why: string) => ({ "causign.unrecorded": why });
    try {
      const reason = obstacle(value);
      if (reason) return unrecorded(reason);
      const text = JSON.stringify(value);
      if (text === undefined)
        return value === undefined
          ? null
          : unrecorded(`${typeof value} is not JSON`);
      const allowance = Math.min(
        262144,
        Math.floor(maxOutput / 4),
        maxOutput - output.writableLength - 4096,
      );
      const bytes = Buffer.byteLength(text);
      return bytes > allowance
        ? unrecorded(`value of ${bytes} bytes exceeds the recording limit`)
        : (JSON.parse(text) as JsonValue);
    } catch (error) {
      const text = error instanceof Error ? String(error.message) : "";
      // Never cut text: part of a secret would escape redaction.
      return unrecorded(
        text && text.length <= 200
          ? `not serializable: ${text}`
          : "not serializable",
      );
    }
  };
  // Describes a thrown value without ever replacing it with another failure.
  const error = (value: unknown) => {
    try {
      const described = value instanceof Error || typeof value === "string";
      const text =
        value instanceof Error
          ? String(value.message || value.name)
          : typeof value === "string"
            ? value
            : "";
      return {
        message:
          text.length > 4096
            ? `Tool error message of ${text.length} characters exceeds the recording limit`
            : text || "Tool error",
        ...(described ? {} : { details: record(value) }),
      };
    } catch {
      // Even inspecting a thrown value can throw.
      return { message: "Tool error" };
    }
  };
  let serial = 0;
  const diagnostic = (message: string) => {
    diagnostics.write(message + "\n");
  };
  const emit = (
    type: string,
    payload: unknown,
    extra: Record<string, string> = {},
  ) => {
    const m = validateMessage({
      protocol: "causign/1",
      id: `sdk:${++serial}`,
      timestamp: new Date().toISOString(),
      type,
      payload,
      ...extra,
    });
    const line = JSON.stringify(m) + "\n";
    if (
      output.destroyed ||
      output.writableLength + Buffer.byteLength(line) > maxOutput
    )
      throw new TransportFailure(
        "Protocol output disconnected or buffer limit exceeded",
      );
    session.accept(m, "adapter");
    if (!send(line)) input.pause();
    return m;
  };
  const stop = (runId: string) => {
    const run = runs.get(runId);
    if (!run || !run.active) return;
    run.active = false;
    clearTimeout(run.timer);
    for (const p of run.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Interrupted("Run closed"));
    }
    run.pending.clear();
    run.abort.abort();
  };
  const terminal = (
    runId: string,
    type: string,
    payload: unknown,
    extra = {},
  ) => {
    if (!runs.get(runId)?.active) return;
    try {
      emit(type, payload, { runId, ...extra });
      runs.get(runId)!.completed = type === "run.completed";
    } catch (error) {
      // A bounded output refusal is transport loss, not a frame we can claim to emit.
      if (error instanceof TransportFailure) {
        diagnostic(`Transport failure: ${error.message}`);
        disconnect();
      } else
        try {
          if (type !== "run.errored")
            emit(
              "run.errored",
              { error: { message: String(error) } },
              { runId },
            );
        } catch (fallbackError) {
          diagnostic(
            `Transport failure: unable to emit terminal: ${String(fallbackError)}`,
          );
          disconnect();
        }
    } finally {
      stop(runId);
    }
  };
  const start = (message: RunStart) => {
    const run = {
      active: true,
      completed: false,
      abort: new AbortController(),
      pending: new Map<
        string,
        {
          resolve: (m: ProtocolMessage) => void;
          reject: (e: Error) => void;
          timer: ReturnType<typeof setTimeout>;
        }
      >(),
      timer: setTimeout(
        () =>
          terminal(message.runId, "run.errored", {
            error: { message: "Scenario timeout" },
          }),
        message.payload.limits.scenarioTimeoutMs,
      ),
    };
    runs.set(message.runId, run);
    const active = () => {
      if (!run.active) throw new Interrupted("Run closed");
    };
    let operations = 0;
    // Set when a request was refused before it could be recorded. If the agent
    // catches that and completes, the evidence is incomplete.
    let lostRequest = false;
    const recordable = (check: () => void) => {
      try {
        check();
      } catch (cause) {
        lostRequest = true;
        throw cause;
      }
    };
    let usage: Usage | undefined;
    // What tools threw. A tool's failure is behavior, however it is labelled.
    const thrownByTools = new WeakSet<object>();
    const event = (type: string, payload: unknown, operationId?: string) => {
      active();
      return emit(type, payload, {
        runId: message.runId,
        ...(operationId ? { operationId } : {}),
      });
    };
    // Evidence that something was asked for must not be lost. Agents and agent
    // frameworks catch errors, so a failure to record it ends the run.
    const announce = (
      type: "tool.requested" | "approval.requested",
      payload: () => unknown,
      operationId: string,
    ) => {
      try {
        event(type, payload(), operationId);
      } catch (cause) {
        if (cause instanceof Interrupted) throw cause;
        const reason = "A tool or approval request could not be recorded";
        terminal(message.runId, "run.errored", {
          error: { message: reason, code: "unobservable" },
        });
        throw new Interrupted(reason);
      }
    };
    const wait = (operationId: string) =>
      new Promise<ProtocolMessage>((resolve, reject) => {
        active();
        const timer = setTimeout(() => {
          run.pending.delete(operationId);
          reject(new Interrupted("Decision timeout"));
          terminal(message.runId, "run.errored", {
            error: { message: "Decision timeout" },
          });
        }, message.payload.limits.interceptionTimeoutMs ?? message.payload.limits.scenarioTimeoutMs);
        run.pending.set(operationId, { resolve, reject, timer });
      });
    // A missing bridge option is a setup mistake, not something the agent did.
    const needs = (capability: string) => {
      active();
      if (advertised.includes(capability)) return;
      const reason = `${capability} is not enabled; pass the adapter's bridge options, such as vercelBridgeOptions, to serveAgent`;
      terminal(message.runId, "run.errored", {
        error: { message: reason, code: "unobservable" },
      });
      throw new Interrupted(reason);
    };
    // Asking after run.completed: the run could pass although the agent went on.
    // The runner rejects any frame that follows a terminal, so one is enough. It
    // bypasses the session, which refuses it too, and carries no arguments.
    let reportedLate = false;
    const reportLate = (
      type: "tool.requested" | "approval.requested",
      name?: unknown,
    ) => {
      if (!run.completed || reportedLate) return;
      reportedLate = true;
      // Reporting must never replace the error the late call throws.
      try {
        diagnostic(
          "A tool or approval was requested after the run completed; await that work before returning",
        );
        if (output.destroyed || output.writableEnded) return;
        const tool =
          typeof name === "string" && name ? name.slice(0, 512) : "(unnamed)";
        const input = {
          "causign.unrecorded": "requested after the run completed",
        };
        const line =
          JSON.stringify(
            validateMessage({
              protocol: "causign/1",
              id: `sdk:${++serial}`,
              timestamp: new Date().toISOString(),
              type,
              runId: message.runId,
              operationId: `operation:${++operations}`,
              payload:
                type === "tool.requested"
                  ? { name: tool, input, intercepted: false }
                  : {
                      input,
                      ...(name === undefined
                        ? {}
                        : { metadata: { "causign.tool": tool } }),
                    },
            }),
          ) + "\n";
        // The buffer limit does not apply: it is one short frame per run, and
        // dropping it would let the run pass.
        // serveAgent may have returned and removed its own listener.
        output.once("error", () => {});
        send(line);
      } catch {
        // The stderr line above remains.
      }
    };
    const requesting = (
      type: "tool.requested" | "approval.requested",
      name?: unknown,
    ) => {
      reportLate(type, name);
      active();
    };
    // The approvals this run issued, to the operationId that recorded each.
    const approvals = new WeakMap<ToolApproval, string>();
    const approve = async (input: JsonValue, payload: () => unknown) => {
      const op = `operation:${++operations}`;
      announce("approval.requested", payload, op);
      let decision: "grant" | "reject";
      if (
        options.controlApprovals !== false &&
        message.payload.approvalDecisions.length
      ) {
        const command = await wait(op);
        if (command.type !== "approval.resolve")
          throw new Error("Invalid approval decision");
        decision = command.payload.decision;
      } else if (options.approval) {
        decision = await options.approval(input, run.abort.signal);
      } else {
        terminal(message.runId, "run.errored", {
          error: {
            message:
              "Approval requires configured decision or approval handler",
          },
        });
        throw new Interrupted("Unresolved approval");
      }
      active();
      event("approval.completed", { decision }, op);
      return { op, decision };
    };
    const context: AgentContext = {
      signal: run.abort.signal,
      ...(message.payload.models ? { models: message.payload.models } : {}),
      ...(message.payload.expectedProviderFailures
        ? {
            expectedProviderFailures: message.payload.expectedProviderFailures,
          }
        : {}),
      diagnostic,
      rejectTool(name, input, rejection) {
        requesting("tool.requested", name);
        recordable(() => {
          validateJsonValue(rejection);
          if (message.payload.interceptions.some((m) => m.name === name))
            throw new Error(
              "Local rejectTool cannot reject a selected tool; an explicit runner tool.reject decision is required",
            );
        });
        const op = `operation:${++operations}`;
        announce(
          "tool.requested",
          () => ({ name, input: record(input), intercepted: false }),
          op,
        );
        event("tool.rejected", { name, ...rejection }, op);
        throw new Error(rejection.reason);
      },
      declineTool(name, input, reason) {
        requesting("tool.requested", name);
        const op = `operation:${++operations}`;
        announce(
          "tool.requested",
          () => ({ name, input: record(input), intercepted: false }),
          op,
        );
        event("tool.rejected", { name, source: "adapter", reason }, op);
      },
      unobservable(reason) {
        active();
        terminal(message.runId, "run.errored", {
          error: { message: reason, code: "unobservable" },
        });
        throw new Interrupted(reason);
      },
      async callTool(name, input, execute, call) {
        requesting("tool.requested", name);
        const approval = call?.approval;
        const link =
          approval === undefined ? undefined : approvals.get(approval);
        if (approval !== undefined && !link) {
          const reason =
            "callTool received an approval that requestToolApproval did not return in this run";
          terminal(message.runId, "run.errored", {
            error: { message: reason, code: "unobservable" },
          });
          throw new Interrupted(reason);
        }
        const op = `operation:${++operations}`;
        const selected =
          message.payload.interceptAll === true ||
          message.payload.interceptions.some((m) => m.name === name);
        // Intent is recorded for every input, including ones that are not JSON.
        announce(
          "tool.requested",
          () => ({
            name,
            input: record(input),
            intercepted: selected,
            ...(link ? { metadata: { "causign.approval": link } } : {}),
          }),
          op,
        );
        if (selected) {
          const decision = await wait(op);
          active();
          if (decision.type === "tool.mock") {
            const response = decision.payload.response;
            if (response.kind === "result") {
              event(
                "tool.completed",
                { name, output: response.value, execution: "mock" },
                op,
              );
              return response.value;
            }
            event(
              "tool.failed",
              { name, error: error(response.value), execution: "mock" },
              op,
            );
            throw new Error("Mock tool error");
          }
          if (decision.type === "tool.reject") {
            event("tool.rejected", { name, ...decision.payload }, op);
            throw new Error(decision.payload.reason);
          }
          if (decision.type !== "tool.proceed")
            throw new Error("Invalid tool decision");
        }
        active();
        event("tool.started", { name }, op);
        // The agent receives exactly what the tool returned or threw. Only the
        // recorded copy is converted to JSON.
        let result: JsonValue;
        try {
          result = await execute();
        } catch (e) {
          if (typeof e === "object" && e !== null) thrownByTools.add(e);
          active();
          event(
            "tool.failed",
            { name, error: error(e), execution: "real" },
            op,
          );
          throw e;
        }
        active();
        event(
          "tool.completed",
          { name, output: record(result), execution: "real" },
          op,
        );
        return result;
      },
      async requestApproval(input) {
        requesting("approval.requested");
        if (options.observeApprovals === false)
          throw new Error("Approval observation is disabled by this adapter");
        recordable(() => validateJsonValue(input));
        return (await approve(input, () => ({ input }))).decision;
      },
      async requestToolApproval(name, input) {
        requesting("approval.requested", name);
        if (options.observeApprovals === false)
          throw new Error("Approval observation is disabled by this adapter");
        const { op, decision } = await approve(input, () => ({
          input: record(input),
          metadata: { "causign.tool": name },
        }));
        const approval = Object.freeze({ decision });
        approvals.set(approval, op);
        return approval;
      },
      message(payload) {
        needs("observe.messages");
        event("message.created", {
          ...payload,
          content: record(payload.content),
        });
      },
      modelStarted(payload) {
        needs("observe.modelCalls");
        const op = `operation:${++operations}`;
        event("model.started", payload, op);
        return op;
      },
      modelCompleted(op, payload) {
        event("model.completed", payload, op);
      },
      modelFailed(op, value, { code, call } = {}) {
        const extra = {
          ...(code ? { code } : {}),
          ...(call ? { details: { "causign.call": call } } : {}),
        };
        event("model.failed", { error: { ...error(value), ...extra } }, op);
      },
      reportUsage(value) {
        active();
        if (!advertised.includes("observe.usage"))
          throw new Error("Usage observation not enabled");
        validateMessage({
          protocol: "causign/1",
          id: "usage-validation",
          timestamp: new Date().toISOString(),
          type: "run.completed",
          runId: message.runId,
          payload: { output: null, usage: value },
        });
        usage = structuredClone(value);
      },
    };
    emit(
      "run.started",
      {},
      { runId: message.runId, correlationId: message.id },
    );
    // With a lost request no assertion may be decided, however the handler ends.
    const finish = (type: string, payload: () => unknown) => {
      if (!run.active) return;
      if (lostRequest)
        terminal(message.runId, "run.errored", {
          error: {
            message: "A tool or approval request could not be recorded",
            code: "unobservable",
          },
        });
      else terminal(message.runId, type, payload());
    };
    void Promise.resolve()
      .then(() => handler(message.payload.input, context))
      .then(
        (result) =>
          finish("run.completed", () => ({
            output: validateJsonValue(result),
            ...(usage ? { usage } : {}),
          })),
        (e) =>
          isInfrastructureError(e) &&
          !thrownByTools.has(e) &&
          // A declared failure is the behavior under test: letting it escape
          // is the agent failing, not an outage.
          !context.expectedProviderFailures?.includes(e.code)
            ? // The run says nothing about the agent: it could not be judged.
              finish("run.errored", () => ({
                error: { ...error(e), code: e.code },
              }))
            : finish("run.failed", () => ({
                error: error(e),
                ...(usage ? { usage } : {}),
              })),
      )
      .catch((e) => {
        if (run.active)
          terminal(message.runId, "run.errored", {
            error: { message: String(e) },
          });
      });
  };
  const lines = createInterface({ input, crlfDelay: Infinity });
  const disconnect = () => {
    for (const [id, run] of runs)
      if (run.active) {
        session.finalizeInterrupted(id);
        stop(id);
      }
    lines.close();
  };
  const outputError = (error: Error) => {
    diagnostic(`Output disconnected: ${error.message}`);
    disconnect();
  };
  const drain = () => input.resume();
  if (output === process.stdout)
    process.stdout.write = process.stderr.write.bind(
      process.stderr,
    ) as typeof process.stdout.write;
  output.on("drain", drain);
  output.on("error", outputError);
  output.on("close", disconnect);
  input.on("error", outputError);
  try {
    for await (const line of lines) {
      try {
        const m = validateMessage(JSON.parse(line));
        if ("runId" in m && runs.get(m.runId)?.active === false) {
          diagnostic("Discarded late command for closed run");
          continue;
        }
        session.accept(m, "runner");
        switch (m.type) {
          case "hello":
            emit(
              "adapter.ready",
              {
                adapter: {
                  name: options.name ?? "causign-sdk",
                  version: options.version ?? "0.3.0",
                },
                supportedVersions: ["causign/1"],
                capabilities: advertised,
              },
              { correlationId: m.id },
            );
            break;
          case "configure":
            emit("adapter.configured", {}, { correlationId: m.id });
            break;
          case "run.start":
            start(m);
            break;
          case "run.cancel":
            terminal(
              m.runId,
              "run.cancelled",
              { reason: m.payload.reason },
              { correlationId: m.id },
            );
            break;
          case "tool.proceed":
          case "tool.mock":
          case "tool.reject":
          case "approval.resolve": {
            const run = runs.get(m.runId),
              pending = run?.pending.get(m.operationId);
            if (!pending) throw new Error("Missing pending operation");
            clearTimeout(pending.timer);
            run!.pending.delete(m.operationId);
            pending.resolve(m);
            break;
          }
        }
      } catch (e) {
        diagnostic(`Protocol error: ${String(e)}`);
        for (const [id, run] of runs)
          if (run.active)
            terminal(id, "run.errored", { error: { message: String(e) } });
        lines.close();
        break;
      }
    }
  } finally {
    disconnect();
    output.off("drain", drain);
    output.off("error", outputError);
    output.off("close", disconnect);
    input.off("error", outputError);
  }
}
