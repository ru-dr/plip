#!/usr/bin/env python3
"""Runs every logger through every scenario and writes results.json.

Each run is a fresh process. stdout and stderr go to one file on disk, the
way a container runtime or systemd captures logs. The process times its own
loop (after a warmup, including the final flush) and reports the elapsed and
CPU nanoseconds through $BENCH_RESULT. Peak RSS comes from GNU time. The output
file's line count is checked against the number of calls, so a logger that
drops lines fails the run instead of looking fast.

Usage: python3 run.py [--runs 5] [--only plip,pino] [--scenarios static,fields] [--merge]
"""
import argparse
import glob
import json
import os
import platform
import statistics
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(ROOT, ".out")


def java_cp(backend):
    jars = sorted(glob.glob(os.path.join(ROOT, "java", f"lib-{backend}", "*.jar")))
    return ":".join([os.path.join(ROOT, "java", "out"), os.path.join(ROOT, "java", f"lib-{backend}")] + jars)


NODE = ["node", os.path.join(ROOT, "node", "bench.mjs")]
GO = [os.path.join(ROOT, "go", "bench")]
PY = [os.path.join(ROOT, "python", ".venv", "bin", "python"), "-I", os.path.join(ROOT, "python", "bench.py")]
RUST = [os.path.join(ROOT, "rust", "target", "release", "bench")]

LOGGERS = [
    # (id, language, cmd prefix; the logger id is appended as the first argument)
    ("plip", "Node.js", NODE),
    ("pino", "Node.js", NODE),
    ("winston", "Node.js", NODE),
    ("plip-buffered", "Node.js", NODE),
    ("plip-3.0.0", "Node.js", NODE),
    ("pino-buffered", "Node.js", NODE),
    ("pino-sync", "Node.js", NODE),
    ("zap", "Go", GO),
    ("zerolog", "Go", GO),
    ("slog", "Go", GO),
    ("tracing", "Rust", RUST),
    ("logback", "Java", ["java", "-cp", java_cp("logback"), "Bench"]),
    ("log4j2", "Java", ["java", "-cp", java_cp("log4j2"), "Bench"]),
    ("logging", "Python", PY),
    ("structlog", "Python", PY),
    ("loguru", "Python", PY),
]

# (calls timed, warmup calls, lines each call writes)
SCENARIOS = {
    "static": (200_000, 50_000, 1),
    "fields": (200_000, 50_000, 1),
    "child": (200_000, 50_000, 1),
    "error": (100_000, 20_000, 1),
    "disabled": (5_000_000, 500_000, 0),
}


def count_lines(path):
    with open(path, "rb") as f:
        return sum(chunk.count(b"\n") for chunk in iter(lambda: f.read(1 << 20), b""))


def run_once(logger, cmd, scenario):
    n, warmup, per_call = SCENARIOS[scenario]
    log_path = os.path.join(OUT_DIR, f"{logger}.log")
    result_path = os.path.join(OUT_DIR, f"{logger}.result")
    rss_path = os.path.join(OUT_DIR, f"{logger}.rss")
    for p in (log_path, result_path, rss_path):
        if os.path.exists(p):
            os.remove(p)
    env = dict(os.environ, BENCH_RESULT=result_path, NODE_ENV="production")
    with open(log_path, "wb") as out:
        # GNU time reports the bench's own peak RSS. wait4() from this runner would not:
        # ru_maxrss survives exec, so it would include the forked Python runner's memory.
        proc = subprocess.Popen(["/usr/bin/time", "-f", "%M", "-o", rss_path] + cmd + [logger, scenario, str(n), str(warmup)],
                                stdout=out, stderr=out, env=env)
        status = proc.wait()
    if status != 0:
        with open(log_path, "rb") as f:
            tail = f.read()[-600:].decode(errors="replace")
        raise RuntimeError(f"{logger}/{scenario} exited with {status}:\n{tail}")
    lines = count_lines(log_path)
    expected = (n + warmup) * per_call
    if lines != expected:
        raise RuntimeError(f"{logger}/{scenario}: {lines} lines written, expected {expected}")
    size = os.path.getsize(log_path)
    with open(result_path) as f:
        elapsed_ns, cpu_ns = (int(x) for x in f.read().split())
    rss_kb = open(rss_path).read().split()[-1]
    return {
        "ops_per_sec": n / (elapsed_ns / 1e9),
        "ns_per_op": elapsed_ns / n,
        "peak_rss_mb": int(rss_kb) / 1024,
        # Process CPU (user + system, every thread: GC, JIT, I/O) during the timed loop.
        "cpu_ns_per_call": cpu_ns / n,
        "bytes_per_line": size / lines if lines else None,
    }


