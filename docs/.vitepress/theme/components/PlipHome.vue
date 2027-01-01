<script setup lang="ts">
import { ref } from 'vue'
import { withBase } from 'vitepress'
import HalftoneTitle from './HalftoneTitle.vue'
import MarkPrint from './MarkPrint.vue'
import { version } from '../../../../packages/npm/package.json'

const INSTALL = 'npm i @ru-dr/plip'
const copied = ref(false)
const copy = async () => {
  try {
    await navigator.clipboard.writeText(INSTALL)
    copied.value = true
    setTimeout(() => (copied.value = false), 1600)
  } catch {}
}

const mode = ref<'text' | 'json'>('text')

// From benchmarks/results.json and benchmarks/app/results.json (Node.js rows, 2026-12-30): JSON lines to a file on disk.
const BENCH = [
  {
    title: 'Lines a second, message + 6 fields',
    unit: 'rate',
    rows: [
      { name: 'plip, buffered', value: 1_190_000, me: true },
      { name: 'pino, sync 8 KB', value: 542_000 },
      { name: 'plip', value: 428_000, me: true },
      { name: 'pino', value: 420_000 },
      { name: 'winston', value: 142_000 },
    ],
  },
  {
    title: 'Lines a second, error with stack trace',
    unit: 'rate',
    rows: [
      { name: 'plip, buffered', value: 1_180_000, me: true },
      { name: 'pino, sync 8 KB', value: 422_000 },
      { name: 'plip', value: 414_000, me: true },
      { name: 'pino', value: 340_000 },
      { name: 'winston', value: 152_000 },
    ],
  },
  {
    title: 'Peak memory, lower is better',
    unit: 'mb',
    rows: [
      { name: 'plip', value: 70, me: true },
      { name: 'pino, sync 8 KB', value: 74 },
      { name: 'pino', value: 177 },
      { name: 'winston', value: 517 },
    ],
  },
  {
    title: 'Throughput an HTTP service keeps with every request logged',
    unit: 'pct',
    rows: [
      { name: 'plip, buffered', value: 86, me: true },
      { name: 'pino, sync 8 KB', value: 79 },
      { name: 'pino', value: 67 },
      { name: 'plip', value: 66, me: true },
      { name: 'winston', value: 55 },
    ],
  },
]
const STATS = [
  { value: '2.2', unit: '×', label: 'faster than pino’s best setup' },
  { value: '60', unit: '%', label: 'less memory than default pino' },
  { value: '0', unit: '', label: 'dependencies' },
]
const groupMax = (rows: { value: number }[]) => Math.max(...rows.map((r) => r.value))
const fmt = (n: number, unit: string) =>
  unit === 'mb' ? `${n} MB` : unit === 'pct' ? `${n}%` : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : `${Math.round(n / 1e3)}k`

const NEXT = [
  { title: 'Getting started', body: 'Install, create a logger, write the first line.', link: '/guide/' },
  { title: 'Configuration', body: 'Every option, its default, and when to change it.', link: '/guide/configuration' },
  { title: 'Transports', body: 'Console, file, remote and browser storage.', link: '/api/transports' },
  { title: 'Integrations', body: 'Express, Fastify, Next.js, NestJS, testing, Docker.', link: '/integration/express' },
  { title: 'Migrating to 3.0', body: 'What changed from 2.x and what to update.', link: '/guide/migration-v3' },
]
</script>

