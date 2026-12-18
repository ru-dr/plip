import type { ConsoleTransportConfig } from '../types/transport.js';
import type { FormattedLogEntry } from '../types/config.js';
import { BaseTransport } from '../core/transport.js';
import { stripColors } from '../utils/colors.js';
import { isBrowser, isDeno } from '../utils/env.js';

type Write = (line: string) => void;
type ConsoleMethod = 'log' | 'warn' | 'error';

// If a console method is replaced after load (a test spy, a dev overlay, a log
// collector), its lines go through that method so the hook still sees them.
const initialConsole: Record<ConsoleMethod, unknown> = typeof console !== 'undefined'
  ? { log: console.log, warn: console.warn, error: console.error }
  : { log: undefined, warn: undefined, error: undefined };

/**
 * Direct stream writer on Node and Bun, or null where the console is the right
 * sink. Requiring a numeric fd rules out `process` shims in client bundles and
 * worker_threads streams.
 */
function resolveStreamWriter(name: 'stdout' | 'stderr'): Write | null {
  if (typeof process === 'undefined' || isBrowser() || isDeno()) return null;
  const out = process[name] as { write?: unknown; fd?: unknown } | undefined;
  if (!out || typeof out.write !== 'function' || typeof out.fd !== 'number') return null;
  const stream = out as { write(chunk: string): unknown };
  return (line) => { stream.write(line + '\n'); };
}

/**
 * Prints the logger's formatted lines: error and warn to stderr, other levels
 * to stdout, or to the matching console method where the streams are unavailable.
 */
export class ConsoleTransport extends BaseTransport<ConsoleTransportConfig> {
  private readonly stdout: Write | null;
  private readonly stderr: Write | null;

  constructor(config: ConsoleTransportConfig) {
    super(config);
    const direct = config.useStdout !== false;
    this.stdout = direct ? resolveStreamWriter('stdout') : null;
    this.stderr = direct ? resolveStreamWriter('stderr') : null;
  }

  log(entry: FormattedLogEntry): void {
    // Colors are applied by the logger; stripping here keeps withColors() and
    // useColors independent.
    const line = this.config.useColors === false
      ? stripColors(entry.formattedMessage)
      : entry.formattedMessage;

    const { level } = entry;
    const method: ConsoleMethod = level === 'error' || level === 'warn' ? level : 'log';
    const write = method === 'log' ? this.stdout : this.stderr;

    if (write !== null && console[method] === initialConsole[method]) {
      write(line);
    } else {
      console[method](line);
    }
  }
}
