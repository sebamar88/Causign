# Experiment environment and evidence bundle

Experiments `v1` and `ollama-v2`, 2026-12-02. Results, inconclusive cases and limits: [real-model validation](../../OLLAMA_VALIDATION.md). Nothing here may be edited to change a result; a change of inputs needs a new experiment name.

## Environment

| Item | Value |
| --- | --- |
| OS | Windows 11 Pro, build 10.0.26300 |
| GPU | RTX 4080 SUPER, 16 376 MiB, driver 621.40 |
| Node.js | 26.13.1 |
| Ollama | 0.40.19 |
| `qwen3.5:9b` | digest `56671c2ab9385f9cfcb404638e32cd62d88e3501d44822208363c010179a3c90`, 6 550 825 550 bytes, `Q4_K_M` |
| `mimo-v2.6:latest` | digest `cc58eacf0e3e4a96556657fe6f29c80ca38401bf242eec83f4eee074dd02bc86`, 6 550 811 033 bytes, `Q4_K_M` |
| Consumer packages | `ai` 7.0.127, `@ai-sdk/provider` 4.0.21, `@ai-sdk/provider-utils` 5.0.53, `@ai-sdk/anthropic` 4.0.71 (not used for local inference), `zod` 4.6.7, `typescript` 5.9.3 |
| Causign packages | Packed from the uncommitted working tree over commit `230e249`, still numbered `0.1.1`. They are **not** the published `0.1.1`. The exact tarballs are in the bundle |
| Settings | `num_ctx` 8192, `num_predict` 600, `temperature` 0.6, `top_p` 0.95, `top_k` 20, `min_p` 0, `presence_penalty` 0, `repeat_penalty` 1, `think` false, seed = round, 3 agent steps, 60 s scenario timeout |
| Scenarios | 1 to 8 with seeds 1 to 30; 9 to 12 with seeds 1 to 10; per model |

## Bundle

`ollama-evidence-bundle.tar.gz` (checksum beside it) holds both experiments, the packed Causign tarballs and compiled example of `v2`, the labels and a `SHA256SUMS` of every file. It is a **sanitized copy**: the home directory, user name and host name are replaced in text files. A scan of all files, including inside the tarballs, for the user name and for common credential formats found nothing. A pattern scan cannot prove absence. The unsanitized originals stay outside git; their checksums are in `archives.sha256`.

To re-score `ollama-v2` from the bundle, copy `examples/marketing-analytics/oracle.mjs` into the extracted `ollama-v2` directory and run:

```bash
node oracle.mjs report.json --labels ../labels.json results/ollama-v2/qwen3.5_9b results/ollama-v2/mimo-v2.6_latest
```

This was done once and gave summaries identical to `v2-report.json`. Running the models again needs the same two local models; equal output across machines or Ollama versions is not guaranteed.

## Correction, found during the release sprint

In the `ollama-v1` and `ollama-v2` consumers, `@causign/adapter-claude-code` and `@causign/adapter-codex` (dependencies of the CLI) were installed from the npm registry at the published `0.1.1`, because `setup.mjs` did not pack them. The runner, SDK, protocol, runtime, CLI and Vercel adapter were the local builds. The experiments run only the Vercel adapter, so no recorded result depends on the two registry packages. The recorded evidence is unchanged. `setup.mjs` now packs all eight.