<template>
  <div class="ph">
    <section class="hero">
      <div class="hero-copy">
        <h1 class="hero-title">
          <HalftoneTitle :lines="['Logs worth', 'reading.']" :max="240" />
        </h1>
        <div class="hero-foot">
          <a class="release" :href="withBase('/guide/migration-v3')">
            <span class="release-dot p-round" aria-hidden="true" />
            <span class="release-ver">v{{ version }}</span>
            <span class="release-note">What changed in 3.0</span>
            <svg class="arrow" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.4" />
            </svg>
          </a>
          <p class="lede">
            Plip is a TypeScript logger. It prints coloured lines you can read at a glance while you build, and one flat JSON
            record per call once you ship. Same calls, either way.
          </p>
          <div class="actions">
            <a class="btn btn-ink" :href="withBase('/guide/')">Get started</a>
            <button class="install" type="button" @click="copy" :aria-label="`Copy ${INSTALL}`">
              <span class="prompt">$</span>
              <span class="install-cmd">{{ INSTALL }}</span>
              <span class="install-state">{{ copied ? 'Copied' : 'Copy' }}</span>
            </button>
          </div>
        </div>
      </div>
      <div class="hero-art">
        <MarkPrint />
      </div>
      <div class="proof">
        <dl class="stats">
          <div v-for="st in STATS" :key="st.label" class="stat">
            <dt>{{ st.value }}<span class="unit">{{ st.unit }}</span></dt>
            <dd>{{ st.label }}</dd>
          </div>
        </dl>
        <a class="proof-note" :href="withBase('/guide/benchmarks')">
          Buffered output, Node.js. See the benchmarks
          <svg class="arrow" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.4" />
          </svg>
        </a>
      </div>
    </section>

    <section class="sec row">
      <div class="head">
        <h2>One call, two outputs.</h2>
        <p>
          Write the call once. While you build, Plip prints a line for people. Turn on structured output and the same call
          writes one JSON record for machines.
        </p>
        <p class="note">Both outputs are real Plip {{ version }} output.</p>
      </div>
      <div class="window">
        <div class="window-bar">
          <span class="file">server.ts</span>
        </div>
        <pre class="window-code"><code><span class="t-k">import</span> { createPlip } <span class="t-k">from</span> <span class="t-s">'@ru-dr/plip'</span>

<span class="t-k">const</span> log = createPlip()

log.info(<span class="t-s">'Server listening'</span>, { port: <span class="t-s">3000</span> })
log.success(<span class="t-s">'Connected to database'</span>, { pool: <span class="t-s">10</span>, ms: <span class="t-s">42</span> })
log.warn(<span class="t-s">'Slow query'</span>, { table: <span class="t-s">'orders'</span>, ms: <span class="t-s">812</span> })
log.error(<span class="t-s">'Payment failed'</span>, <span class="t-k">new</span> Error(<span class="t-s">'card declined'</span>))</code></pre>
        <div class="window-bar window-bar-mid" role="tablist" aria-label="Output format">
          <button
            type="button"
            role="tab"
            :aria-selected="mode === 'text'"
            :class="['seg', { on: mode === 'text' }]"
            @click="mode = 'text'"
          >
            Terminal
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="mode === 'json'"
            :class="['seg', { on: mode === 'json' }]"
            @click="mode = 'json'"
          >
            JSON
          </button>
          <span class="bar-hint">{{ mode === 'text' ? 'createPlip()' : 'createPlip({ enableStructuredOutput: true })' }}</span>
        </div>
        <div class="window-out">
          <pre v-show="mode === 'text'" class="out"><code><span class="lv lv-info">[INFO]</span> <span class="dim">Server listening {</span>
  <span class="key">"port":</span> <span class="num">3000</span>
<span class="dim">}</span>
<span class="lv lv-success">[SUCCESS]</span> <span class="dim">Connected to database {</span>
  <span class="key">"pool":</span> <span class="num">10</span><span class="dim">,</span>
  <span class="key">"ms":</span> <span class="num">42</span>
<span class="dim">}</span>
<span class="lv lv-warn">[WARN]</span> <span class="dim">Slow query {</span>
  <span class="key">"table":</span> <span class="str">"orders"</span><span class="dim">,</span>
  <span class="key">"ms":</span> <span class="num">812</span>
<span class="dim">}</span>
<span class="lv lv-error">[ERROR]</span> <span class="dim">Payment failed Error: card declined
    at checkout (src/pay.ts:41:9)</span></code></pre>
          <pre v-show="mode === 'json'" class="out out-json"><code><span class="j-p">{</span><span class="key">"level"</span><span class="j-p">:</span><span class="str">"info"</span><span class="j-p">,</span><span class="key">"message"</span><span class="j-p">:</span><span class="str">"Server listening"</span><span class="j-p">,</span><span class="key">"port"</span><span class="j-p">:</span><span class="num">3000</span><span class="j-p">}</span>
