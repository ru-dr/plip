#!/usr/bin/env python3
"""Turns app/results.json into app/RESULTS.md."""
import json
import os

ROOT = os.path.dirname(os.path.abspath(__file__))


def k(n):
    return f"{n / 1000:.1f}k"


def main():
    doc = json.load(open(os.path.join(ROOT, "results.json")))
    load = doc["load"]
    rows = doc["results"]
    base = {r["language"]: r for r in rows if r["logger"] == "none"}

    out = []
    w = out.append
    w(f"Measured {doc['date']}. Each server pinned to one CPU core, {load['connections']} keep-alive connections from "
      f"{load['tool']} on other cores, {load['warmup_sec']} s warmup then {load['measure_sec']} s measured. "
      f"Median of {doc['runs']} runs, each in a fresh server process.\n")

    for lang, rerun in doc.get("reruns", {}).items():
        w(f"The {lang} rows were measured again on {rerun['date']}, all in one session.\n")

    w("## Cost of logging\n")
    w("Throughput with each logger as a share of the same app with logging off. Higher is better. "
      "This is the number that compares across languages.\n")
    w("| Logger | Language | Throughput kept | Requests/sec | Without logging | p50 added | p99 added |")
    w("|---|---|---:|---:|---:|---:|---:|")
    logged = sorted((r for r in rows if r["logger"] != "none"), key=lambda r: -r["rps"] / base[r["language"]]["rps"])
    for r in logged:
        b = base[r["language"]]
        name = f"**{r['logger']}**" if r["logger"] == "plip" else r["logger"]
        w(f"| {name} | {r['language']} | {r['rps'] / b['rps'] * 100:.0f}% | {k(r['rps'])} | {k(b['rps'])} | "
          f"{r['p50_ms'] - b['p50_ms']:+.2f} ms | {r['p99_ms'] - b['p99_ms']:+.2f} ms |")
    w("")

    for lang in base:
        w(f"## {lang}\n")
        w("| Logger | Requests/sec | vs no logging | p50 | p99 | Spread | Peak RSS | Log written |")
        w("|---|---:|---:|---:|---:|---:|---:|---:|")
        b = base[lang]
        for r in sorted((x for x in rows if x["language"] == lang), key=lambda x: -x["rps"]):
            name = "no logging" if r["logger"] == "none" else (f"**{r['logger']}**" if r["logger"] == "plip" else r["logger"])
            rel = "–" if r["logger"] == "none" else f"{(r['rps'] / b['rps'] - 1) * 100:+.0f}%"
            logmb = "–" if r["logger"] == "none" else f"{r['log_mb_per_run']:.0f} MB"
            w(f"| {name} | {k(r['rps'])} | {rel} | {r['p50_ms']:.2f} ms | {r['p99_ms']:.2f} ms | "
              f"±{r['spread_pct'] / 2:.0f}% | {r['peak_rss_mb']:.0f} MB | {logmb} |")
        w("")

    with open(os.path.join(ROOT, "RESULTS.md"), "w") as f:
        f.write("\n".join(out))
    print("wrote app/RESULTS.md")


if __name__ == "__main__":
    main()