def versions():
    def cmd(*a):
        try:
            return subprocess.run(a, capture_output=True, text=True, check=True).stdout.strip() or "?"
        except Exception:
            return "?"

    def node_pkg(name):
        path = os.path.join(ROOT, "node", "node_modules", *name.split("/"), "package.json")
        with open(path) as f:
            return json.load(f)["version"]

    def go_mod(mod):
        with open(os.path.join(ROOT, "go", "go.mod")) as f:
            for line in f:
                if mod in line:
                    return line.split()[-1].lstrip("v")
        return "?"

    def py_pkg(name):
        return cmd(PY[0], "-c", f"import importlib.metadata as m; print(m.version('{name}'))")

    def cargo_lock(name):
        lock = open(os.path.join(ROOT, "rust", "Cargo.lock")).read().split("[[package]]")
        for block in lock:
            if f'name = "{name}"\n' in block:
                return block.split('version = "')[1].split('"')[0]
        return "?"

    def jar(backend, prefix):
        for j in glob.glob(os.path.join(ROOT, "java", f"lib-{backend}", f"{prefix}-*.jar")):
            return os.path.basename(j)[len(prefix) + 1 : -4]
        return "?"

    return {
        "loggers": {
            "plip": node_pkg("@ru-dr/plip"),
            "pino": node_pkg("pino"),
            "winston": node_pkg("winston"),
            "zap": go_mod("go.uber.org/zap"),
            "zerolog": go_mod("github.com/rs/zerolog"),
            "slog": "stdlib",
            "tracing": f"tracing {cargo_lock('tracing')}, tracing-subscriber {cargo_lock('tracing-subscriber')}",
            "logback": f"{jar('logback', 'logback-classic')} + logstash-logback-encoder {jar('logback', 'logstash-logback-encoder')}",
            "log4j2": f"{jar('log4j2', 'log4j-core')} + JsonTemplateLayout",
            "logging": f"stdlib + python-json-logger {py_pkg('python-json-logger')}",
            "structlog": py_pkg("structlog"),
            "loguru": py_pkg("loguru"),
        },
        "runtimes": {
            "Node.js": cmd("node", "--version"),
            "Go": cmd("go", "env", "GOVERSION"),
            "Rust": cmd("rustc", "--version"),
            "Java": cmd("java", "--version").splitlines()[0] if cmd("java", "--version") != "?" else "?",
            "Python": cmd(PY[0], "--version"),
        },
    }


def machine():
    cpu = "?"
    with open("/proc/cpuinfo") as f:
        for line in f:
            if line.startswith("model name"):
                cpu = line.split(":", 1)[1].strip()
                break
    mem_kb = int(open("/proc/meminfo").readline().split()[1])
    return {
        "cpu": cpu,
        "cores": os.cpu_count(),
        "memory_gb": round(mem_kb / 1024 / 1024),
        "os": f"{platform.system()} {platform.release()}",
        "filesystem": subprocess.run(["stat", "-f", "-c", "%T", ROOT], capture_output=True, text=True).stdout.strip(),
    }


def merge(old, new):
    """`old` with the rows of `new` replaced or added, in LOGGERS order."""
    if old["runs"] != new["runs"] or any(old["scenarios"][s] != v for s, v in new["scenarios"].items()):
        raise RuntimeError("--merge needs the same --runs and call counts as the existing results")
    rows = {(r["logger"], r["scenario"]): r for r in old["results"] + new["results"]}
    order = {l[0]: i for i, l in enumerate(LOGGERS)}
    scenarios = list(SCENARIOS)
    languages = {r["language"] for r in new["results"]}
    rerun = {r["logger"] for r in new["results"]}
    return {
        **old,
        "reruns": {**old.get("reruns", {}), **{l: {"date": new["date"], "os": new["machine"]["os"]} for l in languages}},
        "loggers": {k: new["loggers"][k] if k in rerun else v for k, v in old["loggers"].items()},
        "runtimes": {k: new["runtimes"][k] if k in languages else v for k, v in old["runtimes"].items()},
        "results": sorted(rows.values(), key=lambda r: (order[r["logger"]], scenarios.index(r["scenario"]))),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs", type=int, default=5)
    ap.add_argument("--only", default="")
    ap.add_argument("--scenarios", default="")
    ap.add_argument("--output", default=os.path.join(ROOT, "results.json"))
    ap.add_argument("--merge", action="store_true",
                    help="keep the other rows of an existing output file; the rerun is dated per language")
    args = ap.parse_args()

    loggers = [l for l in LOGGERS if not args.only or l[0] in args.only.split(",")]
    scenarios = [s for s in SCENARIOS if not args.scenarios or s in args.scenarios.split(",")]
    os.makedirs(OUT_DIR, exist_ok=True)

    raw = {l[0]: {s: [] for s in scenarios} for l in loggers}
    started = time.time()
    # Round-robin, so background noise or thermal drift hits every logger alike.
    for r in range(args.runs):
        for scenario in scenarios:
            for logger, _, cmd in loggers:
                res = run_once(logger, cmd, scenario)
                raw[logger][scenario].append(res)
                print(f"run {r + 1}/{args.runs}  {scenario:9} {logger:10} {res['ops_per_sec']:>14,.0f} ops/s  "
                      f"{res['peak_rss_mb']:6.1f} MB", flush=True)

    results = []
    for logger, language, _ in loggers:
        for scenario in scenarios:
            runs = raw[logger][scenario]
            ops = [x["ops_per_sec"] for x in runs]
            results.append({
                "logger": logger,
                "language": language,
                "scenario": scenario,
                "ops_per_sec": statistics.median(ops),
                "ns_per_op": statistics.median(x["ns_per_op"] for x in runs),
                "min_ops_per_sec": min(ops),
                "max_ops_per_sec": max(ops),
                "spread_pct": (max(ops) - min(ops)) / statistics.median(ops) * 100,
                "peak_rss_mb": statistics.median(x["peak_rss_mb"] for x in runs),
                "cpu_ns_per_call": statistics.median(x["cpu_ns_per_call"] for x in runs),
                "bytes_per_line": runs[0]["bytes_per_line"],
            })

    doc = {
        "date": time.strftime("%Y-%m-%d"),
        "duration_sec": round(time.time() - started),
        "runs": args.runs,
        "scenarios": {s: {"calls": SCENARIOS[s][0], "warmup": SCENARIOS[s][1]} for s in scenarios},
        "machine": machine(),
        **versions(),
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
