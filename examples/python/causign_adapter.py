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
