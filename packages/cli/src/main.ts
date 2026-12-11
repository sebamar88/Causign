import { resolve, dirname, isAbsolute, basename } from "node:path";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import { validateConfig, causignVersion } from "@causign/protocol";
import {
  environmentSecrets,
  redactText,
  createRecording,
  parseRecording,
  redactCalls,
  type RecordedScenario,
  type EvaluatorModule,
} from "@causign/core";
import { discover, collectScenarios, importUserModule } from "./discover.js";
import { initialize } from "./init.js";
import { inspectDefinitions } from "./inspect.js";
import { runDefinitions } from "./run.js";
import { reportConsole } from "./reporters/console.js";
import { discoverCommand } from "./agent-discovery.js";
import { reportCommand, viewReport } from "./report/command.js";
export interface CliIO {
  cwd?: string;
  stdout: (message: string) => void;
  stderr: (message: string) => void;
  signal?: AbortSignal;
}
const help =
  "Usage: causign --version | init | discover --path root [--discoverer id] [--plugins manifest.json] [--json] | discover --source id --plugins manifest.json [--json] | inspect [files/globs] [--config path] | run [files/globs] [--config path] [--verbose] [--output-dir path] [--open] [--allow-all-skipped] [--record-model file | --replay-model file] | report [--output-dir path] [--port number] [--no-open]";
