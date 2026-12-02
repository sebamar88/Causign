import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

/** Keys directly under the top-level `on:` mapping. Blank lines and comments do
 * not end the block; only the next top-level key does. */
function triggers(workflow) {
  const lines = workflow.replaceAll("\r\n", "\n").split("\n");
  const start = lines.indexOf("on:");
  if (start < 0) return undefined;
  const keys = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!line.startsWith(" ")) break;
    const key = /^ {2}([a-z_]+):/.exec(line);
    if (key) keys.push(key[1]);
  }
  return keys;
}

// Publication must be a deliberate act, never a side effect of a push.
describe("publish workflow safeguards", () => {
  it("reads triggers past blank lines and comments", () => {
    expect(
      triggers("on:\n  workflow_dispatch:\n\n# c\n  push:\njobs:\n  x:\n"),
    ).toEqual(["workflow_dispatch", "push"]);
  });

  it("runs only by manual dispatch with an explicit confirmation", async () => {
    const workflow = await readFile(".github/workflows/publish.yml", "utf8");
    expect(triggers(workflow)).toEqual(["workflow_dispatch"]);
    expect(workflow).toContain("inputs.confirm == 'publish'");
    expect(workflow).toContain("environment: npm-publish");
  });
});