<span class="j-p">{</span><span class="key">"level"</span><span class="j-p">:</span><span class="str">"success"</span><span class="j-p">,</span><span class="key">"message"</span><span class="j-p">:</span><span class="str">"Connected to database"</span><span class="j-p">,</span><span class="key">"pool"</span><span class="j-p">:</span><span class="num">10</span><span class="j-p">,</span><span class="key">"ms"</span><span class="j-p">:</span><span class="num">42</span><span class="j-p">}</span>
<span class="j-p">{</span><span class="key">"level"</span><span class="j-p">:</span><span class="str">"warn"</span><span class="j-p">,</span><span class="key">"message"</span><span class="j-p">:</span><span class="str">"Slow query"</span><span class="j-p">,</span><span class="key">"table"</span><span class="j-p">:</span><span class="str">"orders"</span><span class="j-p">,</span><span class="key">"ms"</span><span class="j-p">:</span><span class="num">812</span><span class="j-p">}</span>
<span class="j-p">{</span><span class="key">"level"</span><span class="j-p">:</span><span class="str">"error"</span><span class="j-p">,</span><span class="key">"message"</span><span class="j-p">:</span><span class="str">"Payment failed"</span><span class="j-p">,</span><span class="key">"err"</span><span class="j-p">:{</span><span class="key">"name"</span><span class="j-p">:</span><span class="str">"Error"</span><span class="j-p">,</span><span class="key">"message"</span><span class="j-p">:</span><span class="str">"card declined"</span><span class="j-p">,</span><span class="key">"stack"</span><span class="j-p">:</span><span class="str">"Error: card declined\n    at checkout (src/pay.ts:41:9)"</span><span class="j-p">}}</span></code></pre>
        </div>
      </div>
    </section>

    <section class="sec">
      <div class="head head-wide">
        <h2>The parts you reach for.</h2>
        <p>Each sample below is the real call and what Plip prints for it.</p>
      </div>
      <div class="feats">
        <article class="feat">
          <h3>Context that follows the logger</h3>
          <p>withContext() returns a logger that adds the same fields to every line it writes.</p>
          <pre class="sample"><code>log.withContext({ userId: <span class="t-s">42</span> })
   .info(<span class="t-s">'Order created'</span>, { orderId: <span class="t-s">1042</span> })</code></pre>
          <pre class="sample sample-out"><code><span class="j-p">{</span><span class="key">"level"</span><span class="j-p">:</span><span class="str">"info"</span><span class="j-p">,</span><span class="key">"message"</span><span class="j-p">:</span><span class="str">"Order created"</span><span class="j-p">,</span><span class="key">"userId"</span><span class="j-p">:</span><span class="num">42</span><span class="j-p">,</span><span class="key">"orderId"</span><span class="j-p">:</span><span class="num">1042</span><span class="j-p">}</span></code></pre>
        </article>
        <article class="feat">
          <h3>Timing built in</h3>
          <p>startTimer() returns a timer. end() logs how long the work took.</p>
          <pre class="sample"><code><span class="t-k">const</span> t = log.startTimer(<span class="t-s">'db query'</span>)
<span class="t-k">await</span> db.query(sql)
t.end()</code></pre>
          <pre class="sample sample-out"><code><span class="lv lv-info">[INFO]</span> <span class="dim">Timer "db query" completed in 41.40ms</span></code></pre>
        </article>
        <article class="feat">
          <h3>Errors go to stderr</h3>
          <p>On Node and Bun, error and warn write to stderr and the rest to stdout, so a shell or collector can split them.</p>
          <pre class="sample"><code><span class="t-k">$</span> node server.js 2&gt; errors.log</code></pre>
          <pre class="sample sample-out"><code><span class="dim">errors.log</span>
