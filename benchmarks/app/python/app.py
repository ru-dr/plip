"""Dummy checkout service on Starlette + uvicorn (one worker, uvloop, httptools).

Usage: PORT=8080 python app.py <none|logging|structlog|loguru>
Every request binds its trace id on a child logger and logs one line with six
fields; every 50th request also logs an error with a fresh traceback.
"""
import itertools
import json
import logging
import os
import sys
import time

import uvicorn
from starlette.applications import Starlette
from starlette.responses import Response
from starlette.routing import Route

logger_name = sys.argv[1]


def make_child_factory(name):
    if name == "none":
        return None
    if name == "logging":
        from pythonjsonlogger.json import JsonFormatter

        handler = logging.StreamHandler(sys.stdout)
        handler.setFormatter(JsonFormatter("{levelname}{message}", style="{", timestamp=True))
        root = logging.getLogger("checkout")
        root.addHandler(handler)
        root.setLevel(logging.INFO)
        root.propagate = False

        def child(trace):
            a = logging.LoggerAdapter(root, {"service": "checkout", "traceId": trace}, merge_extra=True)
            return (lambda msg, f: a.info(msg, extra=f)), (lambda msg, e: a.error(msg, exc_info=e))
        return child
    if name == "structlog":
        import structlog

        structlog.configure(
            processors=[
                structlog.processors.add_log_level,
                structlog.processors.TimeStamper(fmt="iso", utc=True),
                structlog.processors.format_exc_info,
                structlog.processors.JSONRenderer(),
            ],
            wrapper_class=structlog.make_filtering_bound_logger(logging.INFO),
            logger_factory=structlog.WriteLoggerFactory(file=sys.stdout),
            cache_logger_on_first_use=True,
        )
        root = structlog.get_logger()

        def child(trace):
            b = root.bind(service="checkout", traceId=trace)
            return (lambda msg, f: b.info(msg, **f)), (lambda msg, e: b.error(msg, exc_info=e))
        return child
    if name == "loguru":
        from loguru import logger as root

        root.remove()
        root.add(sys.stdout, serialize=True, level="INFO")

        def child(trace):
            b = root.bind(service="checkout", traceId=trace)
            return (lambda msg, f: b.bind(**f).info(msg)), (lambda msg, e: b.opt(exception=e).error(msg))
        return child
    raise SystemExit(f"unknown logger {name}")


child_for = make_child_factory(logger_name)
counter = itertools.count(1)


async def checkout(request):
    start = time.perf_counter_ns()
    n = next(counter)
    user_id = int(request.query_params.get("user", 0))
    items = []
    total = 0.0
    for i in range(5):
        price = 9.99 + i
        items.append({"sku": f"sku-{(user_id * 7 + i) % 1000}", "qty": i + 1, "price": price})
        total += price * (i + 1)
    body = json.dumps(
        {"orderId": f"ord-{n}", "userId": user_id, "items": items, "total": round(total, 2), "currency": "USD"},
        separators=(",", ":"),
    )
    if child_for:
        info, error = child_for(f"tr-{n}")
        if n % 50 == 0:
            try:
                raise ValueError("card declined")
            except ValueError as e:
                error("payment retry", e)
        info("request handled", {"method": request.method, "path": "/checkout", "status": 200,
                                 "durationMs": (time.perf_counter_ns() - start) / 1e6, "userId": user_id, "items": 5})
    return Response(body, media_type="application/json")


app = Starlette(routes=[Route("/checkout", checkout)])

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ["PORT"]), access_log=False, log_level="warning",
                loop="uvloop", http="httptools")
