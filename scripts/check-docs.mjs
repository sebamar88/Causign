// Fails on broken relative links or anchors, and on embedded blocks that
// differ from the file they claim to show.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
// History is not maintained as instructions.
const history = /^docs\/(audit|designs|superpowers)\//;
const read = (path) => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const withoutCode = (text) => text.replace(/^(```|~~~).*?^\1/gms, "");
const anchors = (text) =>
  new Set(
    [...withoutCode(text).matchAll(/^#{1,6} +(.+)$/gm)].map(([, title]) =>
      title
        .toLowerCase()
        .replace(/[^\p{L}\p{N} _-]/gu, "")
        .replaceAll(" ", "-"),
    ),
  );

const files = execFileSync(
  "git",
  ["ls-files", "-co", "--exclude-standard", "*.md"],
  {
    cwd: root,
    encoding: "utf8",
  },
)
  .split("\n")
  .filter(
    (file) => file && !history.test(file) && existsSync(join(root, file)),
  );

const problems = [];
let links = 0;
let blocks = 0;
for (const file of files) {
  const text = read(join(root, file));
  const prose = withoutCode(text).replace(/`[^`\n]*`/g, "");
  for (const [, target] of prose.matchAll(
    /(?:\]\(|(?:href|src)=")([^)"\s]+)/g,
  )) {
    if (/^[a-z]+:/i.test(target)) continue;
    links++;
    const [path, anchor] = target.split("#");
    const to = path ? resolve(root, dirname(file), path) : join(root, file);
    if (!existsSync(to)) problems.push(`${file}: missing ${target}`);
    else if (anchor && to.endsWith(".md") && !anchors(read(to)).has(anchor))
      problems.push(`${file}: no heading for ${target}`);
  }
  for (const [, source, code] of text.matchAll(
    /<!-- file: (\S+) -->\s*```\w*\n(.*?)\n *```/gs,
  )) {
    blocks++;
    if (read(join(root, source)).trimEnd() !== code.trimEnd())
      problems.push(`${file}: the block differs from ${source}`);
  }
}
console.log(`${files.length} files, ${links} links, ${blocks} file blocks`);
if (problems.length) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
