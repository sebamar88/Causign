import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  authorize,
  chooseTag,
  compareVersions,
  digests,
  planPublication,
  publish,
  registryClient,
  requireTrustedPublishing,
  verifyArchives,
  writeManifest,
} from "./publish-packages.mjs";

const pkg = (name, dependencies = {}, version = "0.3.0") => ({
  name: `@causign/${name}`,
  version,
  dependencies,
});
const file = (p) => `${p.name.slice(1).replace("/", "-")}-${p.version}.tgz`;
const sha = "a".repeat(40);

/** A directory as the pack job leaves it. */
async function archives(packages) {
  const dir = await mkdtemp(join(tmpdir(), "causign-archives-"));
  for (const p of packages) await writeFile(join(dir, file(p)), p.name);
  await writeManifest(dir, packages, sha);
  return dir;
}

/** An npm registry in memory: versions and dist-tags per package. */
function npm(published = {}) {
  const state = structuredClone(published);
  return {
    state,
    async version(p) {
      return state[p.name]?.versions[p.version];
    },
    async tags(p) {
      return { ...state[p.name]?.tags };
    },
  };
}
const released = (version, tags, integrity = "sha512-other") => ({
  versions: { [version]: integrity },
  tags: tags ?? { latest: version },
});

describe("version order", () => {
  it("follows SemVer, not the alphabet", () => {
    const ordered = [
      "0.2.2",
      "0.3.0-alpha",
      "0.3.0-alpha.1",
      "0.3.0-beta",
      "0.3.0-rc.2",
      "0.3.0-rc.10",
      "0.3.0",
      "0.9.0",
      "0.10.0",
      "1.0.0",
    ];
    for (let i = 1; i < ordered.length; i++) {
      expect(compareVersions(ordered[i - 1], ordered[i])).toBe(-1);
      expect(compareVersions(ordered[i], ordered[i - 1])).toBe(1);
    }
    expect(compareVersions("1.2.3", "1.2.3")).toBe(0);
  });

  it("refuses what npm would rewrite or reject", () => {
    for (const bad of ["1.2", "v1.2.3", "1.2.3+build", "01.2.3", "1.2.3-"])
      expect(() => compareVersions(bad, "1.0.0")).toThrow("version");
  });
});

describe("dist-tags", () => {
  it.each([
    ["0.3.0", { latest: "0.2.2" }, "latest"],
    ["0.1.0", {}, "latest"],
    ["0.3.0-rc.1", { latest: "0.2.2" }, "next"],
    ["0.3.0-rc.2", { latest: "0.2.2", next: "0.3.0-rc.1" }, "next"],
  ])("tags %s over %o as %s", (version, tags, tag) => {
    expect(chooseTag(version, tags)).toBe(tag);
  });

  it.each([
    ["0.2.3", { latest: "0.3.0" }],
    ["0.3.0-rc.1", { latest: "0.2.2", next: "0.3.0-rc.2" }],
    ["0.3.0-rc.1", { latest: "0.3.0" }],
  ])("never moves a tag back: %s over %o", (version, tags) => {
    expect(() => chooseTag(version, tags)).toThrow("older than");
    // Asked for on purpose, it is published beside the tags.
    expect(chooseTag(version, tags, { historic: true })).toBe("backport");
  });

  it("keeps the normal tag when a historic publication is not behind", () => {
    expect(chooseTag("0.4.0", { latest: "0.3.0" }, { historic: true })).toBe(
      "latest",
    );
  });
});

describe("publication", () => {
  const packages = [
    pkg("cli", { "@causign/core": "workspace:*" }),
    pkg("core", { "@causign/protocol": "workspace:*" }),
    pkg("protocol"),
  ];
  const names = (pending) => pending.map(({ pkg: p }) => p.name);

  it("publishes dependencies before their consumers", async () => {
    const dir = await archives(packages);
    expect(
      names(await planPublication(packages, npm(), await digests(dir))),
    ).toEqual(["@causign/protocol", "@causign/core", "@causign/cli"]);
  });

  it("rejects dependency cycles", async () => {
    const cycle = [
      pkg("core", { "@causign/cli": "workspace:*" }),
      pkg("cli", { "@causign/core": "workspace:*" }),
    ];
    await expect(planPublication(cycle, npm(), new Map())).rejects.toThrow(
      "cycle",
    );
  });

  it("skips a version npm holds with the same content", async () => {
    const dir = await archives(packages);
    const integrity = await digests(dir);
    const registry = npm({
      "@causign/protocol": released(
        "0.3.0",
        undefined,
        integrity.get("@causign/protocol"),
      ),
    });
    expect(names(await planPublication(packages, registry, integrity))).toEqual(
      ["@causign/core", "@causign/cli"],
    );
  });

  it("refuses a version npm holds with other content", async () => {
    const dir = await archives(packages);
    const registry = npm({ "@causign/protocol": released("0.3.0") });
    await expect(
      planPublication(packages, registry, await digests(dir)),
    ).rejects.toThrow("differs");
  });

  it("publishes nothing when one tag would move back", async () => {
    const dir = await archives(packages);
    const published = [];
    await expect(
      publish({
        packages,
        dir,
        commit: sha,
        registry: npm({ "@causign/cli": released("0.4.0") }),
        upload: async (...args) => published.push(args),
      }),
    ).rejects.toThrow("older than");
    expect(published).toEqual([]);
  });

  it("resumes a publication that stopped halfway", async () => {
    const dir = await archives(packages);
    const integrity = await digests(dir);
    const registry = npm();
    const uploads = [];
    const upload = (fail) => async (archive, tag, p) => {
      if (p.name === fail) throw new Error("npm 500");
      uploads.push([p.name, tag, archive.endsWith(file(p))]);
      registry.state[p.name] = released(
        p.version,
        undefined,
        integrity.get(p.name),
      );
    };
    const run = (fail) =>
      publish({
        packages,
        dir,
        commit: sha,
        registry,
        upload: upload(fail),
      });
    await expect(run("@causign/core")).rejects.toThrow("npm 500");
    await run();
    await run();
    expect(uploads).toEqual([
      ["@causign/protocol", "latest", true],
      ["@causign/core", "latest", true],
      ["@causign/cli", "latest", true],
    ]);
  });
});

