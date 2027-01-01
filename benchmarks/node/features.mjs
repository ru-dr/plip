// Usage: node features.mjs <case> <n> <warmup>   (PLIP=<path to another build> to compare builds)
// Cost of optional features per logged line. JSON lines go to stdout; ns per line goes to $BENCH_RESULT.
import { writeFileSync } from 'node:fs';
import { createPinoLogger, createPlipLogger } from './loggers.mjs';

const [, , name, nArg, warmupArg] = process.argv;
const N = Number(nArg);
const WARMUP = Number(warmupArg);

const fields = { method: 'GET', path: '/api/users/42', status: 200, durationMs: 12.5, userId: 42, token: 'secret' };
const nested = { method: 'GET', status: 200, userId: 42, req: { url: '/a', headers: { host: 'x', authorization: 'secret' } } };
const double = (n) => n * 2;

const logFields = (log) => () => log.info('request handled', fields);
const logNested = (log) => () => log.info('request handled', nested);
const logFromNewChild = (log) => () => log.child({ service: 'checkout', traceId: 'req-7f3a9c' }).info('request handled', fields);

async function plipCase(options, createCall) {
  const log = await createPlipLogger('plip-buffered', options, process.env.PLIP);
  return { call: createCall(log), flush: () => log.flush() };
}
async function pinoCase(options, data) {
  const { logger, dest } = await createPinoLogger('pino-sync', options);
  return { call: () => logger.info(data, 'request handled'), flush: () => dest.flushSync() };
}

const cases = {
  'fields': () => plipCase({}, logFields),
  'nested': () => plipCase({}, logNested),
  'new-child': () => plipCase({}, logFromNewChild),
  'redact': () => plipCase({ redact: ['token'] }, logFields),
  'redact-nested': () => plipCase({ redact: ['req.headers.authorization'] }, logNested),
  'redact-new-child': () => plipCase({ redact: ['token'] }, logFromNewChild),
  'serializer': () => plipCase({ serializers: { durationMs: double } }, logFields),
  'custom-level': () => plipCase({ customLevels: { notice: 45 } }, (log) => () => log.notice('request handled', fields)),
  'set-min-level': () => plipCase({}, (log) => { log.setMinLevel('debug'); return logFields(log); }),
  'pino-fields': () => pinoCase({}, fields),
  'pino-nested': () => pinoCase({}, nested),
  'pino-redact': () => pinoCase({ redact: ['token'] }, fields),
  'pino-redact-nested': () => pinoCase({ redact: ['req.headers.authorization'] }, nested),
  'pino-serializer': () => pinoCase({ serializers: { durationMs: double } }, fields),
};

const { call, flush } = await cases[name]();
for (let i = 0; i < WARMUP; i++) call();
await flush();
const start = process.hrtime.bigint();
for (let i = 0; i < N; i++) call();
await flush();
writeFileSync(process.env.BENCH_RESULT, String(Number(process.hrtime.bigint() - start) / N));
