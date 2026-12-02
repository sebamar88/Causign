// SEC-03: credentials the agent inherits from the parent environment must reach
// the child and nothing that is printed or persisted. Synthetic values only.
import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  inspectScenario,
  openProcess,
  runScenario,
} from "../../packages/core/dist/index.js";
import { main } from "../../packages/cli/dist/main.js";
import { createReportRepository } from "../../packages/cli/dist/report/repository.js";
import {
  agentTest as defineTest,
  expect as contract,
} from "../../packages/sdk/dist/index.js";
import { run } from "./p0-helpers.js";
import { asserting } from "../neutral.js";
const agentTest = asserting(defineTest);

const KEY = 'sk-ant-FAKE-sentinel-"9c41e\\Qm';
const names = ["ANTHROPIC_API_KEY", "CAUSIGN_TEST_TOKEN", "CAUSIGN_PLAIN"];
const saved = new Map<string, string | undefined>();
beforeEach(() => {
  for (const name of names) saved.set(name, process.env[name]);
  process.env.ANTHROPIC_API_KEY = KEY;
  process.env.CAUSIGN_TEST_TOKEN = KEY;
  process.env.CAUSIGN_PLAIN = "plain-setting-value";
});
afterEach(() => {
  for (const [name, value] of saved)
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
});
const everything = (...values: unknown[]) => JSON.stringify(values);
const clean = (text: string) => {
  expect(text).not.toContain("sk-ant-FAKE");
  expect(text).not.toContain("9c41e");
};

describe("SEC-03 inherited credentials", () => {
  it("reaches the child and is redacted from result, plan and trace", async () => {
    const s = await run("p0-agent", "leak");
    expect(s.result.status).toBe("PASS");
    expect(s.events("run.completed")[0].payload.output.received).toBe(
      createHash("sha256").update(KEY).digest("hex"),
    );
    clean(everything(s.result, s.plan, s.trace));
    expect(everything(s.trace)).toContain("[redacted]");
  });

  it("is redacted in object keys, arrays, nested objects and errors", async () => {
    const s = await run("p0-agent", "leakShapes", {
      assertions: [contract.output().toEqual("mismatch")],
    });
    expect(s.result.status).toBe("FAIL");
    clean(everything(s.result, s.plan, s.trace));
    const failed = s.events("tool.failed")[0].payload;
    expect(everything(failed)).toContain("[redacted]");
  });

  it("leaves ordinary inherited settings readable", async () => {
    const s = await run("p0-agent", "echoPlain");
    expect(s.events("run.completed")[0].payload.output).toBe(
      "plain-setting-value",
    );
  });

  it("is redacted from inspection and known to the connection", async () => {
    const config = {
      schemaVersion: "1" as const,
      agents: { a: { command: process.execPath, args: ["-e", "0"] } },
      evaluators: {},
    };
    const inspection = inspectScenario(
      agentTest("i", { agent: "a", input: { note: KEY } }),
      config,
    );
    clean(everything(inspection));
    const connection = openProcess(config.agents.a);
    expect(connection.secrets).toContain(KEY);
    await connection.close();
  });

  it("stays out of CLI output, artifacts and report data", async () => {
    const directory = mkdtempSync(join(tmpdir(), "causign-sec03-"));
    const agent = resolve("fixtures/p0-agent.mjs");
    writeFileSync(
      join(directory, "causign.config.ts"),
      `export default ${JSON.stringify({
        schemaVersion: "1",
        agents: {
          a: { command: process.execPath, args: [agent, "leak"] },
          b: { command: process.execPath, args: [agent, "leakCrash"] },
        },
        evaluators: {},
      })};\n`,
    );
    writeFileSync(
      join(directory, "leak.causign.ts"),
      `export default ${JSON.stringify([
        agentTest("one", {
          agent: "a",
          input: null,
          assertions: [contract.output().toEqual("mismatch")],
        }),
        agentTest("two", { agent: "b", input: null }),
      ])};\n`,
    );
    let printed = "";
    const io = {
      cwd: directory,
      stdout: (text: string) => {
        printed += text;
      },
      stderr: (text: string) => {
        printed += text;
      },
    };
    await main(["inspect"], io);
    await main(["run", "--verbose"], io);
    clean(printed);
    const root = join(directory, ".causign", "results");
    const runDirectory = join(root, readdirSync(root)[0]!);
    const files = readdirSync(runDirectory);
    expect(files.length).toBeGreaterThan(3);
    for (const file of files)
      clean(readFileSync(join(runDirectory, file), "utf8"));
    const reports = await createReportRepository(root);
    const listed = await reports.list();
    const id = listed.reports[0]!.id;
    clean(
      everything(
        listed,
        await reports.load(id),
        await reports.scenario(id, 0),
        await reports.scenario(id, 1),
      ),
    );
  }, 30000);

  it("is removed from errors the CLI prints before any scenario runs", async () => {
    const directory = mkdtempSync(join(tmpdir(), "causign-sec03-"));
    writeFileSync(
      join(directory, "causign.config.ts"),
      "throw new Error(`cannot start with ${process.env.ANTHROPIC_API_KEY}`);\n",
    );
    let printed = "";
    const code = await main(["inspect"], {
      cwd: directory,
      stdout: (text: string) => {
        printed += text;
      },
      stderr: (text: string) => {
        printed += text;
      },
    });
    expect(code).not.toBe(0);
    expect(printed).toContain("cannot start with");
    clean(printed);
  });
});

