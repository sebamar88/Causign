// Looks underneath Ollama's tool-call parser. A call the parser dropped would be
// invisible to the agent and therefore to Causign. Each logged request is
// rendered to its prompt and generated again with the same seed in raw mode, and
// the unparsed text is compared with the parsed reply.
//   node replay.mjs <output.json> <results-dir> [...]
// Generation that does not reproduce is reported as inconclusive, not as clean.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const post = async (path, body) => {
  const response = await fetch(`http://127.0.0.1:11434${path}`, {
    method: "POST",
    body: JSON.stringify(body),
    redirect: "error",
  });
  if (!response.ok)
    throw new Error(`Ollama ${response.status}: ${await response.text()}`);
  return response.json();
};

const [output, ...directories] = process.argv.slice(2);
if (!directories.length)
  throw new Error("usage: node replay.mjs <output.json> <results-dir> [...]");
const report = {};
for (const directory of directories) {
  const seen = new Set();
  const rows = [];
  let model;
  for (const name of readdirSync(directory).sort()) {
    if (!name.endsWith(".calls.jsonl")) continue;
    for (const line of readFileSync(join(directory, name), "utf8")
      .trim()
      .split("\n")) {
      const { sent, received, error } = JSON.parse(line);
      if (error || !sent || seen.has(sent)) continue;
      seen.add(sent);
      const body = JSON.parse(sent);
      model = body.model;
      const original = JSON.parse(received);
      const rendered = (
        await post("/api/chat", { ...body, _debug_render_only: true })
      )._debug_info.rendered_template;
      const raw = await post("/api/generate", {
        model,
        prompt: rendered,
        raw: true,
        stream: false,
        keep_alive: "10m",
        options: body.options,
      });
      const marked = [...raw.response.matchAll(/<function=([\w-]+)>/g)].map(
        (m) => m[1],
      );
      const parsed = (original.message.tool_calls ?? []).map(
        (c) => c.function.name,
      );
      const outside = raw.response
        .replace(/<tool_call>[\s\S]*?(<\/tool_call>|$)/g, "")
        .trim();
      const sameText = outside === (original.message.content ?? "").trim();
      // A block without a readable function name must not vanish from the count.
      const blocks = raw.response.split("<tool_call>").length - 1;
      const sameCalls =
        marked.join() === parsed.join() && blocks === parsed.length;
      const reproduced = raw.eval_count === original.eval_count && sameText;
      rows.push({
        file: name,
        reproduced,
        sameCalls,
        verdict: !sameCalls
          ? reproduced
            ? "parser difference"
            : "inconclusive: not reproduced"
          : reproduced
            ? "same"
            : "inconclusive: not reproduced",
        ...(sameCalls && reproduced
          ? {}
          : {
              parsed,
              marked,
              originalTokens: original.eval_count,
              rawTokens: raw.eval_count,
              content: original.message.content,
              raw: raw.response,
            }),
      });
    }
  }
  const tally = {};
  for (const row of rows) tally[row.verdict] = (tally[row.verdict] ?? 0) + 1;
  const callsInRaw = rows.filter((r) => !r.sameCalls).length;
  report[model] = {
    requests: rows.length,
    tally,
    callDifferences: callsInRaw,
    rows: rows.filter((r) => r.verdict !== "same"),
  };
  console.log(model, rows.length, JSON.stringify(tally));
  await post("/api/generate", { model, keep_alive: 0 });
}
writeFileSync(output, JSON.stringify(report, null, 1));
