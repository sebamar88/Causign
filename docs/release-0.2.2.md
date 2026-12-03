# Causign 0.2.2

A correction release that closes cases where a run could pass without enough
evidence. All eight packages move to `0.2.2`; upgrade them together.

## Fixes

- The runner reads an agent's output until its process ends, so a tool reported
  after the run is still a violation.
- A replayed plan (`executePlan`) needs at least one assertion, and cannot assert
  the absence of a tool the agent does not declare.
- A secret written with the JSON escapes `\/` or `\uXXXX` in a line that is not a
  protocol message is redacted.
- A failed run reports the agent's error, redacted, as `agent-failure`.
- Bridge examples declare `tools`.

## Behavior changes

- An agent has one grace period (1 s) after its run to exit, instead of about
  two. Then it is terminated and `lingering-process` is reported.
- An exit with an error or a signal after the run is reported as `agent-exit`.
  Neither diagnostic changes the status.
- `console.log` stays redirected to stderr after `serveAgent` returns. An older
  SDK that prints after the run can turn into `ERROR` with this CLI.
- `times` without a minimum above zero or a maximum is rejected.

## Release process

Publication now runs the whole acceptance workflow first, including Node 22, and
publishes from a job that installs nothing.

## Not addressed

Approval assertions are not tied to a particular action, tool calls made after a
handler returns leave no evidence, and a suite whose scenarios are all skipped
exits with `0`. See the [audit](audit/v0.3.0/FINDINGS.md).
