// SEC-02: on Windows a bare command must never resolve from a project directory.
// Only synthetic executable names are used. No agent CLI can be resolved.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openProcess } from "../../packages/core/dist/index.js";
import { runNativeProcess } from "../../packages/runtime/dist/index.js";

const NAME = "causign-planted-probe";
const args = ["-e", "process.stdout.write('PLANTED')"];

describe.runIf(process.platform === "win32")(
  "SEC-02 planted executables are not run",
  () => {
    let planted: string;
    let trusted: string;
    const saved = process.env.NoDefaultCurrentDirectoryInExePath;
    const savedPath = process.env.PATH;
    beforeAll(() => {
      // A stock Windows environment does not set this protective variable.
      delete process.env.NoDefaultCurrentDirectoryInExePath;
      const base = mkdtempSync(join(tmpdir(), "causign sec02 "));
      planted = join(base, "project");
      trusted = join(base, "trusted bin");
      mkdirSync(planted);
      mkdirSync(trusted);
      copyFileSync(process.execPath, join(planted, `${NAME}.exe`));
    }, 60000);
    afterAll(() => {
      process.env.PATH = savedPath;
      if (saved !== undefined)
        process.env.NoDefaultCurrentDirectoryInExePath = saved;
    });

    const core = async (command: string, env?: Record<string, string>) => {
      const connection = openProcess({ command, args, cwd: planted, env });
      let text = "";
      for await (const frame of connection.frames) text += frame.raw;
      await connection.close();
      return text + (connection.exit?.error ?? "");
    };
    const native = (command: string) =>
      runNativeProcess(
        { command, args, cwd: planted },
        {
          signal: new AbortController().signal,
          maxOutputBytes: 4096,
          timeoutMs: 15000,
        },
      );

    it("core refuses a bare name that exists only in the agent directory", async () => {
      await expect(async () => {
        const text = await core(NAME);
        if (text.includes("PLANTED")) throw new Error("planted binary ran");
        throw new Error(text);
      }).rejects.toThrow(/not found|ENOENT/i);
    });

    it("runtime refuses a bare name that exists only in the target directory", async () => {
      await expect(native(NAME)).rejects.toThrow(/not found|ENOENT/i);
    });

    it("ignores empty, relative and drive-relative PATH entries", async () => {
      process.env.PATH = [
        "",
        ".",
        "..\\project",
        "\\relative-to-drive",
        savedPath,
      ].join(";");
      try {
        await expect(native(NAME)).rejects.toThrow(/not found|ENOENT/i);
      } finally {
        process.env.PATH = savedPath;
      }
    });

    it("still runs bare names from an absolute PATH entry, preferring it", async () => {
      copyFileSync(process.execPath, join(trusted, `${NAME}.exe`));
      const env = { PATH: `"${trusted}";${savedPath}` };
      expect(await core(NAME, env)).toContain("PLANTED");
      process.env.PATH = `${trusted};${savedPath}`;
      try {
        expect((await native(NAME)).stdout).toBe("PLANTED");
      } finally {
        process.env.PATH = savedPath;
      }
    });

    it("still runs explicit relative and absolute paths", async () => {
      expect(await core(`.\\${NAME}.exe`)).toContain("PLANTED");
      expect(await core(join(planted, `${NAME}.exe`))).toContain("PLANTED");
      expect(existsSync(join(planted, `${NAME}.exe`))).toBe(true);
    });
  },
);
