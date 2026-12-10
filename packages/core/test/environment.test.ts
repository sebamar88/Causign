import { afterEach, expect, it, vi } from "vitest";
import { openProcess } from "../src/transport/process.js";

afterEach(() => vi.unstubAllEnvs());

/** The environment a real child process receives. */
async function childEnv(
  agent: { inheritEnv?: "all" | string[]; env?: Record<string, string> } = {},
): Promise<Record<string, string>> {
  const connection = openProcess({
    command: process.execPath,
    args: ["-e", "console.log(JSON.stringify(process.env))"],
    ...agent,
  });
  try {
    for await (const frame of connection.frames) return JSON.parse(frame.raw);
    throw new Error(`No output: ${connection.stderr.text}`);
  } finally {
    await connection.close();
  }
}
const names = (env: Record<string, string>) =>
  Object.keys(env).map((name) => name.toUpperCase());

it("inherits the whole environment by default", async () => {
  vi.stubEnv("CAUSIGN_TEST_NEUTRAL", "synthetic-value");
  expect((await childEnv()).CAUSIGN_TEST_NEUTRAL).toBe("synthetic-value");
  expect((await childEnv({ inheritEnv: "all" })).CAUSIGN_TEST_NEUTRAL).toBe(
    "synthetic-value",
  );
});
it("a list passes the base set, the listed names and agent.env only", async () => {
  vi.stubEnv("CAUSIGN_TEST_NEUTRAL", "synthetic-value");
  vi.stubEnv("CAUSIGN_TEST_LISTED", "listed-value");
  vi.stubEnv("OPENAI_API_KEY", "sk-synthetic-000000000000");
  const env = await childEnv({
    inheritEnv: ["CAUSIGN_TEST_LISTED", "CAUSIGN_TEST_ABSENT"],
    env: { CAUSIGN_TEST_OWN: "own-value" },
  });
  expect(env.CAUSIGN_TEST_LISTED).toBe("listed-value");
  expect(env.CAUSIGN_TEST_OWN).toBe("own-value");
  expect(names(env)).toContain("PATH");
  expect(names(env)).not.toContain("CAUSIGN_TEST_NEUTRAL");
  expect(names(env)).not.toContain("OPENAI_API_KEY");
  expect(names(env)).not.toContain("CAUSIGN_TEST_ABSENT");
});
it("an empty list still finds a bare command", async () => {
  vi.stubEnv("OPENAI_API_KEY", "sk-synthetic-000000000000");
  const connection = openProcess({
    command: "node",
    args: ["-e", "console.log(1)"],
    inheritEnv: [],
  });
  const frames: string[] = [];
  for await (const frame of connection.frames) frames.push(frame.raw);
  await connection.close();
  expect(frames).toEqual(["1"]);
});
it.runIf(process.platform === "win32")(
  "matches names without case on Windows and lets agent.env win",
  async () => {
    vi.stubEnv("CAUSIGN_TEST_LISTED", "parent-value");
    const listed = await childEnv({ inheritEnv: ["causign_test_listed"] });
    expect(listed.CAUSIGN_TEST_LISTED).toBe("parent-value");
    const own = await childEnv({
      inheritEnv: [],
      env: { Path: "C:\\causign-own" },
    });
    expect(
      Object.entries(own).filter(([name]) => name.toUpperCase() === "PATH"),
    ).toEqual([["Path", "C:\\causign-own"]]);
  },
);
