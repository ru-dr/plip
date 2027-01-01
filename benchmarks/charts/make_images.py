#!/usr/bin/env python3
"""Draws the benchmark images in the docs site's style and renders them to PNG.

Reads ../results.json (microbenchmarks) and ../app/results.json (dummy app),
writes light and dark PNGs at 2x to docs/public/bench/. The look follows
docs/DESIGN.md: Paper ground, one square card with 1px rules, Geist and Geist
Mono, grey bars with plip in Ink, lavender only in the bubble mark.

Rendering uses Playwright's headless Chromium. Set CHROME to its binary if it
is not found under ~/.cache/ms-playwright.
"""
import glob
import html
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
BENCH = os.path.dirname(HERE)
REPO = os.path.dirname(BENCH)
FONTS = os.path.join(REPO, "docs", ".vitepress", "theme", "fonts")
OUT = os.path.join(REPO, "docs", "public", "bench")

THEMES = {
    "light": {"paper": "#F5F4F0", "card": "#FFFFFF", "line": "#E6E3DC", "ink": "#1A1A18", "body": "#1A1A18",
              "muted": "#6A675E", "faint": "#868278", "bar": "#E6E3DC", "bar2": "#D3CFC6"},
    "dark": {"paper": "#161615", "card": "#1D1D1B", "line": "#2B2A27", "ink": "#ECEBE5", "body": "#DEDCD4",
             "muted": "#A6A398", "faint": "#7F7C72", "bar": "#3A3935", "bar2": "#55534D"},
}

# The three-bubble mark, as drawn in docs/public/banner.svg.
MARK = """<svg viewBox="20 30 450 470" width="{s}" height="{s}" aria-hidden="true">
<circle cx="336" cy="170" r="132" fill="#C98BFF"/><path d="M310.53 81.18A92.40 92.40 0 0 1 427.00 153.95A194.04 194.04 0 0 0 310.53 81.18Z" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="6.60" stroke-linejoin="round"/>
<circle cx="96" cy="250" r="72" fill="#C98BFF"/><path d="M82.11 201.55A50.40 50.40 0 0 1 145.63 241.25A105.84 105.84 0 0 0 82.11 201.55Z" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="3.60" stroke-linejoin="round"/>
<circle cx="226" cy="392" r="92" fill="#C98BFF"/><path d="M208.25 330.09A64.40 64.40 0 0 1 289.42 380.82A135.24 135.24 0 0 0 208.25 330.09Z" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="4.60" stroke-linejoin="round"/>
</svg>"""

NAMES = {"plip-buffered": "plip, buffered", "pino-buffered": "pino, async 8 KB", "pino-sync": "pino, sync 8 KB", "node-none": "no logging",
         "logging": "logging (stdlib)", "slog": "slog (stdlib)"}


# Every chart but the social card renders at this width, so they share one text scale on the page.
WIDTH = 1440


def node_date(doc):
    """The Node.js rows can be newer than the other languages (run.py --merge)."""
    return doc.get("reruns", {}).get("Node.js", doc)["date"]


def all_dates(doc):
    node = node_date(doc)
    return doc["date"] if node == doc["date"] else f"{doc['date']}, Node.js {node}"


def name(logger):
    return NAMES.get(logger, logger)


def is_plip(logger):
    return logger.startswith("plip") and logger != "plip-3.0.0"


def fmt_rate(n):
    if n >= 1e6:
        return f"{n / 1e6:.2f}M"
    return f"{n / 1e3:.0f}k"


