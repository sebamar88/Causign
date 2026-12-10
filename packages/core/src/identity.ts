import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  protocolModuleUrl,
  type JsonValue,
  type Trace,
} from "@causign/protocol";

const sha256 = (data: string | Buffer, hash = createHash("sha256")) =>
  hash.update(data);

/** JSON with object keys sorted at every level; the form that is hashed. */
export function canonical(value: JsonValue): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.keys(value)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(value[k]!)}`)
    .join(",")}}`;
}

/** Only for values already redacted: a hash of a secret can be guessed. */
export const fingerprint = (value: unknown): string =>
  // The round trip drops what JSON would not save.
  `sha256:${sha256(canonical(JSON.parse(JSON.stringify(value)))).digest("hex")}`;

let build: string | undefined;
/** A digest of the runner's own code, so that two builds with one version number
 * can be told apart. It covers @causign/core and @causign/protocol; adapters are
 * identified by what they declare. */
export function buildId(): string {
  if (build) return build;
  const hash = createHash("sha256");
  const roots = [
    dirname(fileURLToPath(import.meta.url)),
    dirname(fileURLToPath(protocolModuleUrl)),
  ];
  for (const root of roots)
    for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((name) => /(?<!\.d)\.[jt]s(on)?$/.test(name))
      .map((name) => join(root, name))
      .sort())
      sha256(
        `${relative(root, file).replaceAll("\\", "/")}\0${readFileSync(file, "utf8").replaceAll("\r\n", "\n")}\0`,
        hash,
      );
  return (build = `sha256:${hash.digest("hex")}`);
}

/** The models the adapter said it called. Empty when it reports none: unknown,
 * not "no model". A provider may serve other weights under the same name. */
export function modelsOf(trace: Trace): { provider: string; model: string }[] {
  const found = new Map<string, { provider: string; model: string }>();
  for (const { message } of trace.events)
    if (message.type === "model.started") {
      const { provider = "unknown", model = "unknown" } = message.payload;
      found.set(JSON.stringify([provider, model]), { provider, model });
    }
  return [...found.values()];
}
