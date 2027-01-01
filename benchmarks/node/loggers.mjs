// The plip and pino setups shared by every Node.js benchmark: JSON lines with an ISO timestamp, level info.

/** `plip` or `plip-buffered`. `source` can be another build or package. */
export async function createPlipLogger(name, options = {}, source = '@ru-dr/plip') {
  const { createPlip } = await import(source);
  return createPlip({
    enableStructuredOutput: true,
    enableColors: false,
    enableTimestamp: true,
    minLevel: 'info',
    ...(name === 'plip-buffered' ? { bufferOutput: true } : {}),
    ...options,
  });
}

/**
 * `pino`: the default destination, which writes asynchronously and batches the lines logged meanwhile.
 * `pino-buffered`: also waits for 8 KiB. `pino-sync`: waits for 8 KiB, then writes synchronously.
 */
export async function createPinoLogger(name, options = {}) {
  const { default: pino } = await import('pino');
  const dest = name === 'pino' ? undefined : pino.destination({ dest: 1, minLength: 8192, sync: name === 'pino-sync' });
  const logger = pino({ level: 'info', base: null, timestamp: pino.stdTimeFunctions.isoTime, ...options }, dest);
  return { logger, dest };
}
