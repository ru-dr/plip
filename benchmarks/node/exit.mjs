// Usage: node exit.mjs <logger> <normal|exit|throw|SIGTERM|SIGKILL|idle>
// Logs 10 lines and ends the process in the same event-loop turn (idle: logs them, then waits).
import { createPinoLogger, createPlipLogger } from './loggers.mjs';

const [, , name, mode] = process.argv;

async function createInfo() {
  if (name.startsWith('plip')) {
    const plip = await createPlipLogger(name);
    return (msg, fields) => plip.info(msg, fields);
  }
  const { logger } = await createPinoLogger(name);
  return (msg, fields) => logger.info(fields, msg);
}

const info = await createInfo();
for (let i = 0; i < 10; i++) info('request handled', { method: 'GET', path: '/api/users/42', status: 200, i });

if (mode === 'throw') throw new Error('crash');
if (mode === 'exit') process.exit(0);
if (mode === 'SIGTERM' || mode === 'SIGKILL') process.kill(process.pid, mode);
if (mode === 'idle') setTimeout(() => {}, 60_000);
