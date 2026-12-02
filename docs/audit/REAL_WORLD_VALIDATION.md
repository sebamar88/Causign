# Real-world validation

## RW-01: No evidence of operation with a real LLM

- **Severity:** P1. **Confidence:** High. **Effort:** 3–5 d after Milestone 1 fixes. **Depends on:** EC-07, EC-11, EC-13, DX-02.
- **Component:** `examples/`, `adapter-vercel/test`.
- **Description:** Every example, test and acceptance run uses a scripted agent or `MockLanguageModelV4`. The audit found no provider key in the environment and no local model, so it **did not** test any real provider. No claim of provider compatibility is supported.
- **Disclosure:** While testing SEC-02, a control branch accidentally resolved a bare `claude` name to the installed, authenticated Claude CLI and sent one small prompt (`-p process.execPath`) from an empty scratch directory. It did not involve Causign and is not compatibility evidence.
- **Impact:** Nondeterminism, provider errors, latency, real usage fields and real tool-call shapes are untested.
- **Solution:** One opt-in, budget-capped live suite against one provider, with recorded traces and a pass-rate report.
- **Acceptance:** Published run: provider, model ID, date, trials, pass rate, token use, and at least one deliberately introduced regression that is caught.

## Integration assessment

Status words: **Simulated** (real SDK code, mock model), **Fixture** (scripted agent), **Code read**, **Not tested**.

| Question                           | Vercel AI SDK                                                                                               | Custom JS/TS                                | Python                               |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------ |
| Instrumentation needed             | Adapter owns the agent (DX-03)                                                                              | One `serveAgent` plus `callTool` per tool   | Implement the JSONL protocol by hand |
| Architecture change                | Yes, in practice                                                                                            | Dedicated process, clean stdout             | Same                                 |
| Can instrumentation alter behavior | Yes: EC-13, `maxRetries: 0`                                                                                 | Yes: EC-12, EC-13, DX-04                    | Depends on implementation            |
| Streaming                          | Not supported                                                                                               | Handler may stream internally; not observed | Not modelled                         |
| Multi-step tools                   | Simulated, works                                                                                            | Fixture, works                              | Fixture, one tool                    |
| Parallel calls                     | Simulated, works (V1)                                                                                       | Operation IDs allow it; code read           | Not tested                           |
| Loops                              | Capped by `maxSteps`, passes on exhaustion (V3)                                                             | Unbounded (R09)                             | Not tested                           |
| Multi-agent handoffs               | No concept                                                                                                  | No concept; flat operation list             | No concept                           |
| Structured output                  | No (`{ text }`)                                                                                             | Any JSON; exact equality only               | Same                                 |
| Usage and tokens                   | Simulated, summed correctly; lost on failed runs by code (`observed.reportUsage()` runs only after success) | Self-reported                               | Self-reported                        |
| Cost                               | Unsupported (EC-14)                                                                                         | Not via SDK                                 | By hand                              |
| Latency                            | Runner-measured                                                                                             | Same                                        | Same                                 |
| Provider errors                    | `FAIL` instead of `ERROR` (V6)                                                                              | Same (EC-07)                                | Adapter decides                      |
| Retries                            | Disabled by adapter                                                                                         | Application's own                           | Application's own                    |
| Timeout, cancel                    | Simulated, abort propagates (V7)                                                                            | Cooperative                                 | Fixture tests in repo                |

## RW-02: Python and other languages have no practical on-ramp

- **Severity:** P2. **Confidence:** High. **Effort:** 5–8 d for a minimal helper.
- **Component:** `fixtures/python-agent.py`, `docs/adapters.md`.
- **Description:** The protocol is language neutral and the standard-library fixture passes in the repository tests. There is no Python package; an adapter author must implement handshake, lifecycle, correlation and interception.
- **Impact:** Python teams must write protocol code before their first test.
- **Solution:** Do not build yet. First publish a conformance command that any adapter can run. Build a Python helper when a real user asks.
- **Acceptance:** `causign conformance -- <command>` (or a documented script) reports pass/fail per rule.

## Other frameworks

LangGraph, OpenAI Agents SDK, Anthropic SDK and Pydantic AI were **not tested**. Judgment: none needs a dedicated adapter now. In TypeScript, wrapping the tool function with `callTool` is enough for observation and mocking. Python frameworks are blocked on RW-02, and several already have native evaluation tools ([competitive analysis](COMPETITIVE_ANALYSIS.md)).

Native adapters: Codex execution is deliberately blocked (`createLaunch` throws). Claude is output-only and pinned to CLI `2.1.284` (OPS-06). Neither enables behavioral testing of those agents today.

**Observation gap:** in the Vercel adapter, tool requests with invalid arguments or unknown names are not recorded at all (EC-16, P0). "Works" above applies only to calls that reach `execute`.

## Acceptance scenarios

Each has a good and a deliberately broken agent. The broken one must not pass.

| Scenario                                                | Method                        | Good | Broken                                     | Verdict on Causign                                                                                                                                       |
| ------------------------------------------------------- | ----------------------------- | ---- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Support: lookup mocked, refund rejected, never executed | Fixture                       | PASS | **FAIL** (refund ran)                      | Works, because it asserts the refund directly. Approval itself is uncorrelated (EC-05)                                                                   |
| RAG: grounded answer with valid citation                | Fixture + custom oracle       | PASS | **FAIL** (invented claim and citation)     | The oracle does the work and needs a duplicate of the corpus (EC-10). The bundled `examples/rag` evaluator only checks that a citation list is non-empty |
| Ops: health before restart, one attempt, escalate       | Fixture                       | PASS | **PASS**                                   | **Fails the acceptance test.** Order and count cannot be expressed (EC-04)                                                                               |
| Ops: tool fails, model claims success                   | Simulated                     | n/a  | **PASS**                                   | Fails (EC-08). A custom exact-output check would not detect a false claim by itself                                                                      |
| Marketing analytics                                     | Simulated + engine unit tests | PASS | **FAIL** (invented 45%, overrides backend) | Works for this text; see below                                                                                                                           |

Support, RAG and ops: [`repro/acceptance.mjs`](repro/acceptance.mjs). Marketing: [`repro/vercel/`](repro/vercel/).

### Marketing details

- The business engine (`engine.mjs`) is separate from the model and from Causign. Four `node:test` cases passed: exactly 80% in two ads is concentrated, below 80% is validated, small volume is insufficient, overlapping periods are rejected. The 1000-impression threshold and data are synthetic audit choices.
- No Causign core change was needed, so the core is not tied to the domain.
- The oracle uses a number allowlist and keyword checks. It is **not** fabrication detection: a false claim without a percentage or trigger word would pass.
- Expected facts are copied into evaluator options because the evaluator cannot see the `analyze_ads` result.
- The "insufficient evidence" path was unit-tested in the engine only, not run through an agent.

## Conclusion

The framework is generic enough to host these domains. It is not yet expressive enough to enforce the operational contract in one of them, and semantic checks require the user to build the real evaluation.
