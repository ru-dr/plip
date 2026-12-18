import type { ConsoleTransportConfig } from '../types/transport.js';
import type { FormattedLogEntry } from '../types/config.js';
import { BaseTransport } from '../core/transport.js';
import { stripColors } from '../utils/colors.js';
import { isBrowser, isDeno } from '../utils/env.js';

type Write = (line: string) => void;

// If console.log is replaced after load (a test spy, a dev overlay, a log
// collector), lines go through console.log so that hook still sees them.
const initialConsoleLog: unknown =
  typeof console !== 'undefined' ? console.log : undefined;

/**
 * Direct stdout writer on Node and Bun, or null where console.log is the right
 * sink. Requiring a numeric fd rules out `process` shims in client bundles and
 * worker_threads streams.
 */
function resolveStdoutWriter(): Write | null {
  if (typeof process === 'undefined' || isBrowser() || isDeno()) return null;
  const out = process.stdout as { write?: unknown; fd?: unknown } | undefined;
  if (!out || typeof out.write !== 'function' || typeof out.fd !== 'number') return null;
  const stream = out as { write(chunk: string): unknown };
  return (line) => { stream.write(line + '\n'); };
}

/** Prints the logger's formatted lines to stdout, or console.log where stdout is unavailable. */
export class ConsoleTransport extends BaseTransport {
  private readonly stdout: Write | null;

  constructor(config: ConsoleTransportConfig) {
    super(config);
    this.stdout = config.useStdout === false ? null : resolveStdoutWriter();
  }

  log(entry: FormattedLogEntry): void {
    // Colors are applied by the logger; stripping here keeps withColors() and
    // useColors independent.
    const line = (this.config as ConsoleTransportConfig).useColors === false
      ? stripColors(entry.formattedMessage)
      : entry.formattedMessage;

    if (this.stdout !== null && console.log === initialConsoleLog) {
      this.stdout(line);
    } else {
      console.log(line);
    }
  }
}