<span class="lv lv-warn">[WARN]</span> <span class="dim">Slow query {…}</span>
<span class="lv lv-error">[ERROR]</span> <span class="dim">Payment failed Error: card declined</span></code></pre>
        </article>
        <article class="feat">
          <h3>Transports</h3>
          <p>Send lines to console, file, a remote endpoint or browser storage. The file queue is bounded by maxQueueSize.</p>
          <pre class="sample"><code>log.addTransport(<span class="t-k">new</span> FileTransport({
  name: <span class="t-s">'file'</span>,
  filename: <span class="t-s">'./logs/app.log'</span>,
  level: [<span class="t-s">'warn'</span>, <span class="t-s">'error'</span>]
}))</code></pre>
        </article>
      </div>
      <p class="also">
        Also included: <a :href="withBase('/guide/ssr-csr')">server and browser presets</a>,
        <a :href="withBase('/integration/nextjs')">Next.js and React adapters</a>, and TypeScript types throughout. Level
        methods return Promise&lt;void&gt;, so no-floating-promises can flag a call you meant to await.
      </p>
    </section>

    <section class="sec row">
      <div class="head">
        <h2>Fast enough to leave on.</h2>
        <p>
          By default, plip keeps pace with pino. Turn on <code>bufferOutput</code> and it writes nearly three times as many
          lines as default pino, and 2.2 times as many as the fastest pino setup we found.
        </p>
        <p class="note">
          Node.js, JSON lines to a file on disk, median of five runs, each logger in a fresh process. The service is the same
          checkout app on one CPU core with logging off and on.
          <a :href="withBase('/guide/benchmarks')">All results and other languages</a>
        </p>
      </div>
      <div class="bench">
        <div v-for="g in BENCH" :key="g.title" class="bench-group">
          <p class="group-title">{{ g.title }}</p>
          <ul class="bars">
            <li v-for="r in g.rows" :key="r.name" :class="{ me: r.me }">
              <span class="bar-name">{{ r.name }}</span>
              <span class="bar-track"><span class="bar" :style="{ width: `${(r.value / groupMax(g.rows)) * 100}%` }" /></span>
              <span class="bar-val">{{ fmt(r.value, g.unit) }}</span>
            </li>
          </ul>
        </div>
      </div>
    </section>

    <section class="sec row">
      <div class="head">
        <h2>Read the docs.</h2>
        <p>Start with the guide, or jump to the part you need.</p>
      </div>
      <ul class="rows">
        <li v-for="n in NEXT" :key="n.link">
          <a :href="withBase(n.link)">
            <span class="row-title">{{ n.title }}</span>
            <span class="row-body">{{ n.body }}</span>
            <svg class="arrow" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.4" />
            </svg>
          </a>
        </li>
      </ul>
    </section>

    <section class="close">
      <div class="close-copy">
        <h2 class="close-title">
          <HalftoneTitle :lines="['Start logging.']" :max="150" />
        </h2>
        <div class="actions">
          <a class="btn btn-ink" :href="withBase('/guide/')">Get started</a>
          <a class="btn btn-line" href="https://github.com/ru-dr/plip" target="_blank" rel="noreferrer">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path
                fill="currentColor"
                d="M12 .5a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2.2c-3.3.7-4-1.4-4-1.4-.6-1.4-1.4-1.8-1.4-1.8-1.1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.7 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 6 .4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .5Z"
              />
            </svg>
            View on GitHub
          </a>
        </div>
      </div>
      <div class="close-art">
        <MarkPrint variant="one" />
      </div>
    </section>
  </div>
</template>

<style scoped>
.ph {
  --gutter: clamp(20px, 3vw, 40px);
  --gap: clamp(24px, 4vw, 72px);
  max-width: var(--vp-layout-max-width);
  margin: 0 auto;
  padding: 0 var(--gutter);
  color: var(--p-ink);
}

.hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--gap);
  grid-template-rows: minmax(0, 1fr) auto;
  row-gap: 32px;
  min-height: min(calc(100svh - var(--vp-nav-height)), 860px);
  padding: clamp(32px, 4vw, 56px) 0 clamp(48px, 6vw, 80px);
}

.hero-copy {
  grid-column: 1;
  grid-row: 1 / span 2;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 56px;
  min-width: 0;
}

.hero-title,
.close-title {
  margin: 0;
  font-size: inherit;
  line-height: 1;
}