export interface CliServices {
  viewReport?: typeof viewReport;
}
async function readRecording(path: string) {
  try {
    return parseRecording(await readFile(path, "utf8"));
  } catch (error) {
    throw new Error(
      `Cannot use the recording ${path}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** Written aside and renamed, so the file is never seen half written. */
async function writeRecording(path: string, text: string): Promise<void> {
  const partial = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(partial, text + "\n", { flag: "wx" });
    // shortcut: two runs given the same new path can race; the last one wins.
    if (existsSync(path))
      throw new Error(`The recording ${path} already exists`);
    await rename(partial, path);
  } finally {
    await rm(partial, { force: true });
  }
}

export async function main(
  argv: string[],
  streams: CliIO,
  services: CliServices = {},
): Promise<number> {
  // Backstop for text that never passes through a scenario result, such as a
  // configuration module that throws with a credential in its message. The
  // environment is read at each write, because that module may have changed it.
  const clean = (message: string) =>
    redactText(message, environmentSecrets(undefined));
  const io: CliIO = {
    ...streams,
    stdout: (message) => streams.stdout(clean(message)),
    stderr: (message) => streams.stderr(clean(message)),
  };
  try {
    const cwd = resolve(io.cwd ?? process.cwd());
    const [command, ...args] = argv;
    if (command === "--help" || command === "-h") {
      io.stdout(help);
      return 0;
    }
    if (command === "--version" || command === "-v") {
      io.stdout(causignVersion);
      return 0;
    }
    if (command === "discover") return await discoverCommand(args, io);
    if (command === "report")
      return await reportCommand(args, { ...streams, stderr: io.stderr });
    if (!["init", "inspect", "run"].includes(command)) throw new Error(help);
    let configName = "causign.config.ts",
      output = ".causign/results",
      verbose = false,
      open = false,
      allowAllSkipped = false,
      recordPath: string | undefined,
      replayPath: string | undefined;
    const filters: string[] = [];
    for (let index = 0; index < args.length; index++) {
      const arg = args[index];
      const takesFile =
        command === "run" &&
        (arg === "--record-model" || arg === "--replay-model");
      if (arg === "--config" || arg === "--output-dir" || takesFile) {
        const value = args[++index];
        if (!value || value.startsWith("--"))
          throw new Error(`Missing value for ${arg}`);
        if (arg === "--record-model") recordPath = resolve(cwd, value);
        else if (arg === "--replay-model") replayPath = resolve(cwd, value);
        else if (arg === "--config") configName = value;
        else output = value;
      } else if (arg === "--verbose") verbose = true;
      else if (arg === "--open" && command === "run") open = true;
      else if (arg === "--allow-all-skipped" && command === "run")
        allowAllSkipped = true;
      else if (arg.startsWith("-")) throw new Error(`Unknown option ${arg}`);
      else filters.push(arg);
    }
    if (command === "init") {
      if (args.length) throw new Error("init takes no options");
      io.stdout(
        (await initialize(cwd)).map((path) => `Created ${path}`).join("\n"),
      );
      return 0;
    }
    if (recordPath && replayPath)
      throw new Error("Use --record-model or --replay-model, not both");
    // Found out before any model is paid for.
    if (recordPath && existsSync(recordPath))
      throw new Error(`The recording ${recordPath} already exists`);
    if (recordPath) await mkdir(dirname(recordPath), { recursive: true });
    const scenarios = new Map<string, RecordedScenario>();
    const models = recordPath
      ? {
          record: (id: string, calls: RecordedScenario) => {
            scenarios.set(id, calls);
          },
        }
      : replayPath
        ? { replay: await readRecording(replayPath) }
        : undefined;
    const configPath = resolve(cwd, configName),
      configDirectory = dirname(configPath);
    if (!existsSync(configPath))
      throw new Error(
        `No configuration at ${configPath}. Run causign init, or pass --config path`,
      );
    const config = structuredClone(
      validateConfig((await importUserModule(configPath)).default),
    );
    for (const agent of Object.values(config.agents))
      agent.cwd = resolve(configDirectory, agent.cwd ?? ".");
    const files = await discover(configDirectory, filters);
    if (!files.length) throw new Error("No scenarios matched discovery/filter");
    const definitions = await collectScenarios(files);
    if (!definitions.length) throw new Error("Empty scenario collection");
    if (command === "inspect") {
      streams.stdout(
        JSON.stringify(inspectDefinitions(definitions, config), null, 2),
      );
      return io.signal?.aborted ? 130 : 0;
    }
    const learned = new Set<string>();
    const result = await runDefinitions(
      definitions,
      config,
      resolve(cwd, output),
      {
        signal: io.signal,
        allowAllSkipped,
        models,
        onSecrets: (secrets) => {
          for (const secret of secrets) learned.add(secret);
        },
        evaluatorModuleLoader: async (specifier) => {
          const path = specifier.startsWith("file:")
            ? fileURLToPath(specifier)
            : isAbsolute(specifier) || specifier.startsWith(".")
              ? resolve(configDirectory, specifier)
              : createRequire(pathToFileURL(configPath)).resolve(specifier);
          return (await importUserModule(path)) as unknown as EvaluatorModule;
        },
      },
    );
    io.stdout(reportConsole(result.suite, { verbose }));
    if (recordPath && !scenarios.size)
      io.stdout("No model calls were recorded. No recording written");
    else if (recordPath) {
      // A later scenario may have revealed a value an earlier one recorded.
      for (const one of scenarios.values())
        one.calls = redactCalls(one.calls, [...learned]);
      const recording = createRecording(Object.fromEntries(scenarios));
      await writeRecording(recordPath, JSON.stringify(recording, null, 2));
      const unusable = definitions
        .map(({ id }) => id)
        .filter((id) => {
          const one = scenarios.get(id);
          return !one?.complete || one.calls.some((call) => call.unreplayable);
        });
      io.stdout(
        `Model recording: ${recordPath}${unusable.length ? `\nCannot be replayed: ${unusable.join(", ")}` : ""}`,
      );
    }
    if (result.artifactsWritten)
      io.stdout(
        `Artifacts directory: ${result.directory}\nResults: ${result.paths.results}\n${Object.values(
          result.paths.plans,
        )
          .map((path) => `Plan: ${path}`)
          .join("\n")}\n${Object.values(result.paths.traces)
          .map((path) => `Trace: ${path}`)
          .join("\n")}`,
      );
    else
      io.stdout(
        `Intended artifact directory (unverified): ${result.directory}`,
      );
    if (
      open &&
      result.artifactsWritten &&
      !result.suite.interrupted &&
      !io.signal?.aborted
    ) {
      try {
        await (services.viewReport ?? viewReport)(
          {
            root: resolve(cwd, output),
            selectedReportId: createHash("sha256")
              .update(basename(result.directory))
              .digest("hex")
              .slice(0, 24),
            signal: io.signal,
          },
          // The viewer prints a local address, which must stay usable.
          { ...streams, stderr: io.stderr },
        );
      } catch (error) {
        io.stderr(
          `Report viewer unavailable: ${error instanceof Error ? error.message : String(error)}. Retry with causign report --output-dir ${JSON.stringify(resolve(cwd, output))}. Suite verdict and exit code are preserved.`,
        );
      }
    }
    return result.suite.exitCode;
  } catch (error) {
    io.stderr(
      `ERROR: ${error instanceof Error ? error.message : String(error)}`,
    );
    return io.signal?.aborted ? 130 : 2;
  }
}