def page(theme, width, height, body, fixed=False):
    t = THEMES[theme]
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>
@font-face {{ font-family: Geist; src: url('file://{FONTS}/Geist-Variable.woff2') format('woff2'); font-weight: 100 900; }}
@font-face {{ font-family: 'Geist Mono'; src: url('file://{FONTS}/GeistMono-Variable.woff2') format('woff2'); font-weight: 100 900; }}
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
html, body {{ width: {width}px; height: {height}px; background: {t['paper']}; }}
body {{ font-family: Geist, sans-serif; color: {t['body']}; padding: 40px; -webkit-font-smoothing: antialiased; }}
.card {{ background: {t['card']}; border: 1px solid {t['line']}; padding: 44px 52px; display: flex; flex-direction: column; }}
.fixed .card {{ height: 100%; }}
.top {{ display: flex; align-items: center; gap: 10px; color: {t['ink']}; font-weight: 600; font-size: 19px; letter-spacing: -0.02em; }}
.top .tag {{ margin-left: auto; font-family: 'Geist Mono', monospace; font-size: 13px; font-weight: 500; color: {t['faint']}; letter-spacing: 0; }}
h1 {{ margin-top: 26px; font-size: 38px; font-weight: 600; letter-spacing: -0.035em; line-height: 1.08; color: {t['ink']}; }}
.lede {{ margin-top: 10px; font-size: 16px; line-height: 1.45; color: {t['muted']}; max-width: 900px; }}
.grid {{ margin-top: 30px; display: grid; gap: 30px 56px; align-content: start; }}
.group-title {{ font-size: 14px; font-weight: 500; color: {t['muted']}; padding-bottom: 10px; margin-bottom: 14px; border-bottom: 1px solid {t['line']}; }}
.bars {{ display: grid; gap: 11px; }}
.row {{ display: grid; grid-template-columns: var(--label, 128px) 1fr var(--val, 64px); align-items: center; gap: 14px; font-size: 15px; color: {t['muted']}; }}
.row .track {{ height: 12px; }}
.row .bar {{ height: 100%; background: {t['bar']}; }}
.row.base .bar {{ background: transparent; border: 1px dashed {t['bar2']}; }}
.row.me {{ color: {t['ink']}; font-weight: 600; }}
.row.me .bar {{ background: {t['ink']}; }}
.row .val {{ text-align: right; font-family: 'Geist Mono', monospace; font-size: 13.5px; font-weight: 500; font-variant-numeric: tabular-nums; }}
.row .sub {{ color: {t['faint']}; font-weight: 400; }}
.foot {{ margin-top: 34px; padding-top: 18px; border-top: 1px solid {t['line']}; display: flex; justify-content: space-between; gap: 24px; font-size: 13px; color: {t['faint']}; }}
.foot .mono {{ font-family: 'Geist Mono', monospace; white-space: nowrap; }}
.big {{ font-size: 92px; font-weight: 600; letter-spacing: -0.05em; line-height: 1; color: {t['ink']}; font-variant-numeric: tabular-nums; }}
.big small {{ font-size: 30px; letter-spacing: -0.02em; font-weight: 500; color: {t['muted']}; margin-left: 8px; }}
table {{ margin-top: 30px; width: 100%; border-collapse: collapse; font-size: 14.5px; color: {t['muted']}; }}
th {{ text-align: right; font-weight: 500; font-size: 12.5px; color: {t['faint']}; padding: 0 0 10px 14px; vertical-align: bottom; line-height: 1.3; }}
th:first-child, td:first-child {{ text-align: left; padding-left: 0; }}
th.group {{ text-align: left; color: {t['muted']}; font-size: 13px; padding-bottom: 6px; }}
td {{ text-align: right; padding: 11px 0 11px 14px; border-top: 1px solid {t['line']}; font-family: 'Geist Mono', monospace; font-size: 13.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }}
td:first-child {{ font-family: Geist, sans-serif; font-size: 15px; }}
td .sub {{ color: {t['faint']}; }}
tr.me td {{ color: {t['ink']}; font-weight: 600; }}
td.sep, th.sep {{ border-left: 1px solid {t['line']}; padding-left: 26px; }}
td:has(+ .sep), th:has(+ .sep) {{ padding-right: 26px; }}
.feat td {{ font-family: Geist, sans-serif; font-size: 14.5px; text-align: left; padding: 12px 0 12px 24px; white-space: normal; vertical-align: top; line-height: 1.35; }}
.feat th {{ text-align: left; padding-left: 24px; font-size: 15px; font-weight: 600; color: {t['muted']}; }}
.feat th.me {{ color: {t['ink']}; }}
.feat td.me {{ color: {t['ink']}; font-weight: 500; }}
.feat td:first-child, .feat th:first-child {{ padding-left: 0; color: {t['muted']}; width: 37%; }}
.feat td:not(:first-child), .feat th:not(:first-child) {{ width: 21%; }}
.feat .yes {{ color: {t['ink']}; }}
.feat .no {{ color: {t['faint']}; }}
.feat .note {{ display: block; font-size: 12.5px; color: {t['faint']}; font-weight: 400; margin-top: 2px; }}
.feat .num {{ font-family: 'Geist Mono', monospace; font-size: 13.5px; font-variant-numeric: tabular-nums; }}
</style></head><body class="{'fixed' if fixed else ''}"><div class="card">{body}</div></body></html>"""


def top(tag):
    return f'<div class="top">{MARK.format(s=30)}<span>plip</span><span class="tag">{html.escape(tag)}</span></div>'


def bars(rows, fmt, label_width=128, val_width=64, scale_max=None):
    """rows: (label, value, kind) with kind in '', 'me', 'base'."""
    top_value = scale_max or max(v for _, v, _ in rows)
    out = [f'<div class="bars" style="--label:{label_width}px;--val:{val_width}px">']
    for label, value, kind in rows:
        width = max(0.6, value / top_value * 100)
        out.append(f'<div class="row {kind}"><span>{label}</span><span class="track"><span class="bar" '
                   f'style="display:block;width:{width:.2f}%"></span></span><span class="val">{fmt(value)}</span></div>')
    out.append("</div>")
    return "".join(out)


def foot(left, right):
    return f'<div class="foot"><span>{html.escape(left)}</span><span class="mono">{html.escape(right)}</span></div>'


def node_micro(micro):
    by = {(r["logger"], r["scenario"]): r for r in micro["results"]}
    loggers = ["plip-buffered", "plip", "pino", "pino-buffered", "pino-sync", "winston"]
    groups = [("static", "Message only"), ("fields", "Message + 6 fields"), ("child", "Child logger"),
              ("error", "Error with stack trace")]
    cells = []
    for scen, title in groups:
        rows = sorted(((name(l), by[(l, scen)]["ops_per_sec"], "me" if is_plip(l) else "") for l in loggers
                       if (l, scen) in by), key=lambda r: -r[1])
        cells.append(f'<div><p class="group-title">{title}</p>{bars(rows, fmt_rate, 128, 64)}</div>')
    body = (top("benchmarks") +
            "<h1>Log lines per second in Node.js</h1>"
            '<p class="lede">JSON lines to a file on disk. Higher is better. Each chart has its own scale.</p>'
            f'<div class="grid" style="grid-template-columns:1fr 1fr">{"".join(cells)}</div>' +
            foot(f"Median of {micro['runs']} runs, each logger in a fresh process. "
                 f"{micro['scenarios']['fields']['calls']:,} calls after warmup.",
                 f"{node_date(micro)} · {micro['runtimes']['Node.js']}"))
    return WIDTH, 0, body


def height_for(rows, extra=0):
    """Card height for a single list of bars: header, rows of 46 px, footer."""
    return 330 + extra + len(rows) * 46


def micro_languages(micro):
    rows = [r for r in micro["results"] if r["scenario"] == "fields" and r["logger"] not in ("plip-3.0.0",)]
    rows = sorted(rows, key=lambda r: -r["ops_per_sec"])
    data = [(f'{name(r["logger"])} <span class="sub">{r["language"]}</span>', r["ops_per_sec"],
             "me" if is_plip(r["logger"]) else "") for r in rows]
    body = (top("benchmarks") +
            "<h1>One log line with six fields, five languages</h1>"
            '<p class="lede">Lines per second, written as JSON to a file on disk by each language\'s usual '
            'structured loggers. Higher is better.</p>'
            f'<div class="grid">{bars(data, fmt_rate, 250, 64)}</div>' +
            foot(f"Median of {micro['runs']} runs, each logger in a fresh process.", all_dates(micro)))
    return WIDTH, height_for(data), body


def app_cost(app):
    res = app["results"]
    base = {r["language"]: r["rps"] for r in res if r["logger"] == "none"}
    rows = sorted((r for r in res if r["logger"] != "none"), key=lambda r: -r["rps"] / base[r["language"]])
    data = [(f'{name(r["logger"])} <span class="sub">{r["language"]}</span>', r["rps"] / base[r["language"]] * 100,
             "me" if is_plip(r["logger"]) else "") for r in rows]
    load = app["load"]
    body = (top("benchmarks") +
            "<h1>What logging costs a real service</h1>"
            '<p class="lede">The same small HTTP service in each language, logging every request. '
            'Throughput with logging on, as a share of the same app with logging off. Higher is better.</p>'
            f'<div class="grid">{bars(data, lambda v: f"{v:.0f}%", 250, 64, scale_max=100)}</div>' +
            foot(f"One CPU core per server, {load['connections']} connections, {load['measure_sec']} s measured, "
                 f"median of {app['runs']} runs.", all_dates(app)))
    return WIDTH, height_for(data, 20), body


def node_app(app):
    res = [r for r in app["results"] if r["language"] == "Node.js"]
    rows = sorted(res, key=lambda r: -r["rps"])
    data = [(name(r["id"]) if r["logger"] != "none" else "no logging", r["rps"],
             "base" if r["logger"] == "none" else ("me" if is_plip(r["logger"]) else "")) for r in rows]
    p99 = " · ".join(f"{name(r['id']) if r['logger'] != 'none' else 'no logging'} {r['p99_ms']:.2f} ms"
                     for r in rows if r["logger"] in ("none", "plip", "plip-buffered", "pino", "pino-sync"))
    body = (top("benchmarks") +
            "<h1>Requests per second, Node.js service</h1>"
            '<p class="lede">A checkout endpoint that logs every request through a per-request child logger, '
            'plus an error with a stack trace on every 50th. Higher is better.</p>'
            f'<div class="grid">{bars(data, fmt_rate, 150, 64)}</div>'
            f'<p class="lede" style="font-size:14px;margin-top:22px">p99 latency: {html.escape(p99)}</p>' +
            foot(f"node:http on one CPU core, {app['load']['connections']} connections, "
                 f"median of {app['runs']} runs.", node_date(app)))
    return WIDTH, height_for(data, 40), body


def social(micro, app):
    by = {(r["logger"], r["scenario"]): r for r in micro["results"]}
    best = "plip-buffered" if ("plip-buffered", "fields") in by else "plip"
    plip = by[(best, "fields")]["ops_per_sec"]
    pino = by[("pino", "fields")]["ops_per_sec"]
    res = app["results"]
    base = next(r["rps"] for r in res if r["id"] == "node-none")
    app_best = best if any(r["id"] == best for r in res) else "plip"
    kept = next(r["rps"] for r in res if r["id"] == app_best) / base * 100
    rows = [(name(best), plip, "me"), ("pino", pino, ""),
            ("winston", by[("winston", "fields")]["ops_per_sec"], "")]
    body = (top("plip-logger.vercel.app") +
            f'<div style="margin-top:48px" class="big">{fmt_rate(plip)}<small>log lines a second</small></div>'
            f'<p class="lede" style="font-size:20px;margin-top:16px">One JSON line with six fields, Node.js, '
            f'to a file on disk. A real service keeps {kept:.0f}% of its throughput with every request logged.</p>'
            f'<div class="grid" style="margin-top:auto">{bars(rows, fmt_rate, 150, 70)}</div>')
    return 1200, 630, body


def fmt_ns(ns):
    if ns >= 1000:
        return f"{ns / 1000:.2f} µs"
    return f"{ns:.0f} ns"


def fmt_mb(mb):
    return f"{mb / 1024:.1f} GB" if mb >= 1024 else f"{mb:.0f} MB"


def table(head, groups, rows):
    """head: column labels; groups: (label, span, sep) over the head; rows: (cells, is_plip, seps)."""
    out = ["<table><thead><tr>"]
    for label, span, sep in groups:
        out.append(f'<th class="group{" sep" if sep else ""}" colspan="{span}">{label}</th>')
    out.append("</tr><tr>")
    for i, (label, sep) in enumerate(head):
        out.append(f'<th class="{"sep" if sep else ""}">{label}</th>')
    out.append("</tr></thead><tbody>")
    for cells, me in rows:
        out.append(f'<tr class="{"me" if me else ""}">')
        for (label, sep), cell in zip(head, cells):
            out.append(f'<td class="{"sep" if sep else ""}">{cell}</td>')
        out.append("</tr>")
    out.append("</tbody></table>")
    return "".join(out)


def app_index(app):
    res = app["results"]
    base = {r["language"]: r for r in res if r["logger"] == "none"}
    return {r["id"]: r for r in res}, base


def node_table(micro, app):
    by = {(r["logger"], r["scenario"]): r for r in micro["results"]}
    apps, base = app_index(app)
    b = base["Node.js"]
    head = [("", False), ("Lines/sec", False), ("Time<br>per call", False), ("CPU<br>per call", False),
            ("Peak<br>memory", False), ("Bytes<br>per line", False),
            ("Requests<br>/sec", True), ("Throughput<br>kept", False), ("p99", False), ("Peak<br>memory", False)]
    groups = [("", 1, False), ("Microbenchmark: message + 6 fields", 5, False), ("Checkout service, one core", 4, True)]
    rows = []
    for l in ["plip-buffered", "plip", "pino", "pino-buffered", "pino-sync", "winston"]:
        m, a = by[(l, "fields")], apps[l]
        cpu = fmt_ns(m["cpu_ns_per_call"]) if "cpu_ns_per_call" in m else "–"
        rows.append(([name(l), fmt_rate(m["ops_per_sec"]), fmt_ns(m["ns_per_op"]), cpu, fmt_mb(m["peak_rss_mb"]),
                      f"{m['bytes_per_line']:.0f}", fmt_rate(a["rps"]), f"{a['rps'] / b['rps'] * 100:.0f}%",
                      f"{a['p99_ms']:.2f} ms", fmt_mb(a["peak_rss_mb"])], is_plip(l)))
    rows.append((["no logging", "–", "–", "–", "–", "–", fmt_rate(b["rps"]), "100%", f"{b['p99_ms']:.2f} ms",
                  fmt_mb(b["peak_rss_mb"])], False))
    body = (top("benchmarks") + "<h1>Node.js loggers in detail</h1>"
            '<p class="lede">Throughput, time and CPU per call, memory and output size from the microbenchmark; '
            'requests per second, latency and memory from the checkout service.</p>' + table(head, groups, rows) +
            foot("CPU per call counts every thread (GC, JIT, I/O), so it can exceed the time per call. "
                 f"Medians of {micro['runs']} and {app['runs']} runs.", f"{node_date(micro)} · {micro['runtimes']['Node.js']}"))
    return WIDTH, 0, body


def languages_table(micro, app):
    by = {(r["logger"], r["scenario"]): r for r in micro["results"]}
    apps, base = app_index(app)
    loggers = [r["logger"] for r in micro["results"] if r["scenario"] == "fields" and r["logger"] != "plip-3.0.0"]
    loggers = [l for l in loggers if l in apps]
    loggers.sort(key=lambda l: -apps[l]["rps"] / base[apps[l]["language"]]["rps"])
    head = [("", False), ("Lines/sec", False), ("CPU<br>per call", False), ("Peak<br>memory", False),
            ("Throughput<br>kept", True), ("p99<br>added", False), ("Peak<br>memory", False)]
    groups = [("", 1, False), ("Microbenchmark: message + 6 fields", 3, False), ("Checkout service, one core", 3, True)]
    rows = []
    for l in loggers:
        m, a = by[(l, "fields")], apps[l]
        b = base[a["language"]]
        cpu = fmt_ns(m["cpu_ns_per_call"]) if "cpu_ns_per_call" in m else "–"
        rows.append(([f'{name(l)} <span class="sub">{a["language"]}</span>', fmt_rate(m["ops_per_sec"]), cpu,
                      fmt_mb(m["peak_rss_mb"]), f"{a['rps'] / b['rps'] * 100:.0f}%",
                      f"+{a['p99_ms'] - b['p99_ms']:.2f} ms", fmt_mb(a["peak_rss_mb"])], is_plip(l)))
    body = (top("benchmarks") + "<h1>Every logger, every number</h1>"
            '<p class="lede">Sorted by throughput kept: how much of a real service\'s request rate survives with '
            'every request logged. p99 added is the latency on top of the same app without logging.</p>' +
            table(head, groups, rows) +
            foot("Memory is the whole process, so it mostly reflects the runtime (JVM, V8, CPython). "
                 "Logback's peak comes from requests queuing on virtual threads under load.", all_dates(micro)))
    return WIDTH, 0, body


def cpu_chart(micro):
    rows = [r for r in micro["results"] if r["scenario"] == "fields" and r["logger"] != "plip-3.0.0" and "cpu_ns_per_call" in r]
    rows.sort(key=lambda r: r["cpu_ns_per_call"])
    data = [(f'{name(r["logger"])} <span class="sub">{r["language"]}</span>', r["cpu_ns_per_call"],
             "me" if is_plip(r["logger"]) else "") for r in rows]
    body = (top("benchmarks") + "<h1>CPU time per log line</h1>"
            '<p class="lede">User + system CPU of the whole process per call, across every thread, for one JSON line '
            'with six fields. Lower is better.</p>'
            f'<div class="grid">{bars(data, fmt_ns, 250, 84)}</div>' +
            foot(f"Measured around the timed loop only. Median of {micro['runs']} runs.", all_dates(micro)))
    return WIDTH, 0, body


def latency_chart(app):
    apps, base = app_index(app)
    rows = [r for r in app["results"] if r["logger"] != "none"]
    rows.sort(key=lambda r: r["p99_ms"] - base[r["language"]]["p99_ms"])
    data = [(f'{name(r["id"])} <span class="sub">{r["language"]}</span>', max(0.0, r["p99_ms"] - base[r["language"]]["p99_ms"]),
             "me" if is_plip(r["logger"]) else "") for r in rows]
    body = (top("benchmarks") + "<h1>Tail latency added by logging</h1>"
            '<p class="lede">p99 latency of the checkout service with logging on, minus the same app with logging off. '
            'Lower is better.</p>'
            f'<div class="grid">{bars(data, lambda v: f"+{v:.2f} ms", 250, 84)}</div>' +
            foot(f"One CPU core per server, {app['load']['connections']} connections, median of {app['runs']} runs.", all_dates(app)))
    return WIDTH, 0, body


def memory_chart(app):
    rows = [r for r in app["results"] if r["language"] == "Node.js"]
    rows.sort(key=lambda r: r["peak_rss_mb"])
    data = [(name(r["id"]) if r["logger"] != "none" else "no logging", r["peak_rss_mb"],
             "base" if r["logger"] == "none" else ("me" if is_plip(r["logger"]) else "")) for r in rows]
    body = (top("benchmarks") + "<h1>Memory of a Node.js service under load</h1>"
            '<p class="lede">Peak resident memory of the checkout service during the load test. Lower is better. '
            'Logging adds almost nothing on top of what Node.js itself uses.</p>'
            f'<div class="grid">{bars(data, fmt_mb, 150, 70)}</div>' +
            foot(f"Server process VmHWM, median of {app['runs']} runs.", node_date(app)))
    return WIDTH, 0, body


YES, NO = '<span class="yes">Yes</span>', '<span class="no">No</span>'


def cell(text, note=None, cls="yes"):
    out = f'<span class="{cls}">{text}</span>'
    return out + (f'<span class="note">{note}</span>' if note else "")


def features(micro):
    """Features from each project's docs and package.json, checked 2026-12-23. Speed and memory from the microbenchmark."""
    by = {(r["logger"], r["scenario"]): r for r in micro["results"]}
    f = lambda l: by[(l, "fields")]
    deps = {"plip": 0, "pino": 12, "winston": 27}
    rows = [
        ("Runtime dependencies", *(f'<span class="num">{deps[l]}</span>' for l in ["plip", "pino", "winston"])),
        ("Lines a second, message + 6 fields",
         cell(f'<span class="num">{fmt_rate(f("plip")["ops_per_sec"])}</span>', f'{fmt_rate(f("plip-buffered")["ops_per_sec"])} buffered'),
         cell(f'<span class="num">{fmt_rate(f("pino")["ops_per_sec"])}</span>', f'{fmt_rate(f("pino-sync")["ops_per_sec"])} with sync 8 KB buffer'), f'<span class="num">{fmt_rate(f("winston")["ops_per_sec"])}</span>'),
        ("Peak memory in that run", *(f'<span class="num">{fmt_mb(f(l)["peak_rss_mb"])}</span>' for l in ["plip", "pino", "winston"])),
        ("TypeScript types included", YES, YES, YES),
        ("JSON lines output", YES, YES, YES),
        ("Readable coloured output for development", YES, cell("Separate package", "pino-pretty", "no"), YES),
        ("Child loggers with bound fields", YES, YES, YES),
        ("Runs in the browser", YES, YES, NO),
        ("File output with rotation", YES, cell("Separate package", "pino-roll", "no"), YES),
        ("HTTP output with batching", YES, cell("Separate package", None, "no"), YES),
        ("Redaction of sensitive fields", YES, YES, cell("Custom format", None, "no")),
        ("Transports on a worker thread", NO, YES, NO),
        ("Next.js and React adapters", YES, NO, NO),
    ]
    out = ['<table class="feat"><thead><tr><th></th><th class="me">plip</th><th>pino</th><th>winston</th></tr></thead><tbody>']
    for label, *cells in rows:
        out.append(f"<tr><td>{label}</td>" + "".join(f'<td class="{"me" if i == 0 else ""}">{c}</td>' for i, c in enumerate(cells)) + "</tr>")
    out.append("</tbody></table>")
    body = (top("comparison") + "<h1>plip, pino and winston</h1>"
            '<p class="lede">What each logger does out of the box, with its speed and memory from the benchmarks.</p>'
            + "".join(out) +
            foot("Dependencies count the whole installed tree. \"Separate package\" means an official or common add-on is needed. "
                 f"pino {micro['loggers']['pino']}, winston {micro['loggers']['winston']}.", node_date(micro)))
    return WIDTH, 0, body


