#!/usr/bin/env python3
"""Builds one self-contained HTML page comparing plip with pino.

Reads ../results.json, ../app/results.json and compare-facts.json (write counts,
lines that survive each kind of exit, time per line by writer) and writes
../plip-vs-pino.html. Colours and type follow docs/DESIGN.md.
"""
import base64
import html
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
BENCH = os.path.dirname(HERE)
FONTS = os.path.join(os.path.dirname(BENCH), "docs", ".vitepress", "theme", "fonts")
OUT = os.path.join(BENCH, "plip-vs-pino.html")

LOGGERS = ["plip-buffered", "pino-sync", "pino", "pino-buffered", "plip"]
NAMES = {"plip-buffered": "plip, buffered", "plip": "plip, default", "pino": "pino, default",
         "pino-buffered": "pino, async 8 KB", "pino-sync": "pino, sync 8 KB"}
SCENARIOS = [("fields", "Six fields"), ("static", "Message only"), ("child", "Child logger"), ("error", "Error with stack")]

# (feature, plip, pino). A cell is (state, note); state is "yes", "no" or "part".
# Checked on 2027-01-01 against plip's source and pino 10.4.0's code and docs.
FEATURES = [
    ("Setup", [
        ("Runtime dependencies", ("", "0"), ("", "12, counting nested ones")),
        ("TypeScript types included", ("yes", ""), ("yes", "")),
        ("ES module and CommonJS builds", ("yes", ""), ("part", "CommonJS, can be imported from ES modules")),
        ("Runs in the browser", ("yes", ""), ("yes", "")),
        ("Next.js and React adapters", ("yes", ""), ("no", "")),
    ]),
    ("Output", [
        ("JSON lines", ("yes", "Opt in"), ("yes", "Default")),
        ("Coloured, readable output for development", ("yes", "Default"), ("part", "Separate package, pino-pretty")),
        ("Custom colour themes", ("yes", ""), ("part", "Through pino-pretty")),
        ("Several outputs, each with its own levels", ("yes", ""), ("yes", "")),
        ("Write to a file", ("yes", ""), ("yes", "")),
        ("File rotation", ("yes", "By size"), ("part", "Separate package, pino-roll")),
        ("Send batches over HTTP", ("yes", ""), ("part", "Separate package")),
        ("Save logs in browser storage", ("yes", ""), ("no", "")),
        ("Outputs on a worker thread", ("no", ""), ("yes", "")),
    ]),
    ("Fields and errors", [
        ("Child loggers with bound fields", ("yes", ""), ("yes", "")),
        ("Redaction of sensitive fields", ("yes", "By path, from 3.1"), ("yes", "By path")),
        ("Custom serializers per field", ("yes", "From 3.1"), ("yes", "")),
        ("Add computed fields to every line", ("no", ""), ("yes", "mixin")),
        ("Hooks that can change a log call", ("no", ""), ("yes", "")),
        ("Rename the message and error keys", ("no", ""), ("yes", "")),
        ("printf placeholders, such as %d", ("no", ""), ("yes", "")),
        ("Circular references and BigInt don't throw", ("yes", ""), ("yes", "")),
        ("Error causes", ("yes", "Nested objects"), ("yes", "Joined into the message and stack")),
    ]),
    ("Levels", [
        ("Built-in levels", ("", "7, including success and verbose"), ("", "6, including fatal")),
        ("Custom levels", ("yes", "From 3.1"), ("yes", "")),
        ("Change the level of a running logger", ("yes", "setMinLevel(), from 3.1"), ("yes", "")),
        ("Built-in timer", ("yes", "startTimer()"), ("no", "")),
    ]),
    ("Buffering", [
        ("Batched writes", ("yes", "Opt in"), ("yes", "Default when writes overlap")),
        ("Buffer written on a normal exit", ("yes", ""), ("part", "Not with sync: true")),
        ("Buffer written on SIGTERM and SIGINT", ("yes", "From 3.1"), ("no", "Needs your own handler")),
    ]),
]


def feature_rows():
    words = {"yes": "Yes", "no": "No", "part": "Partly", "": ""}

    def cell(state, note):
        if not state:
            return f'<td class="f">{html.escape(note)}</td>'
        note = f"<small>{html.escape(note)}</small>" if note else ""
        return f'<td class="f"><span class="mark {state}">{words[state]}</span>{note}</td>'

    return "".join(
        f'<tbody><tr class="group"><th scope="rowgroup" colspan="3">{title}</th></tr>'
        + "".join(f'<tr><th scope="row">{html.escape(name)}</th>{cell(*plip)}{cell(*pino)}</tr>' for name, plip, pino in rows)
        + "</tbody>" for title, rows in FEATURES)