.hero-foot {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 24px;
  max-width: 500px;
}

.proof {
  grid-column: 2;
  grid-row: 2;
  align-self: end;
}
.stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 24px;
  margin: 0;
}
.stat {
  padding-top: 16px;
  border-top: 1px solid var(--p-ink);
}
.stat dt {
  font-size: clamp(40px, 4.2vw, 60px);
  font-weight: 600;
  letter-spacing: -0.045em;
  line-height: 0.95;
  color: var(--p-ink);
  font-variant-numeric: tabular-nums;
}
.stat .unit {
  margin-left: 2px;
  font-size: 0.55em;
  letter-spacing: -0.02em;
  color: var(--p-bubble);
}
.stat dd {
  margin: 10px 0 0;
  font-size: 14px;
  line-height: 1.35;
  color: var(--p-muted);
}
.proof-note {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 18px;
  font-size: 12.5px;
  color: var(--p-faint);
  text-decoration: none;
  transition: color 0.25s var(--p-ease);
}
.proof-note:hover,
.proof-note:hover .arrow {
  color: var(--p-ink);
}
.proof-note:hover .arrow {
  transform: translateX(3px);
}

.release {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-size: 13.5px;
  color: var(--p-ink);
  text-decoration: none;
}

.release-dot {
  position: relative;
  width: 8px;
  height: 8px;
  border-radius: 50% !important;
  background: var(--p-bubble);
}

.release-dot::after {
  content: '';
  position: absolute;
  inset: -4px;
  border-radius: 50% !important;
  border: 1px solid var(--p-bubble);
  opacity: 0;
  animation: ping 2.6s var(--p-ease) infinite;
}

@keyframes ping {
  0% {
    transform: scale(0.4);
    opacity: 0.9;
  }
  70%,
  100% {
    transform: scale(1.6);
    opacity: 0;
  }
}

.release-ver {
  font-family: var(--vp-font-family-mono);
  font-size: 12.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.release-note {
  padding-left: 10px;
  border-left: 1px solid var(--p-line);
  color: var(--p-muted);
  transition: color 0.25s var(--p-ease);
}

.arrow {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--p-faint);
  transition: transform 0.35s var(--p-ease), color 0.35s var(--p-ease);
}

.release:hover .release-note,
.release:hover .arrow {
  color: var(--p-ink);
}
.release:hover .arrow {
  transform: translateX(3px);
}

.lede {
  margin: 0;
  font-size: 17px;
  line-height: 1.6;
  color: var(--p-muted);
  text-wrap: pretty;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  gap: 10px;
}

.btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 46px;
  padding: 0 22px;
  font-size: 14.5px;
  font-weight: 550;
  border: 1px solid var(--p-ink);
  text-decoration: none;
  transition: background-color 0.25s var(--p-ease), color 0.25s var(--p-ease);
}
.btn-ink {
  background: var(--p-ink);
  color: var(--p-paper);
}
.btn-ink:hover {
  background: transparent;
  color: var(--p-ink);
}
.btn-line {
  background: transparent;
  color: var(--p-ink);
}
.btn-line:hover {
  background: var(--p-ink);
  color: var(--p-paper);
}

.install {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  height: 46px;
  padding: 0 16px;
  border: 1px solid var(--p-line);
  background: var(--p-card);
  font-family: var(--vp-font-family-mono);
  font-size: 13px;
  color: var(--p-ink);
  cursor: pointer;
  transition: border-color 0.25s var(--p-ease);
}
.install:hover {
  border-color: var(--p-ink);
}
.prompt {
  color: var(--p-faint);
}
.install-state {
  margin-left: 8px;
  min-width: 46px;
  text-align: right;
  font-family: var(--vp-font-family-base);
  font-size: 12px;
  color: var(--p-faint);
}
.install:hover .install-state {
  color: var(--p-ink);
}

.hero-art {
  grid-column: 2;
  grid-row: 1;
  min-height: 320px;
}

.sec {
  padding-top: clamp(96px, 11vw, 168px);
}

