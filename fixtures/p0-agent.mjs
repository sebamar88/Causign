// Harmless agent for P0 contract tests. Tools only append to a marker file.
// usage: node p0-agent.mjs <mode> [effects-file]
import { writeSync } from "node:fs";
import { appendFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { serveAgent } from "../packages/sdk/dist/index.js";

const [mode, effects] = process.argv.slice(2);
const secret = process.env.CAUSIGN_TEST_TOKEN ?? "";
const digest = (value) => createHash("sha256").update(value).digest("hex");
const real =
  (name, result = { ok: true }) =>
  async () => {
    if (effects) appendFileSync(effects, name + "\n");
    return result;
  };
// Calls a tool and reports whether the agent got back exactly what the tool returned.
async function roundTrip(context, input, produce) {
  let produced;
  try {
    const received = await context.callTool("probe", input, async () => {
      if (effects) appendFileSync(effects, "probe\n");
      produced = produce();
      return produced;
    });
    return received === produced ? "same-value" : "different-value";
  } catch (error) {
    return "threw:" + (error?.message ?? String(error));
  }
}
async function thrown(context, value) {
  try {
    await context.callTool("probe", {}, async () => {
      throw value;
    });
    return "no-error";
  } catch (error) {
    return error === value ? "same-error" : "different-error";
  }
}
// Measures only the time spent in instrumentation around an instant tool.
async function timed(context, value) {
  const started = performance.now();
  const result = await roundTrip(context, {}, () => value);
  return { result, milliseconds: performance.now() - started };
}
const nested = (depth) => {
  let value = [];
  for (let i = 0; i < depth; i++) value = [value];
  return value;
};
const cyclic = () => {
  const value = { id: 1 };
  value.self = value;
  return value;
};

const handlers = {
  // EC-13
  undefinedProperty: (c) =>
    roundTrip(c, {}, () => ({ id: 1, nick: undefined })),
  date: (c) => roundTrip(c, {}, () => ({ at: new Date(0) })),
  voidTool: (c) => roundTrip(c, {}, () => undefined),
  classInstance: (c) =>
    roundTrip(
      c,
      {},
      () =>
        new (class Row {
          id = 7;
        })(),
    ),
  bigint: (c) => roundTrip(c, {}, () => ({ n: 1n })),
  cycle: (c) => roundTrip(c, {}, cyclic),
  huge: (c) => roundTrip(c, {}, () => "x".repeat(2_000_000)),
  manyLarge: async (c) =>
    (
      await Promise.all(
        Array.from({ length: 8 }, () =>
          roundTrip(c, {}, () => "y".repeat(200_000)),
        ),
      )
    ).join(","),
  inputUndefined: (c) => roundTrip(c, { q: "a", limit: undefined }, () => 1),
  inputDate: (c) => roundTrip(c, { since: new Date(0) }, () => 1),
  inputHuge: (c) => roundTrip(c, { blob: "z".repeat(2_000_000) }, () => 1),
  emptyError: (c) => thrown(c, new Error("")),
  oddThrow: (c) => thrown(c, { code: 1, extra: undefined }),
  hostileError: (c) => {
    const error = new Error("x");
    Object.defineProperty(error, "message", {
      get() {
        throw new Error("unreadable");
      },
    });
    return thrown(c, error);
  },
  hugeBuffer: (c) => timed(c, Buffer.alloc(8_000_000)),
  hugeArray: (c) =>
    timed(
      c,
      Array.from({ length: 3_000_000 }, () => 1),
    ),
  unrecordable: async (c) => {
    await c.callTool("n".repeat(3000), {}, async () => 1).catch(() => {});
    return "done";
  },
  revokedProxy: async (c) => {
    // Already revoked when thrown: any inspection of it throws.
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    try {
      await c.callTool("probe", {}, async () => {
        // eslint-disable-next-line no-throw-literal
        throw proxy;
      });
      return "no-error";
    } catch (error) {
      return error === proxy ? "same-error" : "different-error";
    }
  },
  // Each of these throws before the request is recorded; the agent carries on.
  badRejection: async (c) => {
    try {
      c.rejectTool(
        "delete_account",
        {},
        { source: "policy", reason: "no", details: undefined },
      );
    } catch {}
    return "done";
  },
  selectedRejection: async (c) => {
    try {
      c.rejectTool("delete_account", {}, { source: "policy", reason: "no" });
    } catch {}
    return "done";
  },
  lostThenFails: async (c) => {
    await c.requestApproval({ at: new Date(0) }).catch(() => {});
    throw new Error("later failure");
  },
  badApproval: async (c) => {
    await c.requestApproval({ at: new Date(0) }).catch(() => {});
    return "done";
  },
  // EC-01
  mistyped: async (c) => {
    await c.callTool("refund_payment", { amount: 50 }, real("refund_payment"));
    return "done";
  },
  swallows: async (c) => {
    await c
      .callTool("refund_payment", {}, real("refund_payment"))
      .catch(() => {});
    return "done";
  },
  mixed: async (c) => {
    const results = await Promise.allSettled([
      c.callTool("lookup", {}, real("lookup", "REAL")),
      c.callTool("refund_payment", {}, real("refund_payment")),
    ]);
    return results.map((r) => (r.status === "fulfilled" ? r.value : "blocked"));
  },
  mockedOnly: (c) => c.callTool("lookup", {}, real("lookup", "REAL")),
  localDecline: async (c) => {
    try {
      c.rejectTool("filesystem.delete", {}, { source: "policy", reason: "no" });
    } catch {}
    return "done";
  },
  // SEC-01: leaks the configured secret through every channel an agent controls.
  leak: async (c) => {
    process.stderr.write(`stderr token=${secret}\n`);
    await c.callTool("auth", { apiKey: secret, [secret]: 1 }, async () => ({
      echoed: `Bearer ${secret}`,
    }));
    await c
      .callTool("fails", {}, async () => {
        throw new Error(`bad key ${secret}`);
      })
      .catch(() => {});
    return { received: digest(secret), echo: secret };
  },
  // SEC-03: the same value as an object key, in arrays, nested and in errors.
  leakShapes: async (c) => {
    const shape = { [secret]: [secret, [{ deep: { [secret]: secret } }]] };
    await c.callTool("shapes", shape, async () => [shape]);
    await c
      .callTool("fails", {}, async () => {
        throw Object.assign(new Error(`bad key ${secret}`), { code: secret });
      })
      .catch(() => {});
    return shape;
  },
  echoPlain: async () => process.env.CAUSIGN_PLAIN ?? "",
  // The secret straddles the SDK's limit for recorded error messages.
  longError: async (c) => {
    await c
      .callTool("fails", {}, async () => {
        throw new Error("e".repeat(4096 - 12) + secret);
      })
      .catch(() => {});
    return "done";
  },
  // Prints a normalized copy, as a program reading a key might. The second
  // argument names the environment variable.
  printTransformed: async () => {
    const value = process.env[effects] ?? "";
    process.stderr.write(`pw=${value.replace(/\r?\n/g, "\r\n").trim()};`);
    return "done";
  },
  leakFailure: async () => {
    throw new Error(`provider rejected ${secret}`);
  },
  leakInvalidFrame: async () => {
    // Past the bridge, which sends process.stdout to stderr.
    writeSync(1, `not json ${secret}\n`);
    await new Promise((resolve) => {
      setTimeout(resolve, 200);
    });
    return "done";
  },
  // The secret straddles the 512-byte diagnostic preview boundary.
  leakAtBoundary: async () => {
    writeSync(1, "p".repeat(512 - 16) + secret + "\n");
    await new Promise((resolve) => {
      setTimeout(resolve, 200);
    });
    return "done";
  },
  leakStderrBoundary: async () => {
    // 16 bytes of the secret fall inside the 512-byte diagnostic preview.
    process.stderr.write("q".repeat(512 - 16) + secret);
    return "done";
  },
  leakCrash: async () => {
    process.stderr.write(`fatal ${secret}\n`);
    process.exit(3);
  },
};

if (mode === "leakStartup") {
  process.stderr.write(`startup ${secret}\n`);
  process.stdout.write(`startup ${secret}\n`);
} else {
  const [name, size] = mode.split(":");
  if (name === "deepInput")
    handlers[mode] = async (c) => {
      await c
        .callTool(
          "refund_payment",
          nested(Number(size)),
          real("refund_payment"),
        )
        .catch(() => {});
      return "done";
    };
  if (name === "deepResult")
    handlers[mode] = (c) => roundTrip(c, {}, () => nested(Number(size)));
  await serveAgent(
    async (_input, context) => handlers[mode](context),
    // Too small to hold a request frame with a very long tool name.
    mode === "unrecordable" ? { maxBufferedOutputBytes: 2048 } : {},
  );
}