def load(*path):
    with open(os.path.join(BENCH, *path)) as f:
        return json.load(f)


def rate(n):
    return f"{n / 1e6:.2f}M" if n >= 1e6 else f"{n / 1e3:.0f}k"


def me(logger):
    return " me" if logger.startswith("plip") else ""


def bars(rows, fmt, top=None):
    """rows: (id, label, value, tooltip)"""
    top = top or max(v for _, _, v, _ in rows)
    return '<ul class="bars">' + "".join(
        f'<li class="bar{me(i)}" tabindex="0" data-tip="{html.escape(tip)}"><span>{html.escape(label)}</span>'
        f'<i><b style="width:{v / top * 100:.2f}%"></b></i><span class="num">{fmt(v)}</span></li>'
        for i, label, v, tip in rows) + "</ul>"


def font(name):
    with open(os.path.join(FONTS, name), "rb") as f:
        return base64.b64encode(f.read()).decode()


def main():
    micro, app, facts = load("results.json"), load("app", "results.json"), load("charts", "compare-facts.json")
    m = {(r["logger"], r["scenario"]): r for r in micro["results"]}
    a = {r["id"]: r for r in app["results"]}
    base = a["node-none"]
    pinos = [l for l in LOGGERS if l.startswith("pino")]

    def ratio(scenario):
        best = max(m[(l, scenario)]["ops_per_sec"] for l in pinos)
        return m[("plip-buffered", scenario)]["ops_per_sec"] / best


    def versus(logger):
        """How buffered plip's request rate compares with `logger`'s, in words."""
        gain = (a["plip-buffered"]["rps"] / a[logger]["rps"] - 1) * 100
        if abs(gain) < 2:
            return "about as many requests as"
        return f"{abs(gain):.0f}% {'more' if gain > 0 else 'fewer'} requests than"

    tabs, panels = [], []
    for k, (s, title) in enumerate(SCENARIOS):
        rows = sorted(((l, NAMES[l], m[(l, s)]["ops_per_sec"],
                        f"{NAMES[l]}: {m[(l, s)]['ns_per_op']:,.0f} ns per call, spread ±{m[(l, s)]['spread_pct'] / 2:.0f}%, "
                        f"peak memory {m[(l, s)]['peak_rss_mb']:.0f} MB") for l in LOGGERS), key=lambda r: -r[2])
        tabs.append(f'<button role="tab" id="t-{s}" aria-controls="p-{s}" aria-selected="{str(k == 0).lower()}"'
                    f'{"" if k == 0 else " tabindex=-1"}>{title}</button>')
        panels.append(f'<div role="tabpanel" id="p-{s}" aria-labelledby="t-{s}"{"" if k == 0 else " hidden"}>{bars(rows, rate)}'
                      f'<p class="note">plip, buffered writes {ratio(s):.1f} times as many lines as the fastest pino setup here.</p></div>')

    kept = sorted(((l, NAMES[l], a[l]["rps"] / base["rps"] * 100,
                    f"{NAMES[l]}: {a[l]['rps']:,.0f} requests/sec, p99 {a[l]['p99_ms']:.2f} ms") for l in LOGGERS), key=lambda r: -r[2])

    detail = "".join(
        f'<tr class="{me(l).strip()}"><th scope="row">{NAMES[l]}</th><td>{rate(m[(l, "fields")]["ops_per_sec"])}</td>'
        f'<td>{m[(l, "fields")]["peak_rss_mb"]:.0f} MB</td><td>{facts["writes"][l]:,}</td><td>{a[l]["rps"] / 1000:.1f}k</td>'
        f'<td>+{a[l]["p99_ms"] - base["p99_ms"]:.2f} ms</td><td>{a[l]["peak_rss_mb"]:.0f} MB</td></tr>' for l in LOGGERS)

    why = bars([(i, label, v, f"{label}: {v:,.0f} ns per line") for i, label, v in facts["why"]], lambda v: f"{v:,.0f} ns")

    modes = [("normal", "Normal exit"), ("exit", "process.exit()"), ("throw", "Uncaught error"),
             ("SIGTERM", "SIGTERM, no handler"), ("SIGKILL", "SIGKILL")]

    def kept_cell(l, mode):
        runs = facts["survive"][l][mode]
        lo, hi = min(runs), max(runs)
        text = f"{lo} of 10" if lo == hi else f"{lo} to {hi} of 10"
        return f'<td class="{"lost" if lo < 10 else ""}">{text}</td>'

    survive = "".join(f'<tr class="{me(l).strip()}"><th scope="row">{NAMES[l]}</th>'
                      + f'<td class="{"" if facts["idle"][l] else "lost"}">{"Yes" if facts["idle"][l] else "No"}</td>'
                      + "".join(kept_cell(l, mode) for mode, _ in modes) + "</tr>" for l in LOGGERS)

    page = TEMPLATE
    for key, value in {
        "GEIST_MONO": font("GeistMono-Variable.woff2"), "GEIST": font("Geist-Variable.woff2"),
        "RATIO": f"{ratio('fields'):.1f}", "VSDEFAULT": versus("pino"), "VSSYNC": versus("pino-sync"),
        "TABS": "".join(tabs), "PANELS": "".join(panels), "KEPT": bars(kept, lambda v: f"{v:.0f}%", 100),
        "DETAIL": detail, "FEATURES": feature_rows(), "WHY": why, "MODES": '<th scope="col">Written while<br>idle</th>' + "".join(f'<th scope="col">{t}</th>' for _, t in modes), "SURVIVE": survive,
        "PLIPLINE": html.escape(facts["sample"]["plip"]), "PINOLINE": html.escape(facts["sample"]["pino"]),
        "BASERPS": f"{base['rps'] / 1000:.1f}k", "PINOV": micro["loggers"]["pino"], "NODE": micro["runtimes"]["Node.js"],
        "DATE": micro.get("reruns", {}).get("Node.js", micro)["date"], "CPU": micro["machine"]["cpu"],
        "RUNS": str(micro["runs"]), "APPRUNS": str(app["runs"]),
    }.items():
        page = page.replace("{{" + key + "}}", value)
    assert "{{" not in page
    with open(OUT, "w") as f:
        f.write(page)
    print("wrote", OUT)


