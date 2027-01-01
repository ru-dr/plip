// Dummy checkout service. Usage: PORT=8080 node app.mjs <none|plip|plip-buffered|pino|pino-buffered|pino-sync|winston>
// Every request gets a child logger bound to its trace id and logs one line with
// six fields; every 50th request also logs an error with a fresh stack trace.
import http from 'node:http';

const loggerName = process.argv[2];

async function makeRoot(name) {
  if (name === 'none') return null;
  if (name === 'plip' || name === 'plip-buffered') {
    const { createPlip } = await import('@ru-dr/plip');
    const l = createPlip({
      enableStructuredOutput: true, enableColors: false, enableTimestamp: true, minLevel: 'info',
      ...(name === 'plip-buffered' ? { bufferOutput: true } : {}),
    });
    // Exiting through process.exit() runs plip's exit hook, which writes the buffer.
    if (name === 'plip-buffered') process.on('SIGTERM', () => process.exit(0));
    return (bound) => {
      const c = l.child(bound);
      return { info: (m, f) => c.info(m, f), error: (m, e) => c.error(m, e) };
    };
  }
  if (name === 'pino' || name === 'pino-buffered' || name === 'pino-sync') {
    const { default: pino } = await import('pino');
    const dest = name === 'pino' ? undefined : pino.destination({ dest: 1, minLength: 8192, sync: name === 'pino-sync' });
    const l = pino({ level: 'info', base: null, timestamp: pino.stdTimeFunctions.isoTime }, dest);
    if (dest) process.on('SIGTERM', () => { dest.flushSync(); process.exit(0); });
    return (bound) => {
      const c = l.child(bound);
      return { info: (m, f) => c.info(f, m), error: (m, err) => c.error({ err }, m) };
    };
  }
  if (name === 'winston') {
    const { default: winston } = await import('winston');
    const { combine, timestamp, json } = winston.format;
    const l = winston.createLogger({
      level: 'info',
      format: combine(timestamp(), json()),
      transports: [new winston.transports.Console()],
    });
    return (bound) => {
      const c = l.child(bound);
      return {
        info: (m, f) => c.info(m, f),
        error: (m, e) => c.error(m, { err: { name: e.name, message: e.message, stack: e.stack } }),
      };
    };
  }
  throw new Error(`unknown logger ${name}`);
}

const childFor = await makeRoot(loggerName);
let count = 0;

const server = http.createServer((req, res) => {
  const start = process.hrtime.bigint();
  const n = ++count;
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/checkout') {
    res.writeHead(404).end();
    return;
  }
  const userId = Number(url.searchParams.get('user') ?? 0);
  const items = [];
  let total = 0;
  for (let i = 0; i < 5; i++) {
    const price = 9.99 + i;
    items.push({ sku: `sku-${(userId * 7 + i) % 1000}`, qty: i + 1, price });
    total += price * (i + 1);
  }
  const body = JSON.stringify({ orderId: `ord-${n}`, userId, items, total: Math.round(total * 100) / 100, currency: 'USD' });
  res.writeHead(200, { 'content-type': 'application/json' }).end(body);

  if (childFor) {
    const log = childFor({ service: 'checkout', traceId: `tr-${n}` });
    if (n % 50 === 0) log.error('payment retry', new Error('card declined'));
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    log.info('request handled', { method: req.method, path: url.pathname, status: 200, durationMs, userId, items: 5 });
  }
});

server.keepAliveTimeout = 65_000;
server.listen(Number(process.env.PORT), '127.0.0.1');