describe("SEC-03 setup errors", () => {
  it("redacts an error raised before the agent starts", async () => {
    const result = await runScenario(
      agentTest("s", { agent: "a", input: null }),
      {
        schemaVersion: "1",
        agents: { a: { command: process.execPath, args: [] } },
        evaluators: {},
      },
      {
        connectionFactory: () => {
          throw new Error(`proxy refused ${process.env.ANTHROPIC_API_KEY}`);
        },
      },
    );
    expect(result.status).toBe("ERROR");
    expect(result.diagnostics[0]!.message).toContain("proxy refused");
    clean(everything(result));
  });
});

describe("SEC-03 review findings", () => {
  const capture = () => {
    let printed = "";
    const write = (text: string) => {
      printed += text;
    };
    return { stdout: write, stderr: write, text: () => printed };
  };
  const project = (config: string) => {
    const directory = mkdtempSync(join(tmpdir(), "causign-sec03-"));
    writeFileSync(join(directory, "causign.config.ts"), config);
    return directory;
  };

  it("redacts a credential that the configuration module loads", async () => {
    const out = capture();
    saved.set("LATE_API_KEY", undefined);
    await main(["inspect"], {
      cwd: project(
        'process.env.LATE_API_KEY = "sk-late-FAKE-loaded-5521";\nthrow new Error(`late ${process.env.LATE_API_KEY}`);\n',
      ),
      ...out,
    });
    expect(out.text()).toContain("late ");
    expect(out.text()).not.toContain("sk-late-FAKE");
  });

  it("redacts the password of an inherited connection URL", async () => {
    saved.set("DATABASE_URL", process.env.DATABASE_URL);
    process.env.DATABASE_URL = "postgres://app:FAKE-db-pass-77@db.invalid/x";
    const out = capture();
    await main(["inspect"], {
      cwd: project(
        "throw new Error(`cannot reach ${process.env.DATABASE_URL}`);\n",
      ),
      ...out,
    });
    expect(out.text()).toContain("cannot reach");
    expect(out.text()).not.toContain("FAKE-db-pass-77");
  });

  it("does not rewrite the local viewer address", async () => {
    saved.set("AUTH_HOST", process.env.AUTH_HOST);
    process.env.AUTH_HOST = "127.0.0.1";
    const out = capture();
    const directory = project("export default {};\n");
    await main(["report", "--output-dir", directory, "--no-open"], {
      cwd: directory,
      ...out,
      signal: AbortSignal.timeout(1500),
    });
    expect(out.text()).toContain("http://127.0.0.1:");
  });
});

describe("SEC-03 second review findings", () => {
  const sentinel = "sk-ident-FAKE-second-9042";

  it("redacts free text in inspection: name, command, cwd, evaluator", () => {
    saved.set("SECOND_API_KEY", undefined);
    process.env.SECOND_API_KEY = sentinel;
    const inspection = inspectScenario(
      agentTest("s", { name: `n ${sentinel}`, agent: "a", input: null }),
      {
        schemaVersion: "1",
        agents: {
          a: { command: `x-${sentinel}`, cwd: `/tmp/${sentinel}`, args: [] },
        },
        evaluators: {
          e: {
            module: `./${sentinel}.js`,
            provider: sentinel,
            model: sentinel,
          },
        },
      },
    );
    expect(JSON.stringify(inspection)).not.toContain(sentinel);
  });

  it("redacts the password of a connection URL on its own", async () => {
    saved.set("DATABASE_URL", process.env.DATABASE_URL);
    process.env.DATABASE_URL = "postgres://app:FAKE%40pw-9931@db.invalid/x";
    const { environmentSecrets, redactText } =
      await import("../../packages/core/dist/index.js");
    expect(
      redactText(
        "auth failed for FAKE@pw-9931 or FAKE%40pw-9931",
        environmentSecrets(undefined),
      ),
    ).toBe("auth failed for [redacted] or [redacted]");
  });

  it("does not rewrite the viewer address after run --open", async () => {
    saved.set("AUTH_HOST", process.env.AUTH_HOST);
    process.env.AUTH_HOST = "127.0.0.1";
    const directory = mkdtempSync(join(tmpdir(), "causign-sec03-"));
    writeFileSync(
      join(directory, "causign.config.ts"),
      "export default {schemaVersion:'1',agents:{a:{command:'causign-no-such-bin',args:[]}},evaluators:{}};\n",
    );
    writeFileSync(
      join(directory, "s.causign.ts"),
      `export default ${JSON.stringify([agentTest("s", { agent: "a", input: null })])};
`,
    );
    let printed = "";
    await main(
      ["run", "--open"],
      {
        cwd: directory,
        stdout: (message) => {
          printed += message;
        },
        stderr: () => {},
      },
      {
        viewReport: async (_options, io) => {
          io.stdout("Local report: http://127.0.0.1:1/");
        },
      },
    );
    expect(printed).toContain("Local report: http://127.0.0.1:1/");
  });
});