TEMPLATE = r"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>plip vs pino</title>
<style>
@font-face{font-family:Geist;src:url(data:font/woff2;base64,{{GEIST}}) format("woff2");font-weight:100 900}
@font-face{font-family:"Geist Mono";src:url(data:font/woff2;base64,{{GEIST_MONO}}) format("woff2");font-weight:100 900}
:root{color-scheme:light;--paper:#F5F4F0;--card:#FFF;--line:#E6E3DC;--ink:#1A1A18;--muted:#6A675E;--bar:#C9C4B8;--fail:#F26B5E}
@media(prefers-color-scheme:dark){:root{color-scheme:dark;--paper:#161615;--card:#1D1D1B;--line:#2B2A27;--ink:#ECEBE5;--muted:#A6A398;--bar:#55534D;--fail:#FF9E8A}}
*{box-sizing:border-box;margin:0;padding:0}
body{background:var(--paper);color:var(--ink);font:16px/1.55 Geist,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:1080px;margin:auto;padding:72px 24px 96px}
h1{font-size:clamp(38px,6vw,64px);line-height:1.04;letter-spacing:-.035em;font-weight:600;max-width:16ch;text-wrap:balance}
h2{font-size:26px;line-height:1.2;letter-spacing:-.025em;font-weight:600;text-wrap:balance}
p{max-width:66ch;color:var(--muted)}
.lede{margin-top:22px;font-size:19px}
section{margin-top:72px;padding-top:28px;border-top:1px solid var(--line)}
section>p{margin-top:10px}
.card{margin-top:26px;background:var(--card);border:1px solid var(--line);padding:26px}
.note{margin-top:20px;font-size:14px}
code,pre,.num,td{font-family:"Geist Mono",monospace;font-variant-numeric:tabular-nums}
code{font-size:.9em;color:var(--ink)}
[role=tablist]{display:flex;flex-wrap:wrap;gap:4px 24px;border-bottom:1px solid var(--line);margin-bottom:24px}
[role=tab]{font:inherit;font-size:15px;color:var(--muted);background:none;border:0;border-bottom:2px solid transparent;padding:8px 0 10px;margin-bottom:-1px;cursor:pointer}
[role=tab]:hover{color:var(--ink)}
[role=tab][aria-selected=true]{color:var(--ink);font-weight:600;border-color:var(--ink)}
:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.bars{list-style:none;display:grid;gap:4px}
.bar{display:grid;grid-template-columns:190px 1fr 76px;gap:16px;align-items:center;padding:6px 0;color:var(--muted);font-size:15px}
.bar i{height:14px;display:block}
.bar b{height:100%;display:block;background:var(--bar)}
.bar .num{text-align:right;font-size:14px}
.bar.me,tr.me th,tr.me td{color:var(--ink);font-weight:600}
.bar.me b{background:var(--ink)}
.bar:hover b{opacity:.8}
.scroll{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:14px;color:var(--muted)}
th,td{padding:11px 0 11px 20px;text-align:right;white-space:nowrap;font-weight:400}
thead th{font-size:13px;vertical-align:bottom;padding-top:0}
th:first-child{text-align:left;padding-left:0;font-size:15px}
tbody tr{border-top:1px solid var(--line)}
td.lost::before{content:"";display:inline-block;width:8px;height:8px;margin-right:8px;background:var(--fail)}
.features th,.features td{white-space:normal;vertical-align:top;text-align:left}
.features th:first-child{width:42%;font-size:15px}
.features thead th{font-size:15px;font-weight:600;color:var(--ink)}
.features td.f{font-family:inherit;font-size:15px;width:29%}
.features tr.group th{padding-top:30px;font-weight:600;color:var(--ink)}
.features tbody:first-of-type tr.group th{padding-top:16px}
.features small{display:block;font-size:13px}
.mark::before{content:"";display:inline-block;width:9px;height:9px;margin-right:9px;border:1px solid var(--muted)}
.mark.yes{color:var(--ink)}.mark.yes::before{background:var(--ink);border-color:var(--ink)}
.mark.part::before{background:linear-gradient(90deg,var(--muted) 50%,transparent 50%)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:26px}
.two .card{margin:0;min-width:0}
.two h3{font-size:16px;font-weight:600}
pre{margin-top:14px;font-size:13px;line-height:1.6;overflow-x:auto;color:var(--ink)}
pre.wrap{white-space:pre-wrap;overflow-wrap:anywhere;color:var(--muted)}
.two ul{margin:14px 0 0 18px;color:var(--muted)}.two li{margin-top:8px}
#tip{position:fixed;pointer-events:none;background:var(--ink);color:var(--paper);font-size:13px;line-height:1.4;padding:8px 11px;max-width:300px;z-index:9;opacity:0}
#tip.on{opacity:1}
footer{margin-top:72px;padding-top:24px;border-top:1px solid var(--line);font-size:14px}
@media(max-width:700px){main{padding-top:44px}.two{grid-template-columns:1fr}.bar{grid-template-columns:1fr 64px;gap:4px 12px}.bar i{grid-column:1/-1;grid-row:2}.card{padding:20px}.features th,.features td{padding-left:12px}}
</style></head><body><main>
<header>
<h1>plip and pino, measured side by side</h1>
<p class="lede">With buffering on, plip writes {{RATIO}} times as many six-field log lines as the fastest pino setup tested. In an HTTP service that logs every request, it serves {{VSDEFAULT}} default pino and {{VSSYNC}} pino with a sync 8 KB buffer. With its own default settings, plip is no faster than pino.</p>
</header>

<section><h2>Log lines per second</h2>
<p>JSON lines written to a file on disk in a tight loop. Longer is better. Each tab has its own scale.</p>
<div class="card"><div role="tablist" aria-label="Scenario">{{TABS}}</div>{{PANELS}}</div></section>

<section><h2>Inside a real service</h2>
<p>Throughput a checkout endpoint keeps when it logs every request, compared with the same app without logging ({{BASERPS}} requests per second on one CPU core).</p>
<div class="card">{{KEPT}}<p class="note">This test varies between runs. In eight more back-to-back pairs, buffered plip beat sync 8 KB pino every time, by 5% to 27% (median 9%). In an earlier session pino was ahead by about 5% in two rounds.</p></div></section>

<section><h2>All the numbers</h2>
<p>The first three columns come from the six-field loop, the last three from the service.</p>
<div class="card scroll"><table><thead><tr><th scope="col">Setup</th><th scope="col">Lines/sec</th><th scope="col">Peak memory</th><th scope="col">Writes for<br>20,000 lines</th><th scope="col">Requests/sec</th><th scope="col">p99 added</th><th scope="col">Service<br>memory</th></tr></thead><tbody>{{DETAIL}}</tbody></table></div></section>

<section><h2>Where the time goes</h2>
<p>Both loggers batch, so the number of writes does not explain the gap. pino's writer, sonic-boom, calls <code>Buffer.byteLength</code> on the whole pending chunk each time a line is added. Replacing that with a running count makes pino faster. plip checks <code>text.length</code>, which is already known.</p>
<div class="card">{{WHY}}<p class="note">Time per six-field line, median of 5 runs, from a separate test. The patched writer is an experiment and is not part of pino.</p></div></section>

<section><h2>What you can lose</h2>
<p>Each process logs 10 lines, then ends right away. The table shows how many reached the file, over 3 runs. The first column is a separate test: 10 lines logged, then 2.5 seconds of nothing.</p>
<div class="card scroll"><table><thead><tr><th scope="col">Setup</th>{{MODES}}</tr></thead><tbody>{{SURVIVE}}</tbody></table></div>
<p class="note">This is the worst case, because the process ends in the same instant as the logging. Docker and Kubernetes stop containers with SIGTERM. plip writes its buffer on SIGTERM and SIGINT from version 3.1. In 3.0.1 that cell is 0 of 10. Nothing can catch SIGKILL.</p>
<p class="note">The two 8 KB pino setups wait until 8 KB has collected. <code>periodicFlush</code> limits that wait. With <code>sync: true</code>, pino also needs its own <code>flushSync()</code> on exit, and its documentation pairs <code>minLength</code> with <code>sync: false</code>.</p></section>

<section><h2>Features</h2>
<p>What each logger does by itself. Partly means it needs another package or covers only some cases.</p>
<div class="card scroll"><table class="features"><thead><tr><th scope="col">Feature</th><th scope="col">plip</th><th scope="col">pino</th></tr></thead>{{FEATURES}}</table></div></section>

<section><h2>Setup and output</h2>
<div class="two">
<div class="card"><h3>plip, buffered</h3><pre>const log = createPlip({
  enableStructuredOutput: true,
  enableTimestamp: true,
  bufferOutput: true,
})

log.info('request handled', { status: 200 })</pre><pre class="wrap">{{PLIPLINE}}</pre></div>
<div class="card"><h3>pino, sync 8 KB</h3><pre>const log = pino(
  { timestamp: pino.stdTimeFunctions.isoTime },
  pino.destination({ minLength: 8192, sync: true }),
)
// also needed: flushSync() on exit

log.info({ status: 200 }, 'request handled')</pre><pre class="wrap">{{PINOLINE}}</pre></div>
</div></section>

<section><h2>Which one to use</h2>
<div class="two">
<div class="card"><h3>plip fits when</h3><ul><li>a Node.js service logs a lot and you want buffering that cleans up after itself</li><li>you want readable coloured output in development without a second package</li><li>you want no runtime dependencies</li></ul></div>
<div class="card"><h3>pino fits when</h3><ul><li>you want transports on a worker thread</li><li>you need hooks, computed fields or other ways to change each log call</li><li>you rely on its larger set of plugins and its years of production use</li></ul></div>
</div></section>

<footer><p>Measured {{DATE}} on {{CPU}}, Node.js {{NODE}}, pino {{PINOV}}, plip 3.0.1 (the exit table uses 3.1.0). Median of {{RUNS}} runs for the loop and {{APPRUNS}} for the service. One laptop, and measured by plip's author, so run <code>benchmarks/</code> yourself before relying on it.</p></footer>
</main><div id="tip" role="tooltip"></div>
<script>
const tabs=[...document.querySelectorAll('[role=tab]')]
const pick=t=>{for(const x of tabs){const on=x===t;x.setAttribute('aria-selected',on);x.tabIndex=on?0:-1;document.getElementById(x.getAttribute('aria-controls')).hidden=!on}}
tabs.forEach((t,i)=>{t.onclick=()=>pick(t);t.onkeydown=e=>{const d=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;if(d){const n=tabs[(i+d+tabs.length)%tabs.length];pick(n);n.focus()}}})
const tip=document.getElementById('tip')
const show=(el,x,y)=>{tip.textContent=el.dataset.tip;tip.classList.add('on');tip.style.left=Math.max(8,Math.min(x+14,innerWidth-tip.offsetWidth-8))+'px';tip.style.top=Math.max(8,y-tip.offsetHeight-12)+'px'}
const hide=()=>tip.classList.remove('on')
document.querySelectorAll('[data-tip]').forEach(el=>{el.onpointermove=e=>show(el,e.clientX,e.clientY);el.onpointerleave=hide;el.onfocus=()=>{const r=el.getBoundingClientRect();show(el,r.left,r.top)};el.onblur=hide})
</script></body></html>
"""

if __name__ == "__main__":
    main()
