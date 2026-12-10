import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect } from "vitest";
import {
  archiveFor,
  distTag,
  planPublication,
  reportPending,
  requireTrustedPublishing,
} from "./publish-packages.mjs";
const pkg = (name, dependencies = {}) => ({
  name: `@causign/${name}`,
  version: "0.1.2",
  dependencies,
  directory: name,
});
it("publishes missing dependencies before consumers and skips existing versions", async () => {
  const packages = [
    pkg("cli", { "@causign/core": "workspace:*" }),
    pkg("core", { "@causign/protocol": "workspace:*" }),
    pkg("protocol"),
  ];
  expect(
    (
      await planPublication(
        packages,
        async (p) => p.name === "@causign/protocol",
      )
    ).map((p) => p.name),
  ).toEqual(["@causign/core", "@causign/cli"]);
});
it("does not publish when registry availability cannot be established", async () => {
  await expect(
    planPublication([pkg("core")], async () => {
      throw new Error("Registry 503");
    }),
  ).rejects.toThrow("Registry 503");
});
it("rejects dependency cycles", async () => {
  await expect(
    planPublication(
      [
        pkg("core", { "@causign/cli": "workspace:*" }),
        pkg("cli", { "@causign/core": "workspace:*" }),
      ],
      async () => false,
    ),
  ).rejects.toThrow("cycle");
});
it("returns an empty plan for a previously completed release", async () => {
  expect(await planPublication([pkg("core")], async () => true)).toEqual([]);
});
it("publishes only where GitHub can issue an identity token", () => {
  expect(() => requireTrustedPublishing({})).toThrow("id-token: write");
  expect(() =>
    requireTrustedPublishing({ ACTIONS_ID_TOKEN_REQUEST_URL: "https://x" }),
  ).not.toThrow();
});
it("publishes exactly the archive that was packed for a package", async () => {
  const root = await mkdtemp(join(tmpdir(), "causign-archives-"));
  const core = pkg("core");
  await expect(archiveFor(root, core)).rejects.toThrow("@causign/core");
  const directory = join(root, "@causign-core");
  await mkdir(directory);
  await writeFile(join(directory, "causign-core-0.1.2.tgz"), "");
  expect(await archiveFor(root, core)).toBe(
    join(directory, "causign-core-0.1.2.tgz"),
  );
  await writeFile(join(directory, "causign-core-0.1.1.tgz"), "");
  await expect(archiveFor(root, core)).rejects.toThrow("one archive");
});
it("tells the workflow whether anything is pending", async () => {
  const root = await mkdtemp(join(tmpdir(), "causign-output-"));
  const output = join(root, "output");
  await writeFile(output, "");
  await reportPending({ GITHUB_OUTPUT: output }, [pkg("core")]);
  await reportPending({ GITHUB_OUTPUT: output }, []);
  await reportPending({}, []);
  expect(await readFile(output, "utf8")).toBe("pending=true\npending=false\n");
});
it("never publishes a prerelease as latest", () => {
  expect(distTag("0.3.0")).toBe("latest");
  expect(distTag("0.3.0+build-1")).toBe("latest");
  expect(distTag("0.3.0-rc.1")).toBe("next");
});
