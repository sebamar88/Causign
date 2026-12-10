# Configuration reference

`causign.config.ts` exports one object. Importing it runs its code.

```ts
export default {
  schemaVersion: "1",
  agents: {
    support: { command: process.execPath, args: ["agent.mjs"] },
  },
  evaluators: {},
};
```

| Property        | Type                | Required | Meaning                             |
| --------------- | ------------------- | -------- | ----------------------------------- |
| `schemaVersion` | `"1"`               | yes      |                                     |
| `agents`        | record of agent     | yes      | Named by `scenario.agent`           |
| `evaluators`    | record of evaluator | yes      | Named by `toSatisfy({ evaluator })` |
| `redaction`     | rules               | no       | **0.3.0**                           |
| `metadata`      | JSON object         | no       | Carried into artifacts              |

## Agent

| Property     | Type                | Default                    | Meaning                                                    |
| ------------ | ------------------- | -------------------------- | ---------------------------------------------------------- |
| `command`    | string              | required                   | Executable, started without a shell                        |
| `args`       | string[]            | required                   | Arguments                                                  |
| `cwd`        | string              | the configuration's folder | Relative paths resolve from that folder                    |
| `env`        | record of string    | none                       | Added to the environment; values are redacted in artifacts |
| `inheritEnv` | `"all"` or string[] | `"all"`                    | **0.3.0**                                                  |
| `metadata`   | JSON object         | none                       |                                                            |

The process must speak [`causign/1`](../protocol-v1.md) on stdin and stdout.

## Environment inheritance

With `"all"` the agent receives the runner's whole environment. With a list it receives a base set, the listed names and `env`. `[]` passes the base set only.

| Platform                    | Base set                                                                                                                                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Windows (names ignore case) | `PATH` `PATHEXT` `SYSTEMROOT` `WINDIR` `SYSTEMDRIVE` `COMSPEC` `TEMP` `TMP` `USERPROFILE` `USERNAME` `USERDOMAIN` `LOGONSERVER` `HOMEDRIVE` `HOMEPATH` `APPDATA` `LOCALAPPDATA` `PROGRAMDATA` `PROGRAMFILES` |
| Linux, macOS                | `PATH` `HOME` `USER` `LOGNAME` `TMPDIR` `LANG` `LC_ALL` `LC_CTYPE` `TZ`                                                                                                                                      |

It limits what the process is handed. It is not a sandbox.

## Evaluator

| Property            | Type             | Meaning                                                                       |
| ------------------- | ---------------- | ----------------------------------------------------------------------------- |
| `module`            | string, required | Exports `createEvaluator(options)` returning `{ evaluate(output, criteria) }` |
| `options`           | JSON             | Passed to the factory                                                         |
| `provider`, `model` | string           | Recorded as evidence                                                          |
| `metadata`          | JSON object      |                                                                               |

`evaluate` returns `{ status: "PASS" | "FAIL" | "ERROR", explanation, score? }`. A throw or a malformed verdict is `ERROR`. See [`examples/rag/evaluator.mjs`](../../examples/rag/evaluator.mjs).

## Redaction

| Rule                 | Removes                               | Minimum length |
| -------------------- | ------------------------------------- | -------------- |
| `env: string[]`      | Values of these environment variables |                |
| `fields: string[]`   | Text under these keys, at any depth   |                |
| `values: string[]`   | These literal values                  | 4              |
| `prefixes: string[]` | Tokens that start like this           | 2              |

Environment values that look like credentials are redacted without any rule. [What redaction cannot do](../results-and-security.md#redaction-rules).
