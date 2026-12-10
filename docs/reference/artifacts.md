# Artifact reference

Each run writes a new folder below `.causign/results`.

| File           | Contents                                  | Schema                                                       |
| -------------- | ----------------------------------------- | ------------------------------------------------------------ |
| `results.json` | Results, diagnostics, exit code, manifest | [result](../../packages/protocol/schemas/result.schema.json) |
| `plan-N.json`  | What was going to happen                  | [plan](../../packages/protocol/schemas/plan.schema.json)     |
| `trace-N.json` | What the adapter reported, in order       | [trace](../../packages/protocol/schemas/trace.schema.json)   |

Use the manifest paths rather than guessing file names. Artifacts can hold prompts, arguments, outputs and logs.

## Verdicts

| Level          | Values                                                        |
| -------------- | ------------------------------------------------------------- |
| Assertion      | `PASS`, `FAIL`, `ERROR`, `NOT_EVALUATED`                      |
| Scenario       | `PASS`, `FAIL`, `ERROR`, `INCOMPATIBLE`, `SKIP`               |
| Agent terminal | `run.completed`, `run.failed`, `run.errored`, `run.cancelled` |

A completed agent can fail a scenario; a failed model call can leave it `ERROR`. [Status semantics](../results-and-security.md#status-semantics).

## Fingerprints (0.3.0)

Plans and results record in `metadata`:

| Key                     | Identifies                                        |
| ----------------------- | ------------------------------------------------- |
| `causign.version`       | The runner's version                              |
| `causign.build`         | The built `@causign/core` and `@causign/protocol` |
| `causign.adapter`       | Adapter name and version                          |
| `causign.scenario`      | The scenario                                      |
| `causign.configuration` | The agent entry and its evaluators                |
| `causign.models`        | Providers and models reported (results only)      |

Digests are SHA-256 of JSON with sorted keys, computed after redaction. The configuration holds paths, so it differs between checkouts. They identify inputs; they do not make a live model reproducible.

## Recording

**0.3.0**, written by `--record-model`:

```ts
interface Recording {
  schemaVersion: "1";
  causignVersion: string;
  scenarios: Record<string, { complete: boolean; calls: RecordedCall[] }>;
  integrity: string; // detects accidental edits; not a signature
}
```

Replay constraints:

- Vercel AI SDK adapter only (`control.modelReplay`).
- A call matches by position and a digest of model, provider, prompt, tools and settings. Any difference, an extra call or an unused response is `ERROR`.
- An incomplete recording, a redacted or file-bearing response, one over 256 KiB, or a stream that failed midway cannot be replayed. A scenario's recording must fit 768 KiB.
- The agent process is offline. Tools run; the ones that need the network must be mocked.
- No usage, cost or latency is measured.

[Everything the replay does and does not cover](../results-and-security.md#model-record-and-replay).
