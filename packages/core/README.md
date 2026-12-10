# @causign/core

The Causign runner: capability negotiation, process management, assertions and recorded evidence. Most projects use it through [`@causign/cli`](https://www.npmjs.com/package/@causign/cli).

Part of [Causign](https://github.com/sebamar88/Causign): behavioral contract testing for AI agents. Developer preview; keep all `@causign/*` packages at the same version.

Use it directly to run scenarios from your own code with `runScenario(definition, config, options)`. `config` names the agent processes and evaluators; `options.onPlan` and `options.onTrace` receive the recorded plan and trace.

Agents run as child processes and inherit the parent environment unless `inheritEnv` restricts it (0.3.0, not yet released). Process isolation is not a sandbox.

[Results and security](https://github.com/sebamar88/Causign/blob/main/docs/results-and-security.md) · [Scenarios and evaluators](https://github.com/sebamar88/Causign/blob/main/docs/scenarios.md)
