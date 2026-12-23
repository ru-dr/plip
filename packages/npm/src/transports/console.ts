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

type Stream = { write(chunk: string): unknown };

const DEFAULT_BUFFER_SIZE = 16 * 1024;

/** Buffers with pending lines, flushed synchronously when the process exits. */
const pendingBuffers = new Set<LineBuffer>();
let exitHookInstalled = false;

function installExitHook(): void {
  if (exitHookInstalled) return;
  exitHookInstalled = true;
  // 'exit' also runs after an uncaught exception. Writes to files and pipes are
  // synchronous on Node, so these lines still land.
  process.on('exit', () => {
    for (const buffer of pendingBuffers) buffer.flush();
  });
}

/**
 * Collects lines and writes them once per event-loop turn, or as soon as
 * `maxSize` characters are waiting. The write call costs more than building
 * the line, so batching is where the speed comes from.
 */
class LineBuffer {
  private text = '';
  private scheduled = false;
  private readonly flushScheduled = (): void => {
    this.scheduled = false;
    this.flush();
  };

  constructor(private readonly stream: Stream, private readonly maxSize: number) {
    installExitHook();
  }

  write(line: string): void {
    this.text += line + '\n';
    if (this.text.length >= this.maxSize) {
      this.flush();
    } else if (!this.scheduled) {
      this.scheduled = true;
      pendingBuffers.add(this);
      setImmediate(this.flushScheduled);
    }
  }

  flush(): void {
    if (this.text === '') return;
    const text = this.text;
    this.text = '';
    pendingBuffers.delete(this);
    this.stream.write(text);
  }
}

/**
 * Direct stream writer on Node and Bun, or null where the console is the right
 * sink. Requiring a numeric fd rules out `process` shims in client bundles and
 * worker_threads streams.
 */
function resolveStream(name: 'stdout' | 'stderr'): Stream | null {
  if (typeof process === 'undefined' || isBrowser() || isDeno()) return null;
  const out = process[name] as { write?: unknown; fd?: unknown } | undefined;
  if (!out || typeof out.write !== 'function' || typeof out.fd !== 'number') return null;
  return out as Stream;
}

function resolveStreamWriter(name: 'stdout' | 'stderr', bufferSize: number): { write: Write; buffer: LineBuffer | null } | null {
  const stream = resolveStream(name);
  if (!stream) return null;
  if (bufferSize > 0 && typeof setImmediate === 'function') {
    const buffer = new LineBuffer(stream, bufferSize);
    return { write: (line) => buffer.write(line), buffer };
  }
  return { write: (line) => { stream.write(line + '\n'); }, buffer: null };
}

/**
 * Prints the logger's formatted lines: error and warn to stderr, other levels
 * to stdout, or to the matching console method where the streams are unavailable.
 */
export class ConsoleTransport extends BaseTransport<ConsoleTransportConfig> {
  private readonly stdout: Write | null;
  private readonly stderr: Write | null;
  private readonly buffers: LineBuffer[] = [];

  constructor(config: ConsoleTransportConfig) {
    super(config);
    const direct = config.useStdout !== false;
    const { buffer } = config;
    const bufferSize = buffer === true ? DEFAULT_BUFFER_SIZE : typeof buffer === 'number' ? buffer : 0;
    const out = direct ? resolveStreamWriter('stdout', bufferSize) : null;
    const err = direct ? resolveStreamWriter('stderr', bufferSize) : null;
    this.stdout = out?.write ?? null;
    this.stderr = err?.write ?? null;
    for (const w of [out, err]) if (w?.buffer) this.buffers.push(w.buffer);
  }

  flush(): void {
    for (const buffer of this.buffers) buffer.flush();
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
