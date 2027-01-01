// Usage: node bench.mjs <logger> <scenario> <n> <warmup>
// Logs go to stdout (and stderr); the runner redirects both to a file.
// Elapsed and CPU nanoseconds for the timed part are written to $BENCH_RESULT.
import { writeFileSync } from 'node:fs';

const [, , loggerName, scenario, nArg, warmupArg] = process.argv;
const N = Number(nArg);
const WARMUP = Number(warmupArg);
const level = 'info';

async function makeLogger(name) {
  if (name === 'plip' || name === 'plip-buffered' || name === 'plip-3.0.0') {
    // plip-3.0.0 is the published release, for before/after comparisons.
    const { createPlip } = await import(name === 'plip-3.0.0' ? 'plip300' : '@ru-dr/plip');
    const l = createPlip({
      enableStructuredOutput: true,
      enableColors: false,
      enableTimestamp: true,
      minLevel: level,
      ...(name === 'plip-buffered' ? { bufferOutput: true } : {}),
    });
    return {
      info: (msg, f) => (f ? l.info(msg, f) : l.info(msg)),
      error: (msg, err) => l.error(msg, err),
      debug: (msg, f) => l.debug(msg, f),
      child: (b) => {
        const c = l.child(b);
        return { info: (msg, f) => c.info(msg, f) };
      },
      flush: () => l.flush(),
    };
  }
  if (name === 'pino' || name === 'pino-buffered' || name === 'pino-sync') {
    const { default: pino } = await import('pino');
    // Default: asynchronous writes to fd 1. Lines logged while a write is in flight go out together in the next one.
    // pino-buffered: also waits for 8 KiB. pino-sync: waits for 8 KiB, then writes synchronously.
    const dest = name === 'pino' ? undefined : pino.destination({ dest: 1, minLength: 8192, sync: name === 'pino-sync' });
    const l = pino({ level, base: null, timestamp: pino.stdTimeFunctions.isoTime }, dest);
    return {
      info: (msg, f) => (f ? l.info(f, msg) : l.info(msg)),
      error: (msg, err) => l.error({ err }, msg),
      debug: (msg, f) => l.debug(f, msg),
      child: (b) => {
        const c = l.child(b);
        return { info: (msg, f) => c.info(f, msg) };
      },
      flush: () => new Promise((r) => l.flush(() => r())),
    };
  }
  if (name === 'winston') {
    const { default: winston } = await import('winston');
    const { combine, timestamp, errors, json } = winston.format;
    const l = winston.createLogger({
      level,
      format: combine(errors({ stack: true }), timestamp(), json()),
      transports: [new winston.transports.Console()],
    });
    return {
      info: (msg, f) => (f ? l.info(msg, f) : l.info(msg)),
      error: (msg, err) => l.error(msg, { err: { name: err.name, message: err.message, stack: err.stack } }),
      debug: (msg, f) => l.debug(msg, f),
      child: (b) => {
        const c = l.child(b);
        return { info: (msg, f) => c.info(msg, f) };
      },
      flush: () => new Promise((r) => setImmediate(r)),
    };
  }
  throw new Error(`unknown logger ${name}`);
}

const log = await makeLogger(loggerName);
const fields = { method: 'GET', path: '/api/users/42', status: 200, durationMs: 12.5, userId: 42, cached: false };
const err = new Error('card declined');
const child = log.child({ service: 'checkout', traceId: 'req-7f3a9c' });

const scenarios = {
  static: () => log.info('request handled'),
  fields: () => log.info('request handled', fields),
  child: () => child.info('cart updated', { items: 3 }),
  error: () => log.error('payment failed', err),
  disabled: () => log.debug('cache lookup', { key: 'user:42', hit: true }),
};
const run = scenarios[scenario];
if (!run) throw new Error(`unknown scenario ${scenario}`);

for (let i = 0; i < WARMUP; i++) run();
await log.flush();

const cpu0 = process.cpuUsage();
const t0 = process.hrtime.bigint();
for (let i = 0; i < N; i++) run();
await log.flush();
const elapsed = process.hrtime.bigint() - t0;
const cpu = process.cpuUsage(cpu0);

writeFileSync(process.env.BENCH_RESULT, `${elapsed} ${(cpu.user + cpu.system) * 1000}`);
