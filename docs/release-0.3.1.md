# Causign 0.3.1

All eight packages move to `0.3.1`; upgrade them together. Existing scenarios
need no changes.

## New

`expect.sequence` can wait for results:

```ts
expect.sequence(["lookup", "refund"], { afterResult: true });
```

Without the option, `sequence` compares only the order of requests, so two calls
made in the same model turn pass although the second could not use the result of
the first. With it, each step must be requested after the previous one returned
successfully, from the real tool or a mock. Failed and rejected calls do not
count, and the last step only has to be requested.

The option also requires `observe.toolResults`. An adapter without it reports
`INCOMPATIBLE`.

It proves that the result was available, not that the agent used it. See
[arguments and counts](scenarios.md#arguments-and-counts).

## Compatibility

- Verdicts of scenarios without `afterResult` do not change.
- 0.3.0 rejects a scenario or plan that uses `afterResult`.
