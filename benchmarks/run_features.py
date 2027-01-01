#!/usr/bin/env python3
"""Measures what optional plip features cost per line, and the same features in pino.

Each run is a fresh process, round-robin, median. --before points at another
build of plip (its index.js) and adds its time for the cases without any feature.

Usage: python3 run_features.py [--runs 9] [--before /path/to/dist/index.js]
"""
import argparse
import json
import os
import statistics
import subprocess

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(ROOT, ".out")
N, WARMUP = 200_000, 50_000
OFF = ["fields", "nested", "new-child"]
# case -> the same call without the feature
ON = {"redact": "fields", "redact-nested": "nested", "redact-new-child": "new-child", "serializer": "fields",
      "custom-level": "fields", "set-min-level": "fields",
      "pino-redact": "pino-fields", "pino-redact-nested": "pino-nested", "pino-serializer": "pino-fields"}


def run(case, build=None):
    log, result = os.path.join(OUT_DIR, "features.log"), os.path.join(OUT_DIR, "features.result")
    env = dict(os.environ, BENCH_RESULT=result, NODE_ENV="production")
    if build:
        env["PLIP"] = build
    with open(log, "wb") as out:
        subprocess.run(["node", os.path.join(ROOT, "node", "features.mjs"), case, str(N), str(WARMUP)], stdout=out, env=env, check=True)
    with open(log, "rb") as f:
        lines = f.read()
    if lines.count(b"\n") != N + WARMUP:
        raise RuntimeError(f"{case}: wrong number of lines")
    if "redact" in case and b'"secret"' in lines:
        raise RuntimeError(f"{case}: secret was written")
    with open(result) as f:
        return float(f.read())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs", type=int, default=9)
    ap.add_argument("--before")
    args = ap.parse_args()
    os.makedirs(OUT_DIR, exist_ok=True)
    jobs = [(c, None) for c in dict.fromkeys([*OFF, *ON.values(), *ON])] + ([(c, args.before) for c in OFF] if args.before else [])
    raw = {j: [] for j in jobs}
    for r in range(args.runs):
        for job in (jobs if r % 2 == 0 else jobs[::-1]):
            raw[job].append(run(*job))
    ns = {j: statistics.median(v) for j, v in raw.items()}
    if args.before:
        print("Features off, before -> after")
        for c in OFF:
            b, a = ns[(c, args.before)], ns[(c, None)]
            print(f"  {c:20} {b:7.0f} -> {a:7.0f} ns  {(a / b - 1) * 100:+.1f}%")
    print("Feature on, compared with the same call without it")
    for c, base in ON.items():
        b, a = ns[(base, None)], ns[(c, None)]
        print(f"  {c:20} {b:7.0f} -> {a:7.0f} ns  {(a / b - 1) * 100:+.1f}%")
    with open(os.path.join(ROOT, "features-results.json"), "w") as f:
        json.dump({"runs": args.runs, "calls": N, "ns_per_line": {c: round(v, 1) for (c, b), v in ns.items() if b is None}}, f, indent=2)


if __name__ == "__main__":
    main()
