/** Spending guard for this validation harness. It wraps `fetch` below the
 * provider SDK, so every HTTP attempt, including retries, is counted.
 *
 * Bound per request: input tokens cannot exceed the request's UTF-8 bytes plus
 * a margin for the tool system prompt (496 tokens for Haiku 4.5 per the pricing
 * page, 2026-12-02), priced at the most expensive input rate (1h cache write);
 * output cannot exceed max_tokens. The whole bound is reserved on disk before
 * sending and is released only when the response reports usage.
 *
 * shortcut: one sequential process at a time and a local ledger file. Deleting
 * the file resets the count; also set a spend limit in the provider console. */
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { userInfo } from "node:os";
import { dirname, join } from "node:path";

export const MODEL = "claude-haiku-4-5-20251001";
export const AUTHORIZED_USD = 2;
const price = {
  input: 1e-6,
  cacheWrite: 2e-6,
  cacheRead: 0.1e-6,
  output: 5e-6,
};
const inputMargin = 4000;
const maxBodyBytes = 60000;

interface Entry {
  status: "reserved" | "settled" | "unknown";
  reservedUsd: number;
  chargedUsd: number;
  inputTokens?: number;
  outputTokens?: number;
  httpStatus?: number;
}
interface Ledger {
  entries: Entry[];
  boundViolated?: boolean;
}

/** Real spending is counted in one file per user account, so another copy of the
 * example or a changed environment variable does not start a fresh budget. */
export function ledgerPathFor(mode: string, localDirectory: string): string {
  if (mode === "remote")
    // userInfo ignores HOME and USERPROFILE, which would otherwise move it.
    return join(
      userInfo().homedir,
      ".causign-validation",
      "remote-ledger.json",
    );
  return process.env.MARKETING_LEDGER ?? join(localDirectory, `${mode}.json`);
}

/** Only request shapes whose price the byte bound covers. */
const allowedFields = new Set([
  "model",
  "max_tokens",
  "messages",
  "system",
  "tools",
  "tool_choice",
  "temperature",
  "top_p",
  "top_k",
  "stop_sequences",
  "stream",
  "metadata",
]);
const textBlocks = new Set(["text", "tool_use", "tool_result"]);
function checkContent(content: unknown): void {
  if (content === undefined || typeof content === "string") return;
  if (!Array.isArray(content)) throw new Error("Refusing unknown content");
  for (const block of content) {
    if (!textBlocks.has(block?.type))
      throw new Error(`Refusing a ${block?.type} block: unbounded cost`);
    if (block.type === "tool_result") checkContent(block.content);
  }
}

export function readLedger(path: string): Ledger & { spentUsd: number } {
  let ledger: Ledger = { entries: [] };
  let text: string | undefined;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  if (text !== undefined) {
    try {
      ledger = JSON.parse(text) as Ledger;
      if (
        !Array.isArray(ledger.entries) ||
        ledger.entries.some((e) => !Number.isFinite(e.chargedUsd))
      )
        throw new Error("shape");
    } catch {
      throw new Error(`Unreadable budget ledger: ${path}. Refusing to spend`);
    }
  }
  const spentUsd = ledger.entries.reduce((sum, e) => sum + e.chargedUsd, 0);
  return { ...ledger, spentUsd };
}

function update<T>(path: string, change: (ledger: Ledger) => T): T {
  mkdirSync(dirname(path), { recursive: true });
  const lock = `${path}.lock`;
  // Fails if another run holds it: spending in parallel is not supported.
  const handle = openSync(lock, "wx");
  try {
    const { spentUsd: _, ...ledger } = readLedger(path);
    const result = change(ledger);
    writeFileSync(`${path}.tmp`, JSON.stringify(ledger, null, 2));
    renameSync(`${path}.tmp`, path);
    return result;
  } finally {
    closeSync(handle);
    unlinkSync(lock);
  }
}