.row {
  display: grid;
  grid-template-columns: minmax(0, 4fr) minmax(0, 7fr);
  gap: var(--gap);
  align-items: start;
}

.head h2 {
  margin: 0 0 16px;
  font-size: clamp(2rem, 1.3rem + 2.4vw, 3.25rem);
  font-weight: 600;
  line-height: 1;
  letter-spacing: -0.035em;
  text-wrap: balance;
}

.head p {
  margin: 0;
  font-size: 16.5px;
  line-height: 1.6;
  color: var(--p-muted);
  max-width: 44ch;
  text-wrap: pretty;
}

.head .note {
  margin-top: 16px;
  font-size: 13.5px;
  color: var(--p-faint);
}
.head .note a {
  display: block;
  margin-top: 8px;
  color: var(--p-ink);
  text-decoration: underline;
  text-decoration-color: var(--p-line);
  text-underline-offset: 3px;
}
.head .note a:hover {
  text-decoration-color: var(--p-ink);
}

.row .head {
  position: sticky;
  top: calc(var(--vp-nav-height) + 32px);
}

.head-wide {
  margin-bottom: clamp(32px, 4vw, 56px);
}
.head-wide p {
  max-width: 60ch;
}

.window {
  background: var(--p-card);
  border: 1px solid var(--p-line);
  min-width: 0;
}

.window-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 44px;
  padding: 0 8px 0 18px;
  border-bottom: 1px solid var(--p-line);
}

.window-bar-mid {
  border-top: 1px solid var(--p-line);
  padding-left: 8px;
}

.file {
  font-family: var(--vp-font-family-mono);
  font-size: 12px;
  color: var(--p-faint);
}

.seg {
  height: 30px;
  padding: 0 12px;
  font-size: 13px;
  font-weight: 500;
  color: var(--p-muted);
  background: transparent;
  border: 0;
  cursor: pointer;
  transition: color 0.2s var(--p-ease), background-color 0.2s var(--p-ease);
}
.seg:hover {
  color: var(--p-ink);
}
.seg.on {
  background: var(--p-paper);
  color: var(--p-ink);
}

