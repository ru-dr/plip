// Usage: node exit.mjs <logger> <normal|exit|throw|SIGTERM|SIGKILL|idle>
// Logs 10 lines and ends the process in the same event-loop turn (idle: logs them, then waits).
const [, , name, mode] = process.argv;

let info;
if (name.startsWith('plip')) {
  const { createPlip } = await import('@ru-dr/plip');
  const l = createPlip({
    enableStructuredOutput: true, enableColors: false, enableTimestamp: true, minLevel: 'info',
    ...(name === 'plip-buffered' ? { bufferOutput: true } : {}),
  });
  info = (m, f) => l.info(m, f);
} else {
  const { default: pino } = await import('pino');
  const dest = name === 'pino' ? undefined : pino.destination({ dest: 1, minLength: 8192, sync: name === 'pino-sync' });
  const l = pino({ level: 'info', base: null, timestamp: pino.stdTimeFunctions.isoTime }, dest);
  info = (m, f) => l.info(f, m);
}

for (let i = 0; i < 10; i++) info('request handled', { method: 'GET', path: '/api/users/42', status: 200, i });

if (mode === 'throw') throw new Error('crash');
if (mode === 'exit') process.exit(0);
if (mode === 'SIGTERM' || mode === 'SIGKILL') process.kill(process.pid, mode);
if (mode === 'idle') setTimeout(() => {}, 60_000);
