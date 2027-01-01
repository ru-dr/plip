#!/usr/bin/env python3
"""Turns results.json into RESULTS.md: one table per scenario, plus setup details."""
import json
import os

ROOT = os.path.dirname(os.path.abspath(__file__))

TITLES = {
    "static": ("Message only", "`info(\"request handled\")`"),
    "fields": ("Message + 6 fields", "a typical request log: method, path, status, durationMs, userId, cached"),
    "child": ("Child logger", "2 bound fields (service, traceId) set once, plus 1 field per call"),
    "error": ("Error with stack trace", "`error(\"payment failed\", err)`, the error created once"),
    "disabled": ("Below the level (cost per call)", "a `debug` call with 2 fields while the level is `info`: nothing is written"),
}


def fmt_ops(n):
    if n >= 1e9:
        return f"{n / 1e9:.2f}B"
    if n >= 1e6:
        return f"{n / 1e6:.2f}M"
    if n >= 1e3:
        return f"{n / 1e3:.0f}k"
    return f"{n:.0f}"


def fmt_ns(ns):
    if ns >= 1000:
        return f"{ns / 1000:.2f} µs"
    return f"{ns:.0f} ns" if ns >= 10 else f"{ns:.1f} ns"


def main():
    doc = json.load(open(os.path.join(ROOT, "results.json")))
    by = {}
    for r in doc["results"]:
        by.setdefault(r["scenario"], []).append(r)

    out = []
    w = out.append
    m = doc["machine"]
    w(f"Measured {doc['date']} on {m['cpu']} ({m['cores']} threads, {m['memory_gb']} GB), {m['os']}, "
      f"logs written to a file on {m['filesystem']}. Median of {doc['runs']} runs, each logger in a fresh process.\n")

    for lang, rerun in doc.get("reruns", {}).items():
        w(f"The {lang} rows were measured again on {rerun['date']} ({rerun['os']}), all in one session.\n")

    w("Time per call is wall-clock time. CPU per call is the process's user + system CPU over the same loop, "
      "across every thread (garbage collector, JIT compiler, I/O), so it can be higher than the wall-clock time.\n")
    w("## Summary\n")
    w("Log lines per second, higher is better. The last column is the cost of one call below the level, lower is better.\n")
    scen = list(by)
    w("| Logger | Language | " + " | ".join(TITLES[s][0] for s in scen) + " |")
    w("|---|---|" + "---:|" * len(scen))
    loggers = []
    for r in doc["results"]:
        if (r["logger"], r["language"]) not in loggers:
            loggers.append((r["logger"], r["language"]))
    for logger, lang in loggers:
        cells = []
        for s in scen:
            r = next(x for x in by[s] if x["logger"] == logger)
            cells.append(fmt_ns(r["ns_per_op"]) if s == "disabled" else fmt_ops(r["ops_per_sec"]))
        name = f"**{logger}**" if logger == "plip" else logger
        w(f"| {name} | {lang} | " + " | ".join(cells) + " |")
    w("")

    for s in scen:
        title, desc = TITLES[s]
        rows = sorted(by[s], key=lambda r: -r["ops_per_sec"])
        plip = next((r for r in rows if r["logger"] == "plip"), None)
        calls = doc["scenarios"][s]["calls"]
        w(f"## {title}\n")
        w(f"{desc[0].upper() + desc[1:]}. {calls:,} timed calls after {doc['scenarios'][s]['warmup']:,} warmup calls.\n")
        if s == "disabled":
            w("Times under about 5 ns mean the JIT (V8, HotSpot) or compiler (Rust) saw that the call does nothing and removed most "
              "or all of it from the loop. Read them as \"free\", not as a ranking. Go doesn't inline across these function "
              "values, so its numbers include the call. zap also builds its typed fields before checking the level.\n")
        unit = "Calls/sec" if s == "disabled" else "Lines/sec"
        w(f"| # | Logger | Language | {unit} | Time per call | CPU per call | vs plip | Spread | Peak RSS | Bytes/line |")
        w("|---:|---|---|---:|---:|---:|---:|---:|---:|---:|")
        for i, r in enumerate(rows, 1):
            rel = f"{r['ops_per_sec'] / plip['ops_per_sec']:.2f}×" if plip else "–"
            bpl = f"{r['bytes_per_line']:.0f}" if r["bytes_per_line"] else "–"
            name = f"**{r['logger']}**" if r["logger"] == "plip" else r["logger"]
            cpu = fmt_ns(r["cpu_ns_per_call"]) if "cpu_ns_per_call" in r else "–"
            w(f"| {i} | {name} | {r['language']} | {fmt_ops(r['ops_per_sec'])} | {fmt_ns(r['ns_per_op'])} | {cpu} | {rel} | "
              f"±{r['spread_pct'] / 2:.0f}% | {r['peak_rss_mb']:.0f} MB | {bpl} |")
        w("")

    w("## Versions\n")
    w("| Logger | Version |")
    w("|---|---|")
    for logger, v in doc["loggers"].items():
        w(f"| {logger} | {v} |")
    w("")
    w("| Runtime | Version |")
    w("|---|---|")
    for rt, v in doc["runtimes"].items():
        w(f"| {rt} | {v} |")
    w("")

    with open(os.path.join(ROOT, "RESULTS.md"), "w") as f:
        f.write("\n".join(out))
    print("wrote RESULTS.md")


if __name__ == "__main__":
    main()
