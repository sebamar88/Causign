import { spawn } from "node:child_process";
import {
  resolveExecutable,
  systemExecutable,
  validateMessage,
  type AgentReference,
  type ProtocolMessage,
} from "@causign/protocol";
import { JsonlDecoder, type ReceivedFrame } from "./jsonl.js";
import { REDACTED, environmentSecrets } from "../redact.js";
export interface TransportLimits {
  maxFrameBytes?: number;
  maxStderrBytes?: number;
  maxTraceBytes?: number;
  maxMessages?: number;
  maxBufferedBytes?: number;
  terminationGraceMs?: number;
  handshakeTimeoutMs?: number;
  scenarioTimeoutMs?: number;
  interceptionTimeoutMs?: number;
}
export const defaultTransportLimits = {
  maxFrameBytes: 1048576,
  maxStderrBytes: 65536,
  maxTraceBytes: 33554432,
  maxMessages: 100000,
  maxBufferedBytes: 2097152,
  terminationGraceMs: 1000,
  handshakeTimeoutMs: 10000,
  scenarioTimeoutMs: 30000,
  interceptionTimeoutMs: 5000,
} as const;
export interface ProcessConnection {
  send(message: ProtocolMessage): Promise<void>;
  frames: AsyncIterable<ReceivedFrame>;
  close(): Promise<void>;
  /** Ends the agent's input and terminates it after the grace period, while
   * `frames` goes on delivering what it still writes. Optional: without it the
   * runner stops listening when the grace period ends. */
  shutdown?(): void;
  readonly stderr: { text: string; truncated: boolean; totalBytes: number };
  /** Values to remove from anything recorded about this connection. */
  readonly secrets?: readonly string[];
  readonly bufferedBytes: number;
  readonly receivedBytes: number;
  readonly exit:
    | {
        code: number | null;
        signal: NodeJS.Signals | null;
        error?: string;
        /** The process was still running and had to be terminated. */
        terminated?: boolean;
      }
    | undefined;
}
/* What a program needs to start, find executables and write temporary files.
 * None of these normally holds a credential. Windows itself adds several of them
 * to every child, so a shorter list could not be honored there anyway. */
const baseEnvironment =
  process.platform === "win32"
    ? [
        "PATH",
        "PATHEXT",
        "SYSTEMROOT",
        "WINDIR",
        "SYSTEMDRIVE",
        "COMSPEC",
        "TEMP",
        "TMP",
        "USERPROFILE",
        "USERNAME",
        "USERDOMAIN",
        "LOGONSERVER",
        "HOMEDRIVE",
        "HOMEPATH",
        "APPDATA",
        "LOCALAPPDATA",
        "PROGRAMDATA",
        "PROGRAMFILES",
      ]
    : [
        "PATH",
        "HOME",
        "USER",
        "LOGNAME",
        "TMPDIR",
        "LANG",
        "LC_ALL",
        "LC_CTYPE",
        "TZ",
      ];
