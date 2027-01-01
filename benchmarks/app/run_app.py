#!/usr/bin/env python3
"""Load-tests the dummy checkout service in every language, with and without logging.

Each run starts the server pinned to one CPU core (taskset), with stdout and
stderr going to a file on disk. bombardier, pinned to other cores, warms the
server up, then measures it with 64 keep-alive connections. Afterwards the log
file must hold one "request handled" line per request served, or the run fails.

Usage: python3 run_app.py [--runs 3] [--only node-none,plip] [--duration 15] [--warmup 10] [--merge]
"""
import argparse
import glob
import json
import os
import signal
import socket
import statistics
import subprocess
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))
BENCH = os.path.dirname(ROOT)
OUT_DIR = os.path.join(ROOT, ".out")
BOMBARDIER = os.path.join(ROOT, "bin", "bombardier")
SERVER_CPU = "2"
LOADGEN_CPUS = "8-15"
CONNECTIONS = 64
PORT = 18900


def java_cmd(backend):
    jars = sorted(glob.glob(os.path.join(BENCH, "java", f"lib-{backend}", "*.jar")))
    jackson = sorted(glob.glob(os.path.join(BENCH, "java", "lib-logback", "jackson-*.jar")))
    cp = [os.path.join(ROOT, "java", "out"), os.path.join(BENCH, "java", f"lib-{backend}")] + jars + jackson
    return ["java", "-cp", ":".join(dict.fromkeys(cp)), "App"]


NODE = ["node", os.path.join(ROOT, "node", "app.mjs")]
GO = [os.path.join(ROOT, "go", "app")]
RUST = [os.path.join(ROOT, "rust", "target", "release", "app")]
PY = [os.path.join(BENCH, "python", ".venv", "bin", "python"), "-I", os.path.join(ROOT, "python", "app.py")]

# (id, language, logger argument, command)
APPS = [
    ("node-none", "Node.js", "none", NODE),
    ("plip", "Node.js", "plip", NODE),
    ("pino", "Node.js", "pino", NODE),
    ("winston", "Node.js", "winston", NODE),
    ("plip-buffered", "Node.js", "plip-buffered", NODE),
    ("pino-buffered", "Node.js", "pino-buffered", NODE),
    ("pino-sync", "Node.js", "pino-sync", NODE),
    ("go-none", "Go", "none", GO),
    ("zap", "Go", "zap", GO),
    ("zerolog", "Go", "zerolog", GO),
    ("slog", "Go", "slog", GO),
    ("rust-none", "Rust", "none", RUST),
    ("tracing", "Rust", "tracing", RUST),
    ("java-none", "Java", "none", java_cmd("logback")),
    ("logback", "Java", "logback", java_cmd("logback")),
    ("log4j2", "Java", "log4j2", java_cmd("log4j2")),
    ("python-none", "Python", "none", PY),
    ("logging", "Python", "logging", PY),
    ("structlog", "Python", "structlog", PY),
    ("loguru", "Python", "loguru", PY),
]


def wait_ready(port, timeout=30):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/checkout?user=1", timeout=1) as r:
                if r.status == 200:
                    return
        except Exception:
            time.sleep(0.1)
    raise RuntimeError(f"server on {port} not ready")


def port_free(port):
    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", port)) != 0


def bombardier(port, seconds):
    out = subprocess.run(
        ["taskset", "-c", LOADGEN_CPUS, BOMBARDIER, "-c", str(CONNECTIONS), "-d", f"{seconds}s", "-l",
         "--print", "r", "--format", "json", f"http://127.0.0.1:{port}/checkout?user=42"],
        capture_output=True, text=True, check=True,
    )
    return json.loads(out.stdout)["result"]


def read_hwm(pid):
    """Peak RSS of the server process itself (taskset execs into it, so pid is the server)."""
    with open(f"/proc/{pid}/status") as f:
        for line in f:
            if line.startswith("VmHWM:"):
                return int(line.split()[1])
    raise RuntimeError("no VmHWM")


def count_request_lines(path):
    n = 0
    with open(path, "rb") as f:
        for line in f:
            if b"request handled" in line:
                n += 1
    return n


