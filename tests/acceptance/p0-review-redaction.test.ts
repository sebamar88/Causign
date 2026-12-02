// Second security review: the data-field allowlist must not miss a channel.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { openProcess } from "../../packages/core/dist/index.js";
import { redactTrace } from "../../packages/core/dist/redact.js";
import { expect as contract } from "../../packages/sdk/dist/index.js";
import { run } from "./p0-helpers.js";

const SECRET = "sk-FAKE-mockvalue-424242";
const env = { CAUSIGN_TEST_TOKEN: SECRET };

describe("SEC-01 re-review findings", () => {
  it.each([
    ["result", { result: { token: SECRET } }],
    ["error", { error: { message: `bad ${SECRET}` } }],
  ])("redacts the tool.mock %s sent to the agent", async (_kind, mock) => {
    const s = await run(
      "p0-agent",
      "mockedOnly",
      {
        mocks: { lookup: mock },
        assertions: [contract.tool("lookup").toHaveBeenRequested()],
      },
      env,
    );
    expect(s.events("tool.mock")).toHaveLength(1);
    expect(JSON.stringify([s.trace, s.plan, s.result])).not.toContain(SECRET);
  });

  // Walks the protocol schema, so that a new data field cannot be forgotten.
  it("leaves no schema string field unredacted except protocol vocabulary", () => {
    const schema = JSON.parse(
      readFileSync(
        resolve("packages/protocol/schemas/protocol.schema.json"),
        "utf8",
      ),
    );
    // Identifiers, enumerations and negotiation vocabulary are never rewritten.
    const vocabulary = new Set([
      "type",
      "kind",
      "name",
      "execution",
      "source",
      "decision",
      "role",
      "protocol",
      "supportedVersions",
      "capabilities",
      "adapter",
    ]);
    const load = (file: string) =>
      JSON.parse(
        readFileSync(resolve("packages/protocol/schemas", file), "utf8"),
      );
    // A "#/..." reference is relative to the file that contains it.
    const follow = (ref: string, root: any) => {
      const [file, pointer] = ref.split("#/definitions/");
      const target = file ? load(file.split("/").at(-1)!) : root;
      return { node: target.definitions[pointer], root: target };
    };
    // Builds a value with the secret in every free string position.
    const sample = (node: any, key: string, root: any = schema): unknown => {
      // Secret as a key, as a string in an array and in a nested array.
      if (node.$ref?.endsWith("/JsonValue"))
        return { nested: SECRET, [SECRET]: [SECRET, [SECRET]] };
      if (node.$ref) {
        const next = follow(node.$ref, root);
        return sample(next.node, key, next.root);
      }
      if (node.const !== undefined) return node.const;
      if (node.enum) return node.enum[0];
      const options = node.oneOf ?? node.anyOf;
      if (options) return sample(options[0], key, root);
      if (node.type === "string") return vocabulary.has(key) ? "x" : SECRET;
      if (node.type === "array") return [sample(node.items, key, root)];
      if (node.type === "object")
        return {
          // Open objects such as metadata have no declared properties.
          ...(typeof node.additionalProperties === "object"
            ? { extra: sample(node.additionalProperties, "extra", root) }
            : {}),
          ...Object.fromEntries(
            Object.entries(node.properties ?? {}).map(([name, child]) => [
              name,
              vocabulary.has(name) && (child as any).type === "string"
                ? "x"
                : sample(child, name, root),
            ]),
          ),
        };
      return node.type === "boolean" ? true : 1;
    };
    const payloads = Object.entries<any>(schema.definitions)
      .filter(([, node]) => node.properties?.payload && node.properties?.type)
      // The handshake reply is validated but never written to a trace.
      .filter(([title]) => title !== "AdapterReady")
      .map(([title, node]) => ({
        title,
        message: {
          type: node.properties.type.const,
          payload: sample(node.properties.payload, "payload"),
        },
      }));
    // All 26 protocol messages except the handshake reply.
    expect(payloads).toHaveLength(25);
    const leaks = payloads.filter(({ message }) =>
      JSON.stringify(
        redactTrace({ events: [{ message }] } as never, [SECRET]),
      ).includes(SECRET),
    );
    expect(leaks.map((leak) => leak.title)).toEqual([]);
  });

  it("does not expose values when a connection is serialized or logged", async () => {
    const connection = openProcess({
      command: process.execPath,
      args: ["-e", ""],
      env,
    });
    expect(connection.secrets).toContain(SECRET);
    expect(Object.keys(connection)).not.toContain("secrets");
    expect(JSON.stringify({ ...connection })).not.toContain(SECRET);
    await connection.close();
  });
});
