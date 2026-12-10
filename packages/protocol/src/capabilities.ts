import type { AdapterReady } from "./generated.js";
import { validateMessage } from "./validate.js";
export const knownCapabilities: ReadonlySet<string> = new Set([
  "observe.output",
  "observe.messages",
  "observe.modelCalls",
  "observe.usage",
  "observe.cost",
  "observe.toolRequests",
  "observe.toolExecution",
  "observe.toolResults",
  "observe.toolRejections",
  "observe.approvals",
  "observe.approvalBinding",
  "control.cancel",
  "control.approvals",
  "control.modelReplay",
  "control.providerFailures",
  "intercept.tools",
  "intercept.all",
]);
export type NegotiationResult =
  | { status: "READY"; protocol: "causign/1"; capabilities: string[] }
  | { status: "ERROR"; reason: string }
  | { status: "INCOMPATIBLE"; reason: string; missingCapabilities: string[] };
export function negotiate(
  ready: AdapterReady,
  required: string[],
): NegotiationResult {
  try {
    validateMessage(ready);
    if (ready.type !== "adapter.ready")
      throw new Error("Expected adapter.ready");
  } catch (error) {
    return {
      status: "ERROR",
      reason: error instanceof Error ? error.message : String(error),
    };
  }
  const advertised = new Set(ready.payload.capabilities);
  for (const [capability, dependencies] of [
    ["intercept.tools", ["observe.toolRequests", "observe.toolResults"]],
    ["intercept.all", ["intercept.tools", "observe.toolRejections"]],
    ["control.approvals", ["observe.approvals"]],
  ] as const) {
    if (
      advertised.has(capability) &&
      dependencies.some((dependency) => !advertised.has(dependency))
    )
      return {
        status: "ERROR",
        reason: `${capability} requires ${dependencies.join(", ")}`,
      };
  }
  // observe.approvalBinding and the optional controls only count when required, so plans that do not need
  // it replay against adapters with or without it.
  const capabilities = [...advertised].filter(
    (capability) =>
      knownCapabilities.has(capability) &&
      ((capability !== "observe.approvalBinding" &&
        capability !== "control.modelReplay" &&
        capability !== "control.providerFailures") ||
        required.includes(capability)),
  );
  // @causign/adapter-vercel 0.1.1 claims to observe tool requests but omits the
  // ones it never executes. Every fixed version also advertises intercept.all.
  const outdatedVercel =
    ready.payload.adapter.name === "causign-vercel" &&
    !advertised.has("intercept.all");
  const missingCapabilities = [...new Set(required)].filter(
    (capability) =>
      !capabilities.includes(capability) ||
      (outdatedVercel &&
        ["observe.toolRequests", "observe.toolRejections"].includes(
          capability,
        )),
  );
  if (!ready.payload.supportedVersions.includes("causign/1"))
    return {
      status: "INCOMPATIBLE",
      reason: "No common protocol version",
      missingCapabilities,
    };
  if (missingCapabilities.length)
    return {
      status: "INCOMPATIBLE",
      reason: outdatedVercel
        ? "Missing required capabilities. This @causign/adapter-vercel does not report rejected tool requests; upgrade it together with @causign/sdk"
        : "Missing required capabilities",
      missingCapabilities,
    };
  return { status: "READY", protocol: "causign/1", capabilities };
}
