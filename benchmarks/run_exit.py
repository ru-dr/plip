#!/usr/bin/env python3
"""Counts how many of 10 lines reach the file when a Node.js process ends right after logging them.

Updates "survive" and "idle" in charts/compare-facts.json. No signal handlers are
installed by the test and no logger is flushed by hand.
"""
import json
import os
import subprocess
import time

ROOT = os.path.dirname(os.path.abspath(__file__))
FACTS = os.path.join(ROOT, "charts", "compare-facts.json")
OUT = os.path.join(ROOT, ".out", "exit.log")
LOGGERS = ["plip-buffered", "plip", "pino", "pino-buffered", "pino-sync"]
MODES = ["normal", "exit", "throw", "SIGTERM", "SIGKILL"]
RUNS = 3


def run(logger, mode):
    with open(OUT, "wb") as out:
        proc = subprocess.Popen(["node", os.path.join(ROOT, "node", "exit.mjs"), logger, mode],
                                stdout=out, stderr=subprocess.DEVNULL)
        if mode == "idle":
            time.sleep(2.5)
        else:
            proc.wait(timeout=30)
    with open(OUT) as f:
        kept = f.read().count("request handled")
    if mode == "idle":
        proc.kill()
        proc.wait()
    return kept


def main():
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(FACTS) as f:
        facts = json.load(f)
    facts["survive"] = {l: {m: [run(l, m) for _ in range(RUNS)] for m in MODES} for l in LOGGERS}
    facts["idle"] = {l: run(l, "idle") == 10 for l in LOGGERS}
    with open(FACTS, "w") as f:
        json.dump(facts, f, indent=1)
    for l in LOGGERS:
        print(f"{l:14}", facts["survive"][l], "idle:", facts["idle"][l])


if __name__ == "__main__":
    main()
