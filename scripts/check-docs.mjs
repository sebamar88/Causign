// Fails on broken relative links or anchors, embedded blocks that differ from
// their file, TypeScript or JSON that does not compile or parse, imports and CLI
// flags that do not exist, and install commands for unpublished versions.
// Needs a build: the types come from packages/*/dist.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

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

// Commands and flags come from the CLI's own usage text.
const usage = /"Usage: causign (.+)";/.exec(
  read(join(root, "packages/cli/src/main.ts")),
)[1];
const flags = new Map([
  ["--version", new Set()],
  ["--help", new Set()],
]);
for (const part of usage.split(
  / \| (?=--version|init|discover|inspect|run|report)/,
)) {
  const command = part.split(" ")[0];
  const known = flags.get(command) ?? new Set();
  for (const [flag] of part.matchAll(/--[a-z-]+/g)) known.add(flag);
  flags.set(command, known);
}
// Only versions the changelog does not mark as unreleased can be installed.
const released = new Set(
  [...read(join(root, "CHANGELOG.md")).matchAll(/^## (\S+)(.*)$/gm)]
    .filter(([, , note]) => !note.includes("not released"))
    .map(([, version]) => version),
);

function checkImports(file, code) {
  for (const [, name, path = ""] of code.matchAll(
    /(?:from|import\() *["']@causign\/([\w-]+)(\/[^"']*)?["']/g,
  )) {
    const manifest = join(root, "packages", name, "package.json");
    if (
      !existsSync(manifest) ||
      !Object.hasOwn(JSON.parse(read(manifest)).exports, `.${path}`)
    )
      problems.push(`${file}: @causign/${name}${path} is not exported`);
  }
}

function checkCommands(file, code) {
  for (const [, command, rest] of code.matchAll(
    /(?:^|[\s`/])(?:causign|@causign\/cli@[\w.]+|bin\.js) +(-[-a-z]+|[a-z]+)\b([^\n#|&;`]*)/gm,
  )) {
    const known = flags.get(command);
    if (!known) problems.push(`${file}: no command "causign ${command}"`);
    else
      for (const [flag] of rest.matchAll(/(?<= )--[a-z-]+/g))
        if (!known.has(flag))
          problems.push(`${file}: causign ${command} has no ${flag}`);
  }
}

const sources = new Map();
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
  for (const [, version] of text.matchAll(
    /@causign\/[\w-]+@(\d+\.\d+\.\d+[\w.-]*)/g,
  ))
    // A release note may name the version it describes.
    if (!released.has(version) && !/release-|CHANGELOG/.test(file))
      problems.push(`${file}: ${version} is not published`);
  for (const [, span] of withoutCode(text).matchAll(/`([^`\n]+)`/g))
    checkCommands(file, span);
  let index = 0;
  for (const [, marker = "", language, code] of text.matchAll(
    /(?:<!-- ((?:file|ts-)[^>]*?) -->\s*)?^ *```(\w+)\n(.*?)^ *```/gms,
  )) {
    index++;
    if (["sh", "bash", "powershell", "yaml"].includes(language))
      checkCommands(file, code);
    if (language === "json")
      try {
        JSON.parse(code);
      } catch (error) {
        problems.push(`${file}: JSON block ${index}: ${error.message}`);
      }
    if (!["ts", "js", "mjs"].includes(language)) continue;
    checkImports(file, code);
    // Fragments without a module statement cannot be compiled on their own.
    if (marker === "ts-fragment" || marker.startsWith("file:")) continue;
    if (!/^(import|export) /m.test(code)) continue;
    const declared = marker.startsWith("ts-declare:")
      ? marker
          .slice("ts-declare:".length)
          .trim()
          .split(" ")
          .map((name) => `declare const ${name}: any;\n`)
          .join("")
      : "";
    const extension = language === "ts" ? "mts" : "mjs";
    sources.set(
      join(
        root,
        dirname(file),
        `__block${index}_${file.replace(/\W/g, "_")}.${extension}`,
      ).replaceAll("\\", "/"),
      { text: declared + code, label: `${file}: ${language} block ${index}` },
    );
  }
  for (const [, source, code] of text.matchAll(
    /<!-- file: (\S+) -->\s*```\w*\n(.*?)\n *```/gs,
  )) {
    blocks++;
    if (read(join(root, source)).trimEnd() !== code.trimEnd())
      problems.push(`${file}: the block differs from ${source}`);
  }
}
// The example files that the documentation embeds, as they are on disk.
const examples = execFileSync("git", ["ls-files", "examples/*.ts"], {
  cwd: root,
  encoding: "utf8",
})
  .split("\n")
  .filter((file) => file && !file.startsWith("examples/marketing-analytics/"));
for (const file of examples) {
  checkImports(file, read(join(root, file)));
  sources.set(join(root, file).replaceAll("\\", "/"), {
    text: read(join(root, file)),
    label: file,
  });
}

const options = {
  strict: true,
  noImplicitAny: false,
  noEmit: true,
  allowJs: true,
  checkJs: true,
  skipLibCheck: true,
  module: ts.ModuleKind.NodeNext,
  target: ts.ScriptTarget.ES2022,
  types: ["node"],
  baseUrl: root,
  paths: { "@causign/*": ["packages/*/dist/index.d.ts"] },
};
const host = ts.createCompilerHost(options);
const { fileExists, readFile } = host;
host.fileExists = (name) => sources.has(name) || fileExists(name);
host.readFile = (name) => sources.get(name)?.text ?? readFile(name);
const program = ts.createProgram([...sources.keys()], options, host);
for (const [name, { label }] of sources) {
  const source = program.getSourceFile(name);
  for (const diagnostic of [
    ...program.getSyntacticDiagnostics(source),
    ...program.getSemanticDiagnostics(source),
  ]) {
    // JavaScript is only checked for names a package does not export.
    if (name.endsWith(".mjs") && ![2305, 2614, 2724].includes(diagnostic.code))
      continue;
    problems.push(
      `${label}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, " ")}`,
    );
  }
}

console.log(
  `${files.length} files, ${links} links, ${blocks} file blocks, ${sources.size} compiled sources`,
);
if (problems.length) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
