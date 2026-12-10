import { expect, it } from "vitest";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createReportRepository } from "../../src/report/repository.js";

it("tells a replayed execution from a live one", async () => {
  const root = await mkdtemp(join(tmpdir(), "causign-report-"));
  for (const [name, metadata] of [
    ["live", undefined],
    ["replayed", { "causign.modelResponses": "replayed" }],
  ] as const) {
    await mkdir(join(root, name));
    await writeFile(
      join(root, name, "results.json"),
      JSON.stringify({
        schemaVersion: "1",
        results: [
          {
            schemaVersion: "1",
            scenarioId: "s",
            status: "PASS",
            assertions: [],
            diagnostics: [],
            ...(metadata ? { metadata } : {}),
          },
        ],
        diagnostics: [],
        interrupted: false,
        exitCode: 0,
      }),
    );
  }
  const { reports } = await (await createReportRepository(root)).list();
  expect(
    Object.fromEntries(reports.map((r) => [r.label, r.replayed ?? false])),
  ).toEqual({ live: false, replayed: true });
});
