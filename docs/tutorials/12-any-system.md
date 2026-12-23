# Integrate any system

## Goal

Put a system of yours under test, whatever its language or framework, without changing what it does. The worked example is Python with no dependencies; the steps are the same elsewhere.

## Prerequisites

Node.js 22 or newer for Causign, and whatever your system needs. The example needs Python 3.

## Step 1: Choose the way in

Causign starts your agent as a process and exchanges messages with it. The piece that translates is the **adapter**.

| Your system                           | Way in                                               | What you can assert               |
| ------------------------------------- | ---------------------------------------------------- | --------------------------------- |
| Vercel AI SDK                         | [`createVercelHandler`](04-vercel-agent.md)          | Output, tools, mocks, model calls |
| Other JavaScript or TypeScript        | [`serveAgent`](03-typescript-agent.md)               | Output, tools, mocks, approvals   |
| Any other language                    | A small adapter in that language: **this page**      | What your adapter reports         |
| A service you can only call over HTTP | [A JavaScript wrapper](#a-service-you-can-only-call) | Output only                       |

Prefer a way in that runs inside your system. Causign can only judge what it is told: from outside, a tool call is invisible.

## Step 2: Find the two seams

1. **The entry point**: the function that takes a request and returns the answer.
2. **The place where every tool call passes**: a table of functions, a dispatcher, or the hooks or middleware of your framework.

If tools are called from many places, route them through one function first. Every effect you care about must pass through it.

`examples/python/app.py`, the system under test:

<!-- file: examples/python/app.py -->

```python
"""Your system. It knows nothing about Causign."""

ORDERS = {7: "shipped"}


def lookup_order(id):
    return ORDERS.get(id, "unknown")


def send_email(to, body):
    raise RuntimeError("this fixture sends no email")


def cancel_order(id):
    raise RuntimeError("this fixture cancels nothing")


TOOLS = {
    "order.lookup": lookup_order,
    "order.cancel": cancel_order,
    "email.send": send_email,
}


def handle(request, tools=TOOLS):
    """The entry point. A real agent would let a model choose the tools."""
    status = tools["order.lookup"](id=request["id"])
    answer = f"Order {request['id']} is {status}."
    try:
        tools["email.send"](to=request["email"], body=answer)
    except Exception:
        return {"answer": answer, "notified": False}
    return {"answer": answer, "notified": True}
```

Here the seams are `handle` and `TOOLS`. The adapter passes in wrapped tools; production keeps using the real ones.

## Step 3: Install and point Causign at the adapter

Install as in [Install Causign](01-install.md), in a folder next to your system. Causign itself needs a `package.json`; your system does not change.

```text
examples/python/
  app.py               your system
  causign_adapter.py   the adapter
  causign.config.ts    how to start it
  orders.causign.ts    what must be true
```

`examples/python/causign.config.ts`

<!-- file: examples/python/causign.config.ts -->

```ts
export default {
  schemaVersion: "1",
  agents: {
    orders: {
      // On Linux and macOS the executable is often called python3.
      command: process.env.CAUSIGN_PYTHON ?? "python",
      args: ["causign_adapter.py"],
    },
  },
  evaluators: {},
};
```

`command` is an executable, started without a shell. For a virtual environment, give the path of its Python.

## Step 4: Write the adapter

`examples/python/causign_adapter.py`

<!-- file: examples/python/causign_adapter.py -->

```python
"""Connects app.py to Causign. Standard library only.

One run per process, one tool call at a time.
"""

import json
import sys
from datetime import datetime, timezone
from itertools import count

import app

CAPABILITIES = [
    "observe.output",
    "observe.toolRequests",
    "observe.toolExecution",
    "observe.toolResults",
    "observe.toolRejections",
    "intercept.tools",
    "intercept.all",
    # Lets Causign refuse an assertion that forbids a misspelled tool.
    "declare.tools",
    *(f"tool:{name}" for name in app.TOOLS),
]

protocol_out = sys.stdout
message_ids = count(1)
operation_ids = count(1)


class ToolError(Exception):
    """A tool call that Causign blocked, or answered with a mocked error."""


def send(kind, payload, **ids):
    message = {
        "protocol": "causign/1",
        "id": f"python:{next(message_ids)}",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "type": kind,
        "payload": payload,
        **ids,
    }
    print(json.dumps(message, allow_nan=False), file=protocol_out, flush=True)
    return message["id"]


def receive():
    line = sys.stdin.readline()
    if not line:
        sys.exit("Causign closed the connection")
    return json.loads(line)


def observed(name, tool, start):
    """Wrap one tool: ask first, then run it, mock it or block it."""

    def call(**arguments):
        ids = {"runId": start["runId"], "operationId": f"{name}:{next(operation_ids)}"}
        options = start["payload"]
        intercepted = options.get("interceptAll", False) or any(
            mock["name"] == name for mock in options["interceptions"]
        )
        request = {"name": name, "input": arguments, "intercepted": intercepted}
        request_id = send("tool.requested", request, **ids)

        if intercepted:
            decision = receive()
            if decision.get("correlationId") != request_id:
                sys.exit(f"Expected a decision for {name}, got {decision['type']}")
            if decision["type"] == "tool.reject":
                send("tool.rejected", {"name": name, **decision["payload"]}, **ids)
                raise ToolError(decision["payload"]["reason"])
            if decision["type"] == "tool.mock":
                response = decision["payload"]["response"]
                if response["kind"] == "result":
                    result = {"name": name, "output": response["value"]}
                    send("tool.completed", {**result, "execution": "mock"}, **ids)
                    return response["value"]
                error = {"message": "Mocked error", "details": response["value"]}
                failure = {"name": name, "error": error, "execution": "mock"}
                send("tool.failed", failure, **ids)
                raise ToolError(json.dumps(response["value"]))
            # Only an explicit tool.proceed reaches the real tool.
            if decision["type"] != "tool.proceed":
                sys.exit(f"Unknown decision {decision['type']}")

        send("tool.started", {"name": name}, **ids)
        try:
            output = tool(**arguments)
        except Exception as error:
            failure = {"name": name, "error": {"message": repr(error)}}
            send("tool.failed", {**failure, "execution": "real"}, **ids)
            raise
        completed = {"name": name, "output": output, "execution": "real"}
        send("tool.completed", completed, **ids)
        return output

    return call


def run(start):
    ids = {"runId": start["runId"]}
    tools = {name: observed(name, tool, start) for name, tool in app.TOOLS.items()}
    try:
        output = app.handle(start["payload"]["input"], tools)
    except ConnectionError as error:
        # The model or a service was unreachable: ERROR, not the agent's fault.
        send("run.errored", {"error": {"message": repr(error)}}, **ids)
    except Exception as error:
        send("run.failed", {"error": {"message": repr(error)}}, **ids)
    else:
        send("run.completed", {"output": output}, **ids)


def main():
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout = sys.stderr  # stdout carries the protocol; print() must not reach it
    while True:
        message = receive()
        if message["type"] == "hello":
            ready = {
                "adapter": {"name": "orders-python", "version": "1.0.0"},
                "supportedVersions": ["causign/1"],
                "capabilities": CAPABILITIES,
            }
            send("adapter.ready", ready, correlationId=message["id"])
        elif message["type"] == "configure":
            send("adapter.configured", {}, correlationId=message["id"])
        elif message["type"] == "run.start":
            run_id = message["runId"]
            send("run.started", {}, runId=run_id, correlationId=message["id"])
            return run(message)
        else:
            sys.exit(f"Unexpected {message['type']}")


if __name__ == "__main__":
    main()
```

To port it, keep the order of the messages. Each one is a JSON object on one line.

| Causign sends                                | The adapter answers                                                    |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| `hello`                                      | `adapter.ready`, with its capabilities                                 |
| `configure`                                  | `adapter.configured`                                                   |
| `run.start`, with the input and the mocks    | `run.started`, then calls the entry point                              |
|                                              | `tool.requested`, **before** any effect                                |
| `tool.proceed`, `tool.mock` or `tool.reject` | Only for intercepted calls: run the tool, return the mock, or block it |
|                                              | `tool.started` when the real tool starts                               |
|                                              | `tool.completed`, `tool.failed` or `tool.rejected`                     |
|                                              | One of `run.completed`, `run.failed` or `run.errored`                  |

Four rules keep the results honest:

- **stdout is only for the protocol.** Redirect everything else to stderr, including the output of child processes.
- **Declare only the capabilities you implement.** A missing one makes a scenario `INCOMPATIBLE`; a false one can make it pass wrongly.
- **Report every tool call**, also the ones that fail or that your framework rejects. An assertion that something never happened relies on it.
- **Separate the agent's failures from the infrastructure's.** Send `run.failed` when the agent misbehaved and `run.errored` when the model or a service was unreachable.

You can start smaller: declare only `observe.output`, call the entry point without wrapping the tools, and assert on the output. Add tools once that passes. To observe tools without mocks, leave out both `intercept.` capabilities and send `intercepted: false`.

This adapter handles one tool call at a time. If your system runs tools concurrently, read stdin in one place and hand each decision to the call whose `tool.requested` ID matches its `correlationId`.

## Step 5: Write the contract

`examples/python/orders.causign.ts`

<!-- file: examples/python/orders.causign.ts -->

```ts
import { agentTest, expect } from "@causign/sdk";

const input = { id: 7, email: "ana@example.test" };
const answer = "Order 7 is shipped.";

export default [
  agentTest("reads the order, then sends one email", {
    agent: "orders",
    input,
    mocks: { "email.send": { result: { sent: true } } },
    // order.lookup only reads, so it runs for real.
    unmockedTools: "allow",
    assertions: [
      expect.sequence(["order.lookup", "email.send"]),
      expect
        .tool("order.lookup")
        .toHaveBeenCompleted({ input: { id: 7 }, times: 1 }),
      expect
        .tool("email.send")
        .toHaveBeenMocked({ input: { to: input.email, body: answer } }),
      expect.tool("order.cancel").not.toHaveBeenRequested(),
      expect.output().toEqual({ answer, notified: true }),
    ],
  }),
  agentTest("admits that the email failed", {
    agent: "orders",
    input,
    mocks: { "email.send": { error: { message: "mailbox unavailable" } } },
    unmockedTools: "allow",
    assertions: [expect.output().toEqual({ answer, notified: false })],
  }),
];
```

Start with the effects that would hurt: mock them, limit how often they happen, and forbid the ones that must never happen. [All matchers](../reference/scenarios.md).

## Step 6: Run

From a Causign checkout that has been [built](01-install.md#build-this-version):

```sh
cd examples/python
node ../../packages/cli/dist/bin.js run
```

If your Python is not called `python`, set `CAUSIGN_PYTHON` to its path. The published `0.3.0` and `0.2.2` also run this example: copy the folder into a project that has it [installed](01-install.md#install-the-published-release) and use `npx causign run`.

## Expected output

```text
PASS reads the order, then sends one email
  PASS assertion:1: expected tool.sequence …; observed 2 matching observation(s); Requests observed in the stated order.
  PASS assertion:2: expected tool.completed {"name":"order.lookup","input":{"id":7},…}; observed 1 matching observation(s); …
  PASS assertion:3: expected tool.mocked {"name":"email.send",…}; observed 1 matching observation(s); …
  PASS assertion:4: expected not tool.requested {"name":"order.cancel"}; observed No matching fact observed; …
  PASS assertion:5: expected output.equal …
PASS admits that the email failed
  PASS assertion:1: expected output.equal …
Exit code: 0
```

## Step 7: Check that it can fail

A test that has never failed proves little. Break the system on purpose, for example by calling `email.send` twice in `app.py`, and give the `email.send` assertion `times: 1`. The run must exit with 1. Then undo the change and [run it in CI](11-ci.md).

## A service you can only call

When you cannot run code inside the system, wrap the request in JavaScript:

```js
import { InfrastructureError, serveAgent } from "@causign/sdk";

await serveAgent(
  async (input, context) => {
    const response = await fetch(process.env.AGENT_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
      signal: context.signal,
    }).catch((error) => {
      throw new InfrastructureError("service-unreachable", String(error));
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  },
  { tools: [] },
);
```

Keep `tools: []`. The wrapper cannot see the service's tools, and with the empty list an assertion that a tool was never requested is an `ERROR` instead of a false pass. The service's effects are real: point it at a test environment.

## Common errors

| Message                              | Cause and fix                                                                                            |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `Frame is not JSON`                  | Something printed to stdout before the redirect, often an import. Print to stderr                        |
| `Disconnected during handshake`      | The adapter crashed at startup; run with `--verbose` to see its stderr                                   |
| `ENOENT`                             | `command` is not on the `PATH`; give the full path                                                       |
| `Missing capabilities: …`            | The scenario needs evidence the adapter does not declare. Implement it, or drop the assertion            |
| `The agent declares no tool named …` | The assertion forbids a tool that does not exist; fix the name                                           |
| `contract:unmocked-tool`             | Once a scenario has mocks, other tools are blocked. Add a mock or set `unmockedTools: "allow"`           |
| `execution-error: timeout`           | The run took longer than `timeoutMs` (30 seconds by default), or the adapter never sent its last message |

## What the evidence shows

The trace records what the adapter reported, in order. Causign checks that the messages are consistent, but it cannot detect a tool call that the adapter never mentions. That is why the wrapper belongs at the one place where every call passes.

## Next steps

[Protocol v1](../protocol-v1.md) · [Adapter conformance](../adapter-conformance.md) · [Mock tool executions](05-mock-tools.md)
