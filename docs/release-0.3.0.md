# Causign 0.3.0 (draft, not released)

The packages say `0.3.0`, but npm still has `0.2.2`. Merging into `main`
publishes nothing; the [publication](npm-publishing.md) is a separate,
authorized step.

## New

- `expect.tool(x).toHaveBeenApprovedBeforeExecution()`: every execution used its
  own prior approval.
- Model record and replay for `@causign/adapter-vercel`:
  `causign run --record-model file` and `--replay-model file`.
- `expectedProviderFailures`: test how an agent behaves during a provider failure.
- `agents.<name>.inheritEnv`: choose what an agent inherits.
- `config.redaction`: keep declared fields, values and token prefixes out of
  saved evidence.
- Plans and results record the build, adapter, fingerprints and models.
- `causign --version`.

[Results and security](results-and-security.md) describes each and its limits.

## Fixed

- A tool or approval requested after the run completed no longer passes.
- The late-request report is no longer dropped when the output buffer is full.
- On Linux and macOS, processes an agent leaves behind are terminated.
- Object keys that became equal after redaction no longer overwrite each other.
- The matchers after `.not` are typed.

- A recovered model failure stays visible as a `model-call-failed` diagnostic.
- `SIGTERM` and `SIGHUP` stop the runner and the agents it started.
- A declared provider failure that the agent lets escape is `FAIL`.
- Redaction rules in `RunOptions` add to those in the configuration.

## Replay is offline

While replaying, the agent process cannot open network connections, inside tools
too, and a model call through any model other than the instrumented one is
`ERROR`. Mock tools that need the network and turn off telemetry exporters.
[Model record and replay](results-and-security.md#model-record-and-replay) lists
what is not covered.

## Migrating from 0.2.x

Upgrade all `@causign/*` packages together.

| Change                                                          | What to do                                                   |
| --------------------------------------------------------------- | ------------------------------------------------------------ |
| A suite with every scenario skipped exits 2                     | Remove a `skipReason`, or pass `--allow-all-skipped`         |
| A run that went on asking for tools after completing is `ERROR` | Await all tool and approval work in the handler              |
| `AgentContext` requires `requestToolApproval`                   | Add it to hand-written implementations, such as test doubles |
| A misspelled matcher after `.not` no longer compiles            | Fix the spelling                                             |
| On Linux and macOS an agent runs in its own process group       | If you embed `@causign/core`, abort its `signal` on Ctrl+C   |
| Processes an agent leaves running are killed after the run      | Start long-lived services outside the agent                  |

Nothing else needs a change: `inheritEnv` and `redaction` are off until set.

## Compatibility

Run on Windows, Node 26.13.1, against the packages published as `0.2.2`.

| Runner | SDK and adapter | Scenario without new features | Record, replay, expected failure |
| ------ | --------------- | ----------------------------- | -------------------------------- |
| new    | new             | works                         | works                            |
| new    | 0.2.2           | works                         | `INCOMPATIBLE`, nothing runs     |
| 0.2.2  | new             | works                         | not available                    |

A scenario that uses a new field needs the new SDK to be written and the new
runner to run. New artifacts are readable by 0.3.0 or newer, not by 0.2.2; see
the [version rule](protocol-v1.md#version-rule).
