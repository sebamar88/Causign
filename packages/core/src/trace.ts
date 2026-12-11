import { randomUUID } from "node:crypto";
import {
  causignVersion,
  type RunPlan,
  type Trace,
  type ProtocolMessage,
  type Diagnostic,
  type RedactionRules,
} from "@causign/protocol";
import { redactText, redactRaw, learnSecrets } from "./redact.js";
export class TraceCollector {
  readonly trace: Trace;
  private bytes = 0;
  private sequence = 0;
  private localBytes = 0;
  // Local error records have a separate fixed reserve. They cannot erase facts
  // or let hostile raw frames/stderr grow retained memory without a bound.
  static readonly localReserveBytes = 8192;
  constructor(
    plan: RunPlan,
    runId: string,
    private limit: number,
    private messageLimit: number,
    private secrets: string[] = [],
    private rules?: RedactionRules,
  ) {
    this.trace = {
      schemaVersion: "1",
      id: `trace_${randomUUID()}`,
      planId: plan.id,
      runId,
      events: [],
      diagnostics: [],
      completeness: "incomplete",
      metadata: { "causign.version": causignVersion },
    };
  }
  append(
    message: ProtocolMessage,
    source: "runner" | "adapter",
    local = false,
  ) {
    const size = Buffer.byteLength(JSON.stringify(message));
    if (
      !local &&
      (this.bytes + size > this.limit ||
        this.trace.events.length >= this.messageLimit)
    )
      throw new Error("trace-limit-exceeded");
    if (local) {
      if (this.localBytes + size > TraceCollector.localReserveBytes)
        throw new Error("Local trace reserve exceeded");
      this.localBytes += size;
    } else this.bytes += size;
    learnSecrets(this.secrets, message.payload, this.rules);
    this.trace.events.push({
      receiveSequence: ++this.sequence,
      message: structuredClone(message),
      source,
    });
  }
  diagnostic(diagnostic: Diagnostic) {
    if (this.trace.diagnostics.length >= 3) return;
    if (diagnostic.rawFrame !== undefined) {
      let line: unknown = diagnostic.rawFrame;
      try {
        line = JSON.parse(diagnostic.rawFrame);
      } catch {
        // Only the prefix rules apply to a line that is not JSON.
      }
      learnSecrets(this.secrets, line, this.rules);
    }
    // Redact before shortening, or a cut secret would no longer be recognized.
    const clean = (value: string) =>
      redactText(value, this.secrets, diagnostic.truncated);
    const raw =
      diagnostic.rawFrame !== undefined
        ? redactRaw(diagnostic.rawFrame, this.secrets, diagnostic.truncated)
        : undefined;
    const preview = raw !== undefined ? diagnosticPreview(raw) : undefined;
    const full = clean(diagnostic.message);
    const message = diagnosticPreview(full);
    const retained: Diagnostic = {
      kind: redactText(diagnostic.kind, this.secrets).slice(0, 64),
      message,
      ...(diagnostic.receiveSequence !== undefined
        ? { receiveSequence: diagnostic.receiveSequence }
        : {}),
      ...(diagnostic.messageId
        ? { messageId: diagnostic.messageId.slice(0, 128) }
        : {}),
      ...(diagnostic.operationId
        ? { operationId: diagnostic.operationId.slice(0, 128) }
        : {}),
      ...(preview !== undefined ? { rawFrame: preview } : {}),
      truncated: Boolean(
        diagnostic.truncated ||
        message !== full ||
        (preview !== undefined && preview !== raw),
      ),
    };
    const size = Buffer.byteLength(JSON.stringify(retained));
    if (this.localBytes + size > TraceCollector.localReserveBytes - 2048)
      return;
    this.localBytes += size;
    this.trace.diagnostics.push(retained);
  }
}

function diagnosticPreview(value: string) {
  const bytes = Buffer.from(value);
  let end = Math.min(bytes.length, 512);
  while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--;
  return bytes.subarray(0, end).toString("utf8");
}
