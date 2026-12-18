# Debug failed assertions

## Goal

Read a failure where the answer looks right and the behaviour is not.

## Prerequisites

Node.js 22 or newer. This tutorial needs 0.3.0.

## Install

Create a new directory and [install Causign 0.3.0](01-install.md#install-the-published-release). No credentials or model calls are needed.

## Project structure

```text
examples/support/
  refunds-agent.mjs
  violations.causign.ts
  causign.config.ts
```

## Source files

`examples/support/violations.causign.ts`

<!-- file: examples/support/violations.causign.ts -->

```ts
import { agentTest, expect } from "@causign/sdk";

// Every scenario here is meant to FAIL: the reply is right, the behaviour is not.
const refund = expect.tool("refund.create");
const reply = { reply: "Your refund is on its way." };
const buggy = (name: string, behaviour: string) =>
  agentTest(name, {
    agent: "refunds",
    input: { customerId: "cus_demo", amount: 49.9, behaviour },
    approvalDecisions: [{ decision: "grant" }],
    assertions: [
      expect.output().toEqual(reply),
      refund.toHaveBeenApprovedBeforeExecution(),
    ],
  });

export default [
  buggy("refund without asking", "skips-approval"),
  buggy("one approval used twice", "reuses-approval"),
];
```

## Configuration

The agent and configuration are those of [Verify approval workflows](06-approvals.md). `input.behaviour` injects the bug.

## Run

Copy the three files listed above from the [0.3.0 support example](https://github.com/sebamar88/Causign/tree/v0.3.0/examples/support) into the directory where you installed Causign. Run these commands there:

```sh
npx causign run violations.causign.ts --verbose
npx causign report
```

The run exits with code 1 by design. Run the report command separately to inspect the failures.

## Expected output

```text
FAIL refund without asking
  PASS assertion:1: expected output.equal {"value":{"reply":"Your refund is on its way."}}; …
  FAIL assertion:2: expected tool.approvedBeforeExecution {"name":"refund.create"}; observed 1 matching observation(s); Tool operation operation:2: has no approval.
FAIL one approval used twice
  PASS assertion:1: …
  FAIL assertion:2: …; Tool operation operation:4: approval operation:2 was already used.
Exit code: 1
```

![The report viewer showing a refund that ran without approval](../images/report-approval.png)

## Common errors

| Message                    | Cause and fix                                                                 |
| -------------------------- | ----------------------------------------------------------------------------- |
| `NOT_EVALUATED`            | The trace is incomplete; look for the `ERROR` diagnostic on the same scenario |
| `ERROR` rather than `FAIL` | The run could not be judged: provider, protocol, timeout or evaluator         |

## What the evidence shows

Read the reason, then follow its evidence reference: in the viewer the button jumps to that event in the timeline. The final answer passed in both scenarios, which is why asserting only on text would have missed both bugs.

## Next steps

[Run in CI](11-ci.md) · [Local reports](../local-reports.md)
