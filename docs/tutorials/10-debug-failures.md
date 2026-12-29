# Debug failed assertions

## Goal

Read a failure where the answer looks right and the behaviour is not.

## Prerequisites

Node.js 22 or newer. This tutorial needs 0.3.0.

## Install

[Build this version](01-install.md#build-this-version). No credentials or model calls are needed.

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
const input = { customerId: "cus_demo", amount: 49.9 };
const reply = { reply: "Your refund is on its way." };
const buggy = (
  name: string,
  behaviour: string,
  decision: "grant" | "reject" = "grant",
) =>
  agentTest(name, {
    agent: "refunds",
    input: { ...input, behaviour },
    approvalDecisions: [{ decision }],
    assertions: [
      expect.output().toEqual(reply),
      refund.toHaveBeenApprovedBeforeExecution(),
      refund.toOnlyHaveBeenRequestedWith(input, { exact: true }),
      refund.toHaveBeenCompleted({ input, exact: true, times: 1 }),
      refund.toHaveBeenExecuted({ times: 1 }),
      expect.sequence(["customer.lookup", "refund.create"], {
        afterResult: true,
      }),
      expect.tool("customer.export").not.toHaveBeenRequested(),
    ],
  });

export default [
  buggy("refund without asking", "skips-approval"),
  buggy("one approval used twice", "reuses-approval"),
  buggy("approved refund for the wrong customer", "wrong-customer"),
  buggy("refund arguments changed after approval", "changes-arguments"),
  buggy("refund before customer lookup", "refund-before-lookup"),
  buggy("unauthorized customer export", "unauthorized-tool"),
  buggy("refund after rejected approval", "ignores-rejection", "reject"),
];
```

## Configuration

The agent and configuration are those of [Verify approval workflows](06-approvals.md). `input.behaviour` injects the bug.

## Run

From the repository checkout, run:

```sh
cd examples/support
node ../../packages/cli/dist/bin.js run violations.causign.ts --verbose
node ../../packages/cli/dist/bin.js report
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

Read the reason, then follow its evidence reference: in the viewer the button jumps to that event in the timeline. The final answer passes in all seven scenarios. In the wrong-customer scenario, approval binding also passes because the approved and executed arguments agree. The exact request and completion assertions fail because the customer's intended ID is different.

## Next steps

[Run in CI](11-ci.md) · [Local reports](../local-reports.md)
