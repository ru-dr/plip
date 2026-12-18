import type { ConsoleTransportConfig } from '../types/transport.js';
import type { FormattedLogEntry } from '../types/config.js';
import { BaseTransport } from '../core/transport.js';
import { stripColors } from '../utils/colors.js';
import { isBrowser, isDeno } from '../utils/env.js';

type Write = (line: string) => void;

// console.log as it was when plip loaded. If someone swaps it out later
// (a test spy, a dev overlay, a log collector), we route through console.log
// so their hook still sees every line.
const initialConsoleLog: unknown =
  typeof console !== 'undefined' ? console.log : undefined;

/**
 * Returns a direct stdout writer on Node and Bun, or null where console.log
 * should be used instead (browsers, Electron renderers, Deno, edge runtimes,
 * worker threads, Next.js client bundles with a `process` shim).
 *
 * The fd check keeps us to a real stdout file descriptor: shims and
 * worker_threads streams have none, and there console.log is the right sink.
 */
function resolveStdoutWriter(): Write | null {
  if (typeof process === 'undefined' || isBrowser() || isDeno()) return null;
  const out = process.stdout as { write?: unknown; fd?: unknown } | undefined;
  if (!out || typeof out.write !== 'function' || typeof out.fd !== 'number') return null;
  const stream = out as { write(chunk: string): unknown };
  return (line) => { stream.write(line + '\n'); };
}

export class ConsoleTransport extends BaseTransport {
  private readonly stdout: Write | null;

  constructor(config: ConsoleTransportConfig) {
    super(config);
    this.stdout = config.useStdout === false ? null : resolveStdoutWriter();
  }

  log(entry: FormattedLogEntry): void {
    // The logger owns formatting (level prefix, colors, object highlighting).
    // This transport only decides whether to keep the ANSI codes, so that
    // logger-level toggles like withColors() actually reach the output.
    const line = (this.config as ConsoleTransportConfig).useColors === false
      ? stripColors(entry.formattedMessage)
      : entry.formattedMessage;

    if (this.stdout !== null && console.log === initialConsoleLog) {
      this.stdout(line);
      return;
    }

    console.log(line);
  }
}