describe("registry", () => {
  const answering = (status, body) =>
    registryClient(async () => ({
      status,
      ok: status < 300,
      json: async () => body,
    }));
  const core = pkg("core");

  it("reads 404 as absent", async () => {
    expect(await answering(404).version(core)).toBeUndefined();
    expect(await answering(404).tags(core)).toEqual({});
  });

  it.each([429, 500, 503])("does not read HTTP %s as absent", async (code) => {
    await expect(answering(code).version(core)).rejects.toThrow(`${code}`);
    await expect(answering(code).tags(core)).rejects.toThrow(`${code}`);
  });

  it("does not read a network failure or a wrong answer as absent", async () => {
    const offline = registryClient(async () => {
      throw new Error("ECONNRESET");
    });
    await expect(offline.version(core)).rejects.toThrow("ECONNRESET");
    await expect(answering(200, {}).version(core)).rejects.toThrow("Invalid");
    await expect(answering(200, []).tags(core)).rejects.toThrow("Invalid");
  });

  it("returns the published integrity", async () => {
    const body = {
      name: core.name,
      version: core.version,
      dist: { integrity: "sha512-x" },
    };
    expect(await answering(200, body).version(core)).toBe("sha512-x");
  });
});

describe("artifact integrity", () => {
  const packages = [pkg("core"), pkg("cli")];
  const check = (dir, options) =>
    verifyArchives(dir, packages, { commit: sha, ...options });

  it("accepts what was packed", async () => {
    const dir = await archives(packages);
    await expect(check(dir)).resolves.toBeDefined();
  });

  it.each([
    ["a missing archive", (dir) => rm(join(dir, file(packages[0])))],
    [
      "an altered archive",
      (dir) => writeFile(join(dir, file(packages[0])), ""),
    ],
    ["an unexpected file", (dir) => writeFile(join(dir, "extra.tgz"), "")],
    ["a missing manifest", (dir) => rm(join(dir, "manifest.json"))],
  ])("blocks %s", async (_, damage) => {
    const dir = await archives(packages);
    await damage(dir);
    await expect(check(dir)).rejects.toThrow();
  });

  it("blocks another commit, version, package set or manifest", async () => {
    const dir = await archives(packages);
    await expect(check(dir, { commit: "b".repeat(40) })).rejects.toThrow(
      "commit",
    );
    await expect(
      verifyArchives(dir, [pkg("core")], { commit: sha }),
    ).rejects.toThrow();
    await expect(
      verifyArchives(
        dir,
        packages.map((p) => ({ ...p, version: "0.3.1" })),
        { commit: sha },
      ),
    ).rejects.toThrow("0.3.1");
    const manifest = await readFile(join(dir, "manifest.json"), "utf8");
    await writeFile(join(dir, "manifest.json"), manifest + " ");
    await expect(
      check(dir, {
        manifestSha256: await writeManifest(
          await archives(packages),
          packages,
          sha,
        ),
      }),
    ).rejects.toThrow("manifest");
  });
});

describe("authorization", () => {
  const env = { GITHUB_SHA: sha, GITHUB_REF: "refs/heads/main" };
  const packages = [pkg("core"), pkg("cli")];
  const request = { commit: sha, version: "0.3.0" };

  it("accepts the dispatched head of main and its version", () => {
    expect(() => authorize(env, request, packages)).not.toThrow();
  });

  it.each([
    ["another branch", { ...env, GITHUB_REF: "refs/heads/x" }, request, "main"],
    ["another commit", env, { ...request, commit: "b".repeat(40) }, "commit"],
    ["a short commit", env, { ...request, commit: "aaaaaaa" }, "commit"],
    ["another version", env, { ...request, version: "0.3.1" }, "0.3.1"],
    ["no version", env, { ...request, version: "" }, "version"],
  ])("refuses %s", (_, from, asked, message) => {
    expect(() => authorize(from, asked, packages)).toThrow(message);
  });

  it("publishes only with an identity token and the packed manifest's hash", () => {
    const token = { ACTIONS_ID_TOKEN_REQUEST_URL: "https://x" };
    expect(() => requireTrustedPublishing({})).toThrow("id-token: write");
    expect(() => requireTrustedPublishing(token)).toThrow("MANIFEST");
    expect(() =>
      requireTrustedPublishing({
        ...token,
        CAUSIGN_MANIFEST_SHA256: "f".repeat(64),
      }),
    ).not.toThrow();
  });
});
