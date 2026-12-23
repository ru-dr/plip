"""Usage: python bench.py <logger> <scenario> <n> <warmup>

Logs go to stdout; elapsed and CPU nanoseconds for the timed part go to $BENCH_RESULT.
"""
import logging
import os
import sys
import time

logger_name, scenario, n, warmup = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])

FIELDS = {"method": "GET", "path": "/api/users/42", "status": 200, "durationMs": 12.5, "userId": 42, "cached": False}
BOUND = {"service": "checkout", "traceId": "req-7f3a9c"}

try:
    raise ValueError("card declined")
except ValueError as e:  # a real traceback, raised once
    ERR = e


def make_stdlib():
    from pythonjsonlogger.json import JsonFormatter

    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter("{levelname}{message}", style="{", timestamp=True))
    log = logging.getLogger("bench")
    log.addHandler(handler)
    log.setLevel(logging.INFO)
    log.propagate = False
    child = logging.LoggerAdapter(log, BOUND, merge_extra=True)
    return {
        "static": lambda: log.info("request handled"),
        "fields": lambda: log.info("request handled", extra=FIELDS),
        "child": lambda: child.info("cart updated", extra={"items": 3}),
        "error": lambda: log.error("payment failed", exc_info=ERR),
        "disabled": lambda: log.debug("cache lookup", extra={"key": "user:42", "hit": True}),
    }


def make_structlog():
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
    log = structlog.get_logger()
    child = log.bind(**BOUND)
    return {
        "static": lambda: log.info("request handled"),
        "fields": lambda: log.info("request handled", **FIELDS),
        "child": lambda: child.info("cart updated", items=3),
        "error": lambda: log.error("payment failed", exc_info=ERR),
        "disabled": lambda: log.debug("cache lookup", key="user:42", hit=True),
    }


def make_loguru():
    from loguru import logger as log

    log.remove()
    log.add(sys.stdout, serialize=True, level="INFO")
    child = log.bind(**BOUND)
    return {
        "static": lambda: log.info("request handled"),
        "fields": lambda: log.bind(**FIELDS).info("request handled"),
        "child": lambda: child.bind(items=3).info("cart updated"),
        "error": lambda: log.opt(exception=ERR).error("payment failed"),
        "disabled": lambda: log.debug("cache lookup", key="user:42", hit=True),
    }


makers = {"logging": make_stdlib, "structlog": make_structlog, "loguru": make_loguru}
run = makers[logger_name]()[scenario]

for _ in range(warmup):
    run()
sys.stdout.flush()

cpu0 = time.process_time_ns()
t0 = time.perf_counter_ns()
for _ in range(n):
    run()
sys.stdout.flush()
elapsed = time.perf_counter_ns() - t0
cpu = time.process_time_ns() - cpu0

with open(os.environ["BENCH_RESULT"], "w") as f:
    f.write(f"{elapsed} {cpu}")
