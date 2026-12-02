# Independent audit and v0.3.0 readiness: executive summary

2026-12-02. Baseline: `main` at `665ff19`, all packages `0.2.1` on npm and in the repository. Build, lint, generated check, 654 tests (1 skipped) and packed acceptance passed locally. The acceptance run on GitHub for this commit **failed** because the macOS job was cancelled.

## Can developers trust a `PASS`?

**Conditionally.** For an agent that uses the SDK or Vercel adapter, run through the CLI, a `PASS` on tool, argument, count, order and output assertions held up against detached promises, cancellation, concurrency and malformed frames. It means that and no more when:

- every effect goes through instrumented code, and nothing happens after the handler returns;
- the adapter reports honestly (Causign checks consistency, not truth);
- the adapter declares its tools, or a misspelled forbidden tool passes;
- no approval assertion is read as saying _what_ was approved.

It can be wrong when a plan is replayed with `executePlan` (V3-01), or when an adapter keeps reporting after the grace period (V3-02).

## Release readiness

`0.2.1` need not be withdrawn. Do not publish another version before publication is gated on acceptance of the exact commit. v0.3.0 is not ready to start releasing.

## Confirmed blockers

| ID     | Severity | Finding                                                            |
| ------ | -------- | ------------------------------------------------------------------ |
| AUD-09 | P1       | Publication does not require green acceptance; `0.2.1` went out so |
| V3-02  | P1       | Late evidence is discarded and the run passes                      |
| V3-01  | P1       | Replay skips rules that make a `PASS` meaningful                   |
| AUD-01 | P1       | Approvals are not tied to actions (documented, but central)        |

No P0. Sixteen P2 items and a group of P3 items are in [FINDINGS.md](FINDINGS.md).

## Previous hypotheses that did not hold as stated

- **AUD-01 and AUD-02 as P0:** neither breaks a documented guarantee. Late calls do not bypass interception; unawaited started tools give `ERROR`.
- **AUD-03:** incompatible suites exit 3. Only all-skipped suites exit 0.
- **AUD-07:** the advisories do not ship in Causign packages.
- **AUD-08:** the behavior is a documented choice, with a real cost.

## Strengths

One strict protocol state machine on both sides; three-valued evaluation; recorded violations survive later failures; the Vercel adapter refuses what it cannot observe; clean one-way dependencies; clean published tarballs with provenance; no stored npm token; a hardened local report server.

## Main weaknesses

The edges of a run, more than the middle: what happens after the terminal, on replay, and between acceptance and publication. Then the gap between "approval was granted" and "this action was approved".

## Recommended order

Release gate, then the 0.2.2 correctness patch (V3-02, V3-01, V3-04, V3-03, V3-05), then version rules and approval binding for 0.3.0. Details in [ROADMAP.md](ROADMAP.md).

## Independent review

Five reviewers (architecture, adversarial testing, security, developer experience, release engineering) inspected the repository separately, without the list of external hypotheses or each other's conclusions, and were told to set earlier audits aside. Their assigned scopes did name the areas to examine, so some anchoring remains. They share the coordinator's model family, so their independence is limited. A Codex reviewer then challenged seven major claims. **Its local shell was blocked, so it reviewed the committed source on GitHub and ran nothing.** It upheld five (V3-01, V3-02, AUD-01, V3-03, V3-04), downgraded two (AUD-09 argued as P2, rejected; the late-call finding to P2, adopted), and corrected a proposed fix for V3-02 that would have broken every SDK run.

One correction in the other direction: Codex suggested a tool rename would already fail replay through the capability comparison. The reproduction shows it does not, because tool names are removed from negotiated capabilities.

## Limits of this audit

- Local runs on Windows with Node 26 only. No Node 22 suite run, no local Linux or macOS run.
- No hosted model calls and no live model behavior.
- Survival of detached grandchild processes was not run by the coordinator: the permission classifier refused the command, and the case was dropped. A reviewer's result is reported as such.
- POSIX process-tree behavior, the native Claude Code and Codex adapters and the report viewer's design were not examined in depth.
- No mutation or property-based testing, and no performance work.
- Items marked "reviewer" or "code" in the findings were not re-run by the coordinator.

No production code, version, tag, commit or publication was changed. The only repository additions are the files in this directory.
