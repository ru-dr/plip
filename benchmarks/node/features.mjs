// Usage: node features.mjs <case> <n> <warmup>   (PLIP=<path to another build> to compare builds)
// Cost of optional features per logged line. JSON lines go to stdout; ns per line goes to $BENCH_RESULT.
import { writeFileSync } from 'node:fs';

const [, , name, nArg, warmupArg] = process.argv;
const { createPlip } = await import(process.env.PLIP ?? '@ru-dr/plip');
const { default: pino } = await import('pino');

const fields = { method: 'GET', path: '/api/users/42', status: 200, durationMs: 12.5, userId: 42, token: 'secret' };
const nested = { method: 'GET', status: 200, userId: 42, req: { url: '/a', headers: { host: 'x', authorization: 'secret' } } };
const double = (n) => n * 2;

const plip = (extra = {}) => createPlip({
  enableStructuredOutput: true, enableColors: false, enableTimestamp: true, minLevel: 'info', bufferOutput: true, ...extra,
});
const dest = () => pino.destination({ dest: 1, minLength: 8192, sync: true });
const pinoLogger = (extra = {}) => {
  const d = dest();
  return { log: pino({ base: null, timestamp: pino.stdTimeFunctions.isoTime, ...extra }, d), flush: () => d.flushSync() };
};

function plipCase(extra, call) {
  const log = plip(extra);
  return { call: call(log), flush: () => log.flush() };
}
function pinoCase(extra, f) {
  const { log, flush } = pinoLogger(extra);
  return { call: () => log.info(f, 'request handled'), flush };
}
const perRequest = (log) => () => log.child({ service: 'checkout', traceId: 'req-7f3a9c' }).info('request handled', fields);

const cases = {
  'fields': () => plipCase({}, (l) => () => l.info('request handled', fields)),
  'nested': () => plipCase({}, (l) => () => l.info('request handled', nested)),
  'new-child': () => plipCase({}, perRequest),
  'redact': () => plipCase({ redact: ['token'] }, (l) => () => l.info('request handled', fields)),
  'redact-nested': () => plipCase({ redact: ['req.headers.authorization'] }, (l) => () => l.info('request handled', nested)),
  'redact-new-child': () => plipCase({ redact: ['token'] }, perRequest),
  'serializer': () => plipCase({ serializers: { durationMs: double } }, (l) => () => l.info('request handled', fields)),
  'custom-level': () => plipCase({ customLevels: { notice: 45 } }, (l) => () => l.notice('request handled', fields)),
  'set-min-level': () => plipCase({}, (l) => { l.setMinLevel('debug'); return () => l.info('request handled', fields); }),
  'pino-fields': () => pinoCase({}, fields),
  'pino-nested': () => pinoCase({}, nested),
  'pino-redact': () => pinoCase({ redact: ['token'] }, fields),
  'pino-redact-nested': () => pinoCase({ redact: ['req.headers.authorization'] }, nested),
  'pino-serializer': () => pinoCase({ serializers: { durationMs: double } }, fields),
};

const { call, flush } = cases[name]();
for (let i = 0; i < Number(warmupArg); i++) call();
await flush();
const t0 = process.hrtime.bigint();
for (let i = 0; i < Number(nArg); i++) call();
await flush();
writeFileSync(process.env.BENCH_RESULT, String(Number(process.hrtime.bigint() - t0) / Number(nArg)));
