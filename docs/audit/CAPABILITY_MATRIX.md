# Capability matrix

**V** verified by execution in this audit (including existing automated tests). **I** implemented, only code-read. **P** partial. **X** experimental. **D** documented only. **M** missing. **O** should stay out of scope.

"V" means it behaved as described in what was exercised, not that it is production ready.

| Capability                                               | State                   | Notes                                                       |
| -------------------------------------------------------- | ----------------------- | ----------------------------------------------------------- |
| npm install, starter, exit 0                             | V                       | pnpm first install fails (DX-08)                            |
| Scenario discovery, duplicate detection                  | V                       |                                                             |
| Schema validation of scenarios, config, protocol         | V                       | Poor messages (DX-10)                                       |
| Capability negotiation, `INCOMPATIBLE`                   | V                       |                                                             |
| Protocol lifecycle validation                            | V                       | Strongest area                                              |
| Process limits, timeouts                                 | V                       | Existing tests; POSIX cleanup not run here                  |
| Distinct exit codes                                      | V / P                   | Infra versus behavior wrong (EC-07)                         |
| Tool requested / executed / completed / mocked / blocked | V / P                   | Name only                                                   |
| `tool.blocked` driven by a scenario                      | M                       | Only agent-reported rejection                               |
| Static mocks                                             | V / P                   | Fail open (EC-01), error payload and matcher (EC-12, EC-17) |
| Approval observe and decide                              | V / P                   | Uncorrelated (EC-05)                                        |
| Negative assertions, incomplete-trace rule               | V / P                   | EC-03                                                       |
| Argument, count, order, tool-failure assertions          | M                       | EC-04, EC-08                                                |
| Final output exact equality                              | V                       |                                                             |
| Partial, schema, tolerance, composition                  | M                       |                                                             |
| Custom evaluator hook                                    | V / P                   | No context or timeout                                       |
| Built-in judge, groundedness, citations                  | M                       | Prefer integration over building                            |
| Evaluator score threshold, calibration                   | M                       |                                                             |
| Latency assertion                                        | V                       | Existing tests only                                         |
| Cost assertion                                           | P                       | No shipped adapter supports it                              |
| Token assertion                                          | M                       |                                                             |
| Repeat, pass rate                                        | M                       | EC-11                                                       |
| Baseline comparison, model or prompt versioning          | M                       | Defer                                                       |
| JS/TS bridge                                             | V                       |                                                             |
| Vercel adapter                                           | V (simulated) / P       | Exact `ai@7.0.127`; hides rejected tool requests (EC-16)    |
| Real provider operation                                  | **Unverified**          | RW-01                                                       |
| Streaming                                                | M                       |                                                             |
| Multi-agent handoffs                                     | M                       | Defer                                                       |
| Python via raw protocol                                  | V (fixture)             | No helper                                                   |
| Artifacts: plan, trace, results                          | V                       | Leaks env (SEC-01)                                          |
| Redaction, retention                                     | M                       |                                                             |
| Local report viewer                                      | V (automated tests) / P | Browser not exercised                                       |
| JUnit or machine stdout                                  | M                       | `results.json` exists                                       |
| Parallel execution                                       | M                       | OPS-02                                                      |
| Discovery and plugins                                    | X                       |                                                             |
| Claude Code adapter                                      | X                       | Output only                                                 |
| Codex adapter                                            | X                       | Execution blocked                                           |
| Sandbox, process isolation as security                   | O                       | Never claim it                                              |
| Hosted dashboard, tracing or observability backend       | O                       |                                                             |
| Prompt-injection attack catalogue                        | O                       |                                                             |
| Model pricing table                                      | O                       |                                                             |
| Model-call interception or replay                        | O (for now)             |                                                             |
| Business-domain assertions in core                       | O                       | Belong in evaluators                                        |