def run_once(app, args):
    app_id, _, logger, cmd = app
    port = PORT
    while not port_free(port):
        port += 1
    log_path = os.path.join(OUT_DIR, f"{app_id}.log")
    env = dict(os.environ, PORT=str(port), NODE_ENV="production")
    with open(log_path, "wb") as out:
        proc = subprocess.Popen(["taskset", "-c", SERVER_CPU] + cmd + [logger], stdout=out, stderr=out, env=env)
        try:
            wait_ready(port)
            warm = bombardier(port, args.warmup)
            res = bombardier(port, args.duration)
            peak_rss_kb = read_hwm(proc.pid)
        finally:
            proc.send_signal(signal.SIGTERM)
            try:
                proc.wait(timeout=30)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
    served = 1 + warm["req2xx"] + res["req2xx"]  # +1 for the readiness probe
    errors = sum(res[k] for k in ("req1xx", "req3xx", "req4xx", "req5xx", "others"))
    if errors:
        raise RuntimeError(f"{app_id}: {errors} failed requests")
    if logger != "none":
        lines = count_request_lines(log_path)
        # Requests still in flight when bombardier stops get served (and logged) but not counted.
        if not served <= lines <= served + 2 * CONNECTIONS:
            raise RuntimeError(f"{app_id}: {lines} request lines logged for {served} requests served")
    p = res["latency"]["percentiles"]
    return {
        "rps": res["req2xx"] / res["timeTakenSeconds"],
        "p50_ms": p["50"] / 1000,
        "p99_ms": p["99"] / 1000,
        "max_ms": res["latency"]["max"] / 1000,
        "peak_rss_mb": peak_rss_kb / 1024,
        "log_mb": os.path.getsize(log_path) / 1e6,
    }


def merge(old, new):
    """`old` with the rows of `new` replaced or added, in APPS order."""
    if old["runs"] != new["runs"] or old["load"] != new["load"]:
        raise RuntimeError("--merge needs the same --runs, --warmup and --duration as the existing results")
    rows = {r["id"]: r for r in old["results"] + new["results"]}
    order = {a[0]: i for i, a in enumerate(APPS)}
    return {
        **old,
        "reruns": {**old.get("reruns", {}), **{r["language"]: {"date": new["date"]} for r in new["results"]}},
        "results": sorted(rows.values(), key=lambda r: order[r["id"]]),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs", type=int, default=3)
    ap.add_argument("--duration", type=int, default=15)
    ap.add_argument("--warmup", type=int, default=10)
    ap.add_argument("--only", default="")
    ap.add_argument("--output", default=os.path.join(ROOT, "results.json"))
    ap.add_argument("--merge", action="store_true",
                    help="keep the other rows of an existing output file; the rerun is dated per language")
    args = ap.parse_args()

    apps = [a for a in APPS if not args.only or a[0] in args.only.split(",")]
    os.makedirs(OUT_DIR, exist_ok=True)
    raw = {a[0]: [] for a in apps}
    started = time.time()
    for r in range(args.runs):
        for app in apps:
            res = run_once(app, args)
            raw[app[0]].append(res)
            print(f"run {r + 1}/{args.runs}  {app[0]:12} {res['rps']:>10,.0f} req/s  p50 {res['p50_ms']:6.2f} ms  "
                  f"p99 {res['p99_ms']:6.2f} ms  {res['peak_rss_mb']:6.1f} MB", flush=True)

    results = []
    for app_id, language, logger, _ in apps:
        runs = raw[app_id]
        rps = [x["rps"] for x in runs]
        results.append({
            "id": app_id,
            "language": language,
            "logger": logger,
            "rps": statistics.median(rps),
            "spread_pct": (max(rps) - min(rps)) / statistics.median(rps) * 100,
            "p50_ms": statistics.median(x["p50_ms"] for x in runs),
            "p99_ms": statistics.median(x["p99_ms"] for x in runs),
            "peak_rss_mb": statistics.median(x["peak_rss_mb"] for x in runs),
            "log_mb_per_run": statistics.median(x["log_mb"] for x in runs),
        })
    doc = {
        "date": time.strftime("%Y-%m-%d"),
        "duration_sec": round(time.time() - started),
        "runs": args.runs,
        "load": {"connections": CONNECTIONS, "warmup_sec": args.warmup, "measure_sec": args.duration,
                 "server_cpus": SERVER_CPU, "loadgen_cpus": LOADGEN_CPUS, "tool": "bombardier"},
        "results": results,
    }
    if args.merge:
        with open(args.output) as f:
            doc = merge(json.load(f), doc)
    with open(args.output, "w") as f:
        json.dump(doc, f, indent=2)
    print(f"wrote {args.output} in {round(time.time() - started)}s")


if __name__ == "__main__":
    sys.exit(main())