export interface GuardOptions {
  ledgerPath: string;
  capUsd: number;
  maxRequests: number;
  maxOutputTokens: number;
  /** Exact origins allowed besides the Anthropic API (the local simulator). */
  extraOrigins?: string[];
  fetch?: typeof fetch;
}

export function createGuardedFetch(options: GuardOptions): typeof fetch {
  if (!(options.capUsd > 0) || options.capUsd > AUTHORIZED_USD)
    throw new Error(`Cap must be above 0 and within the authorized USD 2`);
  const send = options.fetch ?? fetch;
  const origins = [
    "https://api.anthropic.com",
    ...(options.extraOrigins ?? []),
  ];
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (!origins.includes(url.origin) || url.pathname !== "/v1/messages")
      throw new Error(`Refusing to send to ${url.origin}${url.pathname}`);
    if (typeof init?.body !== "string")
      throw new Error("Refusing a request without a readable JSON body");
    const body = JSON.parse(init.body);
    if (body.model !== MODEL) throw new Error(`Refusing model ${body.model}`);
    if (body.stream) throw new Error("Refusing a streaming request");
    if (body.tools?.some((t: any) => t.type && t.type !== "custom"))
      throw new Error(
        "Refusing a server-side tool, which is billed separately",
      );
    const unknown = Object.keys(body).filter((k) => !allowedFields.has(k));
    if (unknown.length)
      throw new Error(`Refusing request fields: ${unknown.join(", ")}`);
    if (!Array.isArray(body.messages)) throw new Error("Refusing no messages");
    for (const message of body.messages) checkContent(message?.content);
    checkContent(body.system);
    if (!Number.isSafeInteger(body.max_tokens) || body.max_tokens <= 0)
      throw new Error("Refusing a request without a positive max_tokens");
    body.max_tokens = Math.min(body.max_tokens, options.maxOutputTokens);
    const text = JSON.stringify(body);
    const bytes = Buffer.byteLength(text);
    if (bytes > maxBodyBytes)
      throw new Error(`Refusing a request of ${bytes} bytes`);
    const reservedUsd =
      (bytes + inputMargin) * price.cacheWrite + body.max_tokens * price.output;
    const index = update(options.ledgerPath, (ledger) => {
      if (ledger.boundViolated)
        throw new Error("A past response exceeded its cost bound. Stopped");
      if (ledger.entries.length >= options.maxRequests)
        throw new Error(`Provider request limit reached`);
      const spent = ledger.entries.reduce((sum, e) => sum + e.chargedUsd, 0);
      if (spent + reservedUsd > options.capUsd)
        throw new Error(
          `Remaining budget is insufficient: spent ${spent.toFixed(4)}, next request up to ${reservedUsd.toFixed(4)}, cap ${options.capUsd}`,
        );
      // Charged in full until the response proves it cost less.
      ledger.entries.push({
        status: "unknown",
        reservedUsd,
        chargedUsd: reservedUsd,
      });
      return ledger.entries.length - 1;
    });
    // A redirect would repeat the request, with its key, somewhere unchecked.
    const response = await send(input, {
      ...init,
      body: text,
      redirect: "error",
    });
    let usage: any;
    try {
      usage = ((await response.clone().json()) as any)?.usage;
    } catch {
      // No readable usage: the reservation stays charged.
    }
    update(options.ledgerPath, (ledger) => {
      const entry = ledger.entries[index]!;
      entry.httpStatus = response.status;
      if (
        !response.ok ||
        !Number.isFinite(usage?.input_tokens) ||
        !Number.isFinite(usage?.output_tokens)
      )
        return;
      const actual =
        usage.input_tokens * price.input +
        (usage.cache_creation_input_tokens ?? 0) * price.cacheWrite +
        (usage.cache_read_input_tokens ?? 0) * price.cacheRead +
        usage.output_tokens * price.output;
      Object.assign(entry, {
        status: "settled",
        chargedUsd: actual,
        inputTokens: usage.input_tokens,
        outputTokens: usage.output_tokens,
      });
      if (actual > entry.reservedUsd) ledger.boundViolated = true;
    });
    return response;
  };
}
