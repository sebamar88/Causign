# Requests made after a run has completed

Status: **approved by the owner on 2026-12-03.** Target: 0.3.0. Covers AUD-02 (EC-18).

## Intent

An agent that returns and then calls `callTool("delete_account")` gets `PASS` for
`not.toHaveBeenRequested`. The tool does not run, but the agent tried, and nothing
says so.

## Goals

- A run with such a late request is never `PASS`.
- No change for agent authors, and no new frame, field or capability.
- The report names the tool that was requested late.

## Non-goals

- Effects that do not go through the SDK.
- Waiting for background work, or a way to register it.
- Judging the late request with assertions. It only shows that the run's evidence
  was not the whole story.

## Approaches

| Approach                    | Trade-off                                            | Verdict    |
| --------------------------- | ---------------------------------------------------- | ---------- |
| A. Report the late request  | Automatic; sees only calls made while the agent runs | **chosen** |
| B. Tracked work (`track()`) | Waits for the work; a forgotten promise stays unseen | rejected   |
| C. Both                     | Covers more; two mechanisms to keep                  | rejected   |

A was chosen by the owner.

## Behavior

The SDK reports a request when its run ended with `run.completed` and the agent
then calls `callTool`, `requestApproval`, `requestToolApproval`, `rejectTool` or
`declineTool`.

- The call still throws as it does today. Nothing is executed, mocked or approved.
- The SDK sends one `tool.requested` or `approval.requested` frame for that run,
  after its terminal, and one line on stderr. Later attempts send nothing: one is
  enough.
- The frame carries the tool name. It does not carry the arguments.
- If the output can no longer be written, only the stderr line remains.

The frame breaks the protocol on purpose: a runner that reads past the terminal
already rejects any later frame of the run. That runner reports the diagnostic
`late-request`, naming the tool, in place of `Run is terminal`.

The result follows the existing rule for a violation: an assertion already broken
by recorded evidence stays `FAIL`, anything else is `ERROR`.

Runs that ended `failed`, `errored` or `cancelled` report nothing. They cannot
pass, and a late frame would turn an agent failure into `ERROR`.

## Compatibility

| Runner         | SDK   | Late request                      |
| -------------- | ----- | --------------------------------- |
| new            | new   | `ERROR`, `late-request`           |
| 0.2.2          | new   | `ERROR`, `protocol-violation`     |
| 0.2.1 or older | new   | unseen: that runner stops reading |
| new            | older | unseen: the older SDK drops it    |

Release notes must name the change: a run that passed while its agent kept
calling tools now ends `ERROR`.

## Limits that remain

- A call scheduled for after the termination grace period never happens, because
  the process is ended first. The run keeps its verdict, with the existing
  `lingering-process` diagnostic.
- An agent that exits as soon as `serveAgent` returns drops its pending work.
- Direct side effects in background work stay invisible.

## Tests

Failing tests first, end to end against a real child process: late `callTool`,
late approval requests, late `rejectTool` and `declineTool`, the tool not
running, many late calls giving one frame, a recorded violation staying `FAIL`, a
failed run staying `FAIL`, arguments with a secret not appearing anywhere, and an
agent without late work still passing.

`docs/results-and-security.md` replaces the EC-18 limit with the ones above.

## Left to the builder

Diagnostic and stderr wording, and how the runner recognizes the late frame.
