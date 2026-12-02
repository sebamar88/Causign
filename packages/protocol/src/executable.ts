import { lstatSync, statSync } from "node:fs";
import { win32 } from "node:path";

// A drive letter with a separator, or a UNC share. "\dir" and "C:dir" depend on
// the current drive or directory and are therefore not trusted.
const absolute = /^(?:[a-zA-Z]:[\\/]|\\\\)/;

// Mirrors how Node builds a Windows child environment: of the keys that differ
// only in case, the first one in sorted order is passed to the child.
function childPath(overrides: Record<string, string> | undefined): string {
  const env: Record<string, string | undefined> = {
    ...process.env,
    ...overrides,
  };
  const key = Object.keys(env)
    .sort()
    .find((name) => name.toUpperCase() === "PATH");
  return (key ? env[key] : undefined) ?? "";
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    try {
      // Windows app execution aliases cannot be followed, but can be launched.
      return lstatSync(path).isSymbolicLink();
    } catch {
      return false;
    }
  }
}

function systemDirectory(): string {
  const root = process.env.SystemRoot ?? process.env.windir ?? "";
  return win32.join(absolute.test(root) ? root : "C:\\Windows", "System32");
}

/** Absolute path of a Windows system tool such as taskkill.exe. */
export function systemExecutable(name: string): string {
  return process.platform === "win32"
    ? win32.join(systemDirectory(), name)
    : name;
}

/** Windows searches the working directory before PATH for bare command names, so
 * a file planted in a project could run instead of the intended program. This
 * resolves bare names against absolute PATH entries only. Commands containing a
 * path separator are explicit and are returned unchanged. Other platforms do not
 * search the working directory unless PATH asks for it.
 *
 * An unresolved name becomes an absolute path that does not exist, so that spawn
 * reports ENOENT instead of searching on its own. */
export function resolveExecutable(
  command: string,
  env?: Record<string, string>,
): string {
  if (process.platform !== "win32" || /[\\/]/.test(command)) return command;
  if (!command.includes(":")) {
    const names = [`${command}.com`, `${command}.exe`];
    if (/\.[^.]+$/.test(command)) names.unshift(command);
    // A quoted entry may itself contain the separator.
    for (const entry of childPath(env).match(/(?:"[^"]*"|[^;])+/g) ?? []) {
      const directory = entry.replaceAll('"', "").trim();
      if (!absolute.test(directory)) continue;
      for (const name of names) {
        const candidate = win32.join(directory, name);
        if (isFile(candidate)) return candidate;
      }
    }
  }
  return win32.join(
    systemDirectory(),
    "causign-not-found-in-absolute-PATH",
    command.replaceAll(":", "_"),
  );
}
