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