.bar-hint {
  margin-left: auto;
  padding-right: 10px;
  font-family: var(--vp-font-family-mono);
  font-size: 11.5px;
  color: var(--p-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

pre {
  margin: 0;
  font-family: var(--vp-font-family-mono);
  font-size: 13px;
  line-height: 1.75;
  overflow-x: auto;
}

.window-code {
  padding: 20px 22px;
}

.window-out {
  min-height: 300px;
  background: var(--p-paper);
}
.window-out .out {
  padding: 20px 22px;
}

.out-json {
  white-space: pre;
}

.t-k {
  color: var(--p-muted);
}
.t-s {
  color: var(--p-code-accent);
}

.lv {
  font-weight: 600;
}
.lv-info {
  color: var(--p-lv-info);
}
.lv-success {
  color: var(--p-lv-success);
}
.lv-warn {
  color: var(--p-lv-warn);
}
.lv-error {
  color: var(--p-lv-error);
}
.dim,
.j-p {
  color: var(--p-muted);
}
.key {
  color: var(--p-lv-key);
}
.num {
  color: var(--p-lv-warn);
}
.str {
  color: var(--p-lv-success);
}

.feats {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  border-top: 1px solid var(--p-line);
}

.feat {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 32px var(--gap) 36px 0;
}
.feat:nth-child(2n) {
  padding: 32px 0 36px var(--gap);
  border-left: 1px solid var(--p-line);
}
.feat:nth-child(n + 3) {
  border-top: 1px solid var(--p-line);
}

.feat h3 {
  margin: 0 0 8px;
  font-size: 19px;
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.25;
}

.feat p {
  margin: 0 0 20px;
  font-size: 15px;
  line-height: 1.6;
  color: var(--p-muted);
  max-width: 52ch;
}

.sample {
  padding: 14px 16px;
  font-size: 12.5px;
  line-height: 1.7;
  background: var(--p-card);
  border: 1px solid var(--p-line);
}

.sample-out {
  background: transparent;
  border-top: 0;
  white-space: pre;
}

.also {
  margin: 0;
  padding-top: 24px;
  border-top: 1px solid var(--p-line);
  font-size: 14.5px;
  line-height: 1.6;
  color: var(--p-muted);
}
.also a {
  color: var(--p-ink);
  text-decoration: underline;
  text-decoration-color: var(--p-line);
  text-underline-offset: 3px;
}
.also a:hover {
  text-decoration-color: var(--p-ink);
}

.bench {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 48px clamp(24px, 3vw, 48px);
  min-width: 0;
}

.group-title {
  margin: 0 0 14px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--p-line);
  font-size: 13px;
  font-weight: 500;
  color: var(--p-muted);
}

.bars {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 12px;
}

.bars li {
  display: grid;
  grid-template-columns: 104px 1fr 56px;
  align-items: center;
  gap: 12px;
  font-size: 14px;
  color: var(--p-muted);
}

.bar-track {
  display: block;
  height: 10px;
}
.bar {
  display: block;
  height: 100%;
  background: var(--p-line);
}
.bars li.me {
  color: var(--p-ink);
  font-weight: 600;
}
.bars li.me .bar {
  background: var(--p-ink);
}

.bar-val {
  text-align: right;
  font-family: var(--vp-font-family-mono);
  font-size: 12.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.rows {
  list-style: none;
  margin: 0;
  padding: 0;
  border-top: 1px solid var(--p-line);
}
.rows li {
  border-bottom: 1px solid var(--p-line);
}
.rows a {
  display: grid;
  grid-template-columns: minmax(150px, 2fr) 3fr 14px;
  align-items: center;
  gap: 20px;
  padding: 20px 0;
  color: var(--p-ink);
  text-decoration: none;
}
.row-title {
  font-size: 16px;
  font-weight: 550;
  letter-spacing: -0.01em;
}
.row-body {
  font-size: 14.5px;
  color: var(--p-muted);
}
.rows a:hover .arrow {
  transform: translateX(4px);
  color: var(--p-ink);
}
.rows a:hover .row-title {
  text-decoration: underline;
  text-underline-offset: 4px;
  text-decoration-thickness: 1px;
}

.close {
  display: grid;
  grid-template-columns: minmax(0, 7fr) minmax(0, 4fr);
  gap: var(--gap);
  align-items: center;
  padding: clamp(112px, 13vw, 184px) 0 clamp(56px, 7vw, 96px);
}
.close-copy {
  display: flex;
  flex-direction: column;
  gap: 32px;
  min-width: 0;
}
.close-art {
  height: clamp(220px, 24vw, 340px);
}

@media (max-width: 1024px) {
  .row {
    grid-template-columns: 1fr;
    gap: 32px;
  }
  .row .head {
    position: static;
  }
}

@media (max-width: 860px) {
  .bench {
    grid-template-columns: 1fr;
  }
  .hero,
  .close {
    grid-template-columns: 1fr;
  }
  .hero {
    grid-template-rows: none;
    min-height: 0;
    gap: 40px;
  }
  .hero-copy,
  .hero-art,
  .proof {
    grid-column: auto;
    grid-row: auto;
  }
  .proof {
    order: 1;
  }
  .hero-art {
    order: 2;
  }
  .hero-art {
    min-height: 0;
    height: min(86vw, 520px);
  }
  .feats {
    grid-template-columns: 1fr;
  }
  .feat,
  .feat:nth-child(2n) {
    padding: 28px 0 32px;
    border-left: 0;
  }
  .feat:nth-child(n + 2) {
    border-top: 1px solid var(--p-line);
  }
}

@media (max-width: 560px) {
  .bar-hint {
    display: none;
  }
  .rows a {
    grid-template-columns: 1fr 14px;
    gap: 4px 16px;
  }
  .row-body {
    grid-column: 1;
    grid-row: 2;
  }
  .rows .arrow {
    grid-column: 2;
    grid-row: 1 / span 2;
  }
  .bars li {
    grid-template-columns: 96px 1fr 52px;
    gap: 10px;
  }
  .install-cmd {
    font-size: 12px;
  }
}
</style>
