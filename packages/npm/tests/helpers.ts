import { afterEach, beforeEach } from 'bun:test';
import { createPlip } from '../src/core/index.js';
import type { FormattedLogEntry, LogLevel, PlipConfig } from '../src/types/config.js';
import type { Logger } from '../src/types/logger.js';

/** Collects what each test in the current scope prints to the console, including warn and error. */
export function captureConsole(): string[] {
  const { log, warn, error } = console;
  const lines: string[] = [];

  beforeEach(() => {
    lines.length = 0;
    console.log = console.warn = console.error = (...args: unknown[]) => { lines.push(args.join(' ')); };
  });
  afterEach(() => {
    Object.assign(console, { log, warn, error });
  });
  return lines;
}

/** A logger whose entries are collected instead of printed. */
export function captureEntries(config: Partial<PlipConfig> = {}): { logger: Logger; entries: FormattedLogEntry[] } {
  const entries: FormattedLogEntry[] = [];
  const logger = createPlip({ enableColors: false, ...config });
  logger.clearTransports().addTransport({ name: 'capture', log: (entry) => { entries.push(entry); } });
  return { logger, entries };
}

export function makeEntry(message: string, level: LogLevel = 'info', fields?: Record<string, unknown>): FormattedLogEntry {
  return {
    level,
    message,
    formattedMessage: `[${level.toUpperCase()}] ${message}`,
    timestamp: new Date('2024-01-01T00:00:00.000Z'),
    fields,
    requestId: 'req-1',
    args: [message],
  };
}
