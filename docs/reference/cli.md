# CLI reference

```text
causign --version                                   (0.3.0)
causign init
causign inspect [files/globs] [--config path]
causign run [files/globs] [--config path] [--verbose] [--output-dir path] [--open]
            [--allow-all-skipped] [--record-model file | --replay-model file]
causign report [--output-dir path] [--port number] [--no-open]
causign discover --path root [--discoverer id] [--plugins manifest.json] [--json]
causign discover --source id --plugins manifest.json [--json]
```

| Command    | Does                                                                                            | Runs your code               |
| ---------- | ----------------------------------------------------------------------------------------------- | ---------------------------- |
| `init`     | Writes `causign.config.ts`, `sample.causign.ts`, `sample-agent.mjs`; refuses to overwrite       | no                           |
| `inspect`  | Loads, validates and prints definitions                                                         | imports config and scenarios |
| `run`      | Starts one agent process per scenario and judges it                                             | yes                          |
| `report`   | Serves saved results on `127.0.0.1` until Ctrl+C                                                | no                           |
| `discover` | Lists agent candidates in source files or a configured service ([guide](../agent-discovery.md)) | plugins only                 |

| Flag                  | Default                                   | Meaning                                                |
| --------------------- | ----------------------------------------- | ------------------------------------------------------ |
| `--config path`       | `causign.config.ts` in the current folder | The configuration file                                 |
| `--output-dir path`   | `.causign/results`                        | Where artifacts are written or read                    |
| `--verbose`           | off                                       | Print expected, observed, evidence and captured stderr |
| `--open`              | off                                       | Open the report after the run                          |
| `--allow-all-skipped` | off                                       | Exit 0 when every scenario is skipped (**0.3.0**)      |
| `--record-model file` |                                           | Save model responses (**0.3.0**)                       |
| `--replay-model file` |                                           | Answer model calls from a recording (**0.3.0**)        |
| `--port number`       | any free port                             | Report viewer port                                     |
| `--no-open`           |                                           | Do not open a browser                                  |

Without files or globs, `run` and `inspect` discover `**/*.causign.ts` below the configuration's folder. Dependencies, build output, coverage, Git and Causign artifacts are excluded and symlinks are not followed.

## Exit codes

| Code | Suite result                                                    |
| ---- | --------------------------------------------------------------- |
| 0    | `PASS`, with any `SKIP` beside it                               |
| 1    | `FAIL`                                                          |
| 2    | `ERROR`, no scenarios, a bad option, or (**0.3.0**) all skipped |
| 3    | `INCOMPATIBLE`                                                  |
| 130  | Interrupted                                                     |

Precedence: `ERROR`, then `INCOMPATIBLE`, then `FAIL`, then `PASS`.