def chrome():
    if os.environ.get("CHROME"):
        return os.environ["CHROME"]
    found = sorted(glob.glob(os.path.expanduser(
        "~/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell")))
    if not found:
        sys.exit("headless Chromium not found; set CHROME")
    return found[-1]


def render(html_text, width, height, out_png, paper=None):
    """Renders at 2x. With `paper`, the window is tall and the image is cropped to
    the card, then given a 40 px (80 px at 2x) paper margin on every side."""
    with tempfile.NamedTemporaryFile("w", suffix=".html", delete=False) as f:
        f.write(html_text)
        path = f.name
    try:
        subprocess.run([chrome(), "--headless", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files",
                        f"--window-size={width},{height if paper is None else 2000}", "--force-device-scale-factor=2",
                        "--virtual-time-budget=2000", f"--screenshot={out_png}", f"file://{path}"],
                       check=True, capture_output=True)
        if paper is not None:
            subprocess.run(["magick", out_png, "-bordercolor", paper, "-border", "1", "-trim", "+repage",
                            "-bordercolor", paper, "-border", "80", out_png], check=True)
    finally:
        os.unlink(path)


def main():
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--micro", default=os.path.join(BENCH, "results.json"))
    ap.add_argument("--app", default=os.path.join(BENCH, "app", "results.json"))
    ap.add_argument("--out", default=OUT)
    args = ap.parse_args()
    micro = json.load(open(args.micro))
    app = json.load(open(args.app))
    os.makedirs(args.out, exist_ok=True)
    images = {
        "node-micro": node_micro(micro),
        "languages-micro": micro_languages(micro),
        "languages-app": app_cost(app),
        "node-app": node_app(app),
        "social": social(micro, app),
        "node-table": node_table(micro, app),
        "languages-table": languages_table(micro, app),
        "cpu-micro": cpu_chart(micro),
        "latency-app": latency_chart(app),
        "memory-node-app": memory_chart(app),
        "features": features(micro),
    }
    for key, (w, h, body) in images.items():
        for theme in THEMES:
            out = os.path.join(args.out, f"{key}-{theme}.png")
            fixed = key == "social"
            render(page(theme, w, h, body, fixed), w, h, out, None if fixed else THEMES[theme]["paper"])
            print("wrote", out)


if __name__ == "__main__":
    main()
