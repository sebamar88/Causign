# Audit reproductions

Throwaway evidence scripts, not product tests. All "secrets" are fake. Tools only append to `effects.log`; `crashafter` exits its own process. No network or provider is used.

Copy this folder **outside** the repository so published packages are resolved, not workspace ones.

```sh
npm init -y
npm install @causign/cli@0.1.1 @causign/sdk@0.1.1
node repro.mjs        # R01-R17
node proto-run.mjs    # malformed streams, 40-scenario timing, hung evaluator
node acceptance.mjs   # support, RAG, operations with negative controls
node review.mjs       # R18-R22 (second review)
```

Vercel, in a second empty folder containing the files from `vercel/`:

```sh
npm init -y
npm install @causign/cli@0.1.1 @causign/sdk@0.1.1 @causign/adapter-vercel@0.1.1 ai@7.0.127 zod
node --test engine.test.mjs
node vrun.mjs         # V1-V8, simulated model
node review.mjs       # V9-V10, simulated model
```

Notes:

- `repro.mjs` labels describe the attack. Read the status after `=>`.
- R17 (process exit 7 after a valid terminal) returns `PASS`. This is recorded behavior, not filed as a finding: the terminal was valid.
- `lateAfterGrace` in `proto-run.mjs` shows a limit: the runner terminates the process before the late event can be sent, so anything after that point is unobservable (see EC-18).
- SEC-01 and SEC-02 steps are written out in [`../SECURITY_REVIEW.md`](../SECURITY_REVIEW.md). Developer-experience checks are described in [`../DEVELOPER_EXPERIENCE.md`](../DEVELOPER_EXPERIENCE.md).
