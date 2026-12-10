import { expect, it } from "vitest";
import { writeFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";

/** Type errors a consumer of the published declarations would get. */
function typeErrors(body: string): string[] {
  const file = resolve("packages/sdk/test/types.generated.ts");
  writeFileSync(file, `import { expect } from "../dist/index.js";\n${body}\n`);
  try {
    const program = ts.createProgram([file], {
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      target: ts.ScriptTarget.ES2022,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
    });
    return program
      .getSemanticDiagnostics(program.getSourceFile(file))
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, " "));
  } finally {
    rmSync(file);
  }
}

it("types the matchers after .not", () => {
  expect(
    typeErrors(`expect.tool("a").not.toHaveBeenExecuted();
expect.tool("a").not.not.toHaveBeenRequested({ times: 1 });
expect.approval().not.toHaveBeenGranted();
expect.output().not.toEqual(1);
expect.run().not.toHaveLatencyLessThan(1);`),
  ).toEqual([]);
  for (const misspelled of [
    `expect.tool("a").not.toHaveBeenApprovedBeforeExecution();`,
    `expect.tool("a").not.toHaveBeenExecutd();`,
    `expect.approval().not.toHaveBeenGrantd();`,
    `expect.output().not.toEqul(1);`,
    `expect.run().not.toHaveCostLesThan(1);`,
  ])
    expect(typeErrors(misspelled), misspelled).not.toEqual([]);
});