function childEnvironment({
  env,
  inheritEnv,
}: AgentReference): NodeJS.ProcessEnv {
  if (inheritEnv === undefined || inheritEnv === "all")
    return env ? { ...process.env, ...env } : process.env;
  // Names are case-insensitive on Windows only.
  const key = (name: string) =>
    process.platform === "win32" ? name.toUpperCase() : name;
  const wanted = new Set([...baseEnvironment, ...inheritEnv].map(key));
  const own = new Set(Object.keys(env ?? {}).map(key));
  return {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) => wanted.has(key(name)) && !own.has(key(name)),
      ),
    ),
    ...env,
  };
}
export function openProcess(
  agent: AgentReference,
  overrides: TransportLimits = {},
): ProcessConnection {
  const limits = { ...defaultTransportLimits, ...overrides };
  for (const [key, value] of Object.entries(limits))
    if (!Number.isSafeInteger(value) || value <= 0)
      throw new RangeError(`${key} must be a positive safe integer`);
  // Reserve native HWM, one native read overshoot, and one retained read chunk.
  // Lower values cannot promise the configured bound using public Node pipes.
  if (limits.maxBufferedBytes < 262144)
    throw new RangeError(
      "maxBufferedBytes must be at least 262144 bytes for Node pipe buffering",
    );
  // Node's own error for this would print the value in escaped form.
  for (const [name, value] of Object.entries(agent.env ?? {}))
    if (value.includes("\0"))
      throw new Error(`Agent env ${name} contains a NUL byte`);
  if (Object.values(agent.env ?? {}).includes(REDACTED))
    throw new Error(
      "Agent env holds redacted placeholders. Open the process from the configured agent, not from a recorded plan",
    );
  const child = spawn(resolveExecutable(agent.command, agent.env), agent.args, {
    shell: false,
    cwd: agent.cwd,
    env: childEnvironment(agent),
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
    // On POSIX the agent leads its own process group, so that what it starts
    // can be ended with it. The runner then owns delivery of interruptions.
    detached: process.platform !== "win32",
  });
  // Signals the agent and every descendant still in its group.
  const killGroup = (signal: NodeJS.Signals) => {
    try {
      process.kill(-child.pid!, signal);
    } catch {
      // Not a group leader, as in tests with a fake child, or nothing left.
      child.kill(signal);
    }
  };
  const output = child.stdout;
  // Keep readable mode active even while yielding to the consumer. Node resumes
  // child stdio on exit; a persistent readable listener prevents that auto-drain
  // from switching to flowing mode and discarding pending bytes.
  output.on("readable", () => {});
  const decoder = new JsonlDecoder(limits.maxFrameBytes);
  let ended = false,
    closing = false,
    stopping = false,
    terminated = false,
    spawnError: Error | undefined,
    exit: ProcessConnection["exit"],
    closePromise: Promise<void> | undefined;
  let captured = Buffer.alloc(0),
    stderrBytes = 0,
    receivedBytes = 0,
    chunkBytes = 0,
    count = 0,
    pendingWriteBytes = 0,
    consuming = false;
  const completion = new Promise<void>((resolve) => {
    child.once("error", (error) => {
      spawnError = error;
    });
    child.once("close", (code, signal) => {
      ended = true;
      // Descendants that outlived the agent without holding its pipes.
      if (process.platform !== "win32" && child.pid)
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          // The group is empty.
        }
      exit = {
        code,
        signal,
        ...(spawnError ? { error: spawnError.message } : {}),
        ...(terminated ? { terminated } : {}),
      };
      resolve();
    });
  });
  // Always drain diagnostics, even after retention is full.
  child.stderr.on("data", (chunk: Buffer) => {
    stderrBytes += chunk.length;
    const remaining = limits.maxStderrBytes - captured.length;
    if (remaining > 0)
      captured = Buffer.concat([captured, chunk.subarray(0, remaining)]);
  });
  child.stdin.on("error", () => {});
  function shutdown() {
    if (stopping || ended) return;
    stopping = true;
    // EOF gives adapters time to abort and reap their own native children.
    child.stdin.end();
    let fallback: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      if (ended) return;
      // False when the agent has exited and only its pipes remain open.
      terminated = child.exitCode === null && child.signalCode === null;
      if (process.platform === "win32" && child.pid) {
        const killer = spawn(
          systemExecutable("taskkill.exe"),
          ["/pid", String(child.pid), "/T", "/F"],
          { windowsHide: true, stdio: "ignore" },
        );
        killer.once("error", () => child.kill("SIGKILL"));
        killer.once("close", (code) => {
          if (code !== 0 && !ended) child.kill("SIGKILL");
        });
        fallback = setTimeout(() => {
          if (!ended) child.kill("SIGKILL");
          killer.kill();
        }, 250);
      } else {
        killGroup("SIGTERM");
        fallback = setTimeout(() => {
          if (!ended) killGroup("SIGKILL");
        }, 250);
      }
    }, limits.terminationGraceMs);
    void completion.then(() => {
      clearTimeout(timer);
      clearTimeout(fallback);
    });
  }
  async function close() {
    if (closePromise) return closePromise;
    closing = true;
    closePromise = (async () => {
      output.destroy();
      child.stdout.destroy();
      if (!ended) {
        shutdown();
        await completion;
      }
    })();
    return closePromise;
  }
  async function* frames(): AsyncGenerator<ReceivedFrame> {
    if (consuming) throw new Error("Frames have a single consumer");
    consuming = true;
    let sequence = 0;
    try {
      // Node's pipe buffer and the OS pipe are separate from the bounded decoder;
      // no frame queue is retained and each chunk is released before another read.
      while (!closing) {
        const data = output.read(
          Math.min(65536, output.readableLength || 1),
        ) as Buffer | null;
        if (data === null) {
          if (output.readableEnded || output.destroyed) break;
          await new Promise<void>((resolve) => {
            const wake = () => {
              for (const event of ["readable", "end", "close", "error"])
                output.off(event, wake);
              resolve();
            };
            for (const event of ["readable", "end", "close", "error"])
              output.once(event, wake);
          });
          continue;
        }
        for (let offset = 0; offset < data.length; offset++) {
          if (closing) return;
          receivedBytes++;
          chunkBytes = data.length - offset;
          if (receivedBytes > limits.maxTraceBytes) {
            const partial = decoder.eof();
            await close();
            yield {
              ...(partial ?? {
                receiveSequence: ++sequence,
                raw: "",
                rawBytes: 0,
              }),
              truncated: true,
              diagnostic: {
                kind: "transport-limit",
                message: "maxTraceBytes exceeded",
              },
            };
            return;
          }
          const frame = decoder.push(data[offset]!);
          if (frame) {
            sequence = frame.receiveSequence;
            if (++count > limits.maxMessages) {
              delete frame.message;
              await close();
              yield {
                ...frame,
                truncated: true,
                diagnostic: {
                  kind: "transport-limit",
                  message: "maxMessages exceeded",
                },
              };
              return;
            }
            yield frame;
          }
        }
        chunkBytes = 0;
      }
      if (!closing) {
        const partial = decoder.eof();
        if (partial) yield partial;
      }
    } catch (error) {
      if (!closing && !spawnError)
        yield {
          receiveSequence: ++sequence,
          raw: "",
          rawBytes: 0,
          truncated: false,
          diagnostic: { kind: "stream-error", message: String(error) },
        };
    }
    await completion;
    if (spawnError && !closing)
      yield {
        receiveSequence: ++sequence,
        raw: "",
        rawBytes: 0,
        truncated: false,
        diagnostic: { kind: "spawn-error", message: spawnError.message },
      };
  }
  const secrets = environmentSecrets(agent.env);
  const connection: ProcessConnection = {
    frames: { [Symbol.asyncIterator]: frames },
    close,
    shutdown,
    async send(message) {
      validateMessage(message);
      if (closing || ended || spawnError) throw new Error("Process is closed");
      const bytes = Buffer.from(JSON.stringify(message) + "\n");
      if (bytes.length - 1 > limits.maxFrameBytes)
        throw new Error("Outbound frame exceeded maxFrameBytes");
      if (pendingWriteBytes + bytes.length > limits.maxBufferedBytes)
        throw new Error("Outbound maxBufferedBytes exceeded");
      pendingWriteBytes += bytes.length;
      try {
        await new Promise<void>((resolve, reject) => {
          child.stdin.write(bytes, (error) =>
            error ? reject(error) : resolve(),
          );
        });
      } finally {
        pendingWriteBytes -= bytes.length;
      }
    },
    get stderr() {
      return {
        text: captured.toString("utf8"),
        truncated: stderrBytes > captured.length,
        totalBytes: stderrBytes,
      };
    },
    get bufferedBytes() {
      return output.readableLength + decoder.bufferedBytes + chunkBytes;
    },
    get receivedBytes() {
      return receivedBytes;
    },
    get exit() {
      return exit;
    },
  };
  // Not enumerable, so that logging or serializing a connection shows nothing.
  return Object.defineProperty(connection, "secrets", { value: secrets });
}
