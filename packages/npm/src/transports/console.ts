import type { ConsoleTransportConfig } from '../types/transport.js';
import type { FormattedLogEntry } from '../types/config.js';
import { BaseTransport } from '../core/transport.js';
import { LOG_LEVEL_SEVERITY } from '../core/levels.js';
import { stripColors } from '../utils/colors.js';
import { isBrowser, isDeno } from '../utils/env.js';

type ConsoleMethod = 'log' | 'warn' | 'error';

// Lines go through a console method that was replaced after load, so spies and log collectors see them.
const initialConsole: Record<ConsoleMethod, unknown> = typeof console !== 'undefined'
  ? { log: console.log, warn: console.warn, error: console.error }
  : { log: undefined, warn: undefined, error: undefined };

type Stream = { write(chunk: string): unknown };

/** Writes whole lines to one stream. */
interface Sink {
  write(line: string): void;
  flush?(): void;
}

const DEFAULT_BUFFER_SIZE = 16 * 1024;

const pendingBuffers = new Set<LineBuffer>();
let exitHookInstalled = false;

function flushPending(): void {
  for (const buffer of pendingBuffers) buffer.flush();
}

/** Node ends the process on these signals without an 'exit' event, so they need their own flush. */
function flushOnSignal(signal: 'SIGTERM' | 'SIGINT'): void {
  const onSignal = (): void => {
    flushPending();
    // Handlers that act only as the last listener (signal-exit) must not count this one.
    process.removeListener(signal, onSignal);
    if (process.listenerCount(signal) === 0) {
      process.kill(process.pid, signal);
    } else {
      // Listen again in case the app keeps running.
      setImmediate(listen);
    }
  };
  // Prepended so that the app's `once` handlers are still registered when it counts listeners.
  const listen = (): void => { process.prependListener(signal, onSignal); };
  listen();
}

function installExitHook(): void {
  if (exitHookInstalled) return;
  exitHookInstalled = true;
  process.on('exit', flushPending);
  flushOnSignal('SIGTERM');
  flushOnSignal('SIGINT');
}

/** Writes once per event-loop turn, or as soon as `maxSize` characters are waiting. */
class LineBuffer implements Sink {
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
 * The process stream on Node and Bun, or null where the console should be used.
 * A numeric fd rules out `process` shims in client bundles and worker_threads streams.
 */
function resolveStream(name: 'stdout' | 'stderr'): Stream | null {
  if (typeof process === 'undefined' || isBrowser() || isDeno()) return null;
  const out = process[name] as { write?: unknown; fd?: unknown } | undefined;
  if (!out || typeof out.write !== 'function' || typeof out.fd !== 'number') return null;
  return out as Stream;
}

function createSink(name: 'stdout' | 'stderr', bufferSize: number): Sink | null {
  const stream = resolveStream(name);
  if (!stream) return null;
  if (bufferSize > 0 && typeof setImmediate === 'function') return new LineBuffer(stream, bufferSize);
  return { write: (line) => { stream.write(line + '\n'); } };
}

function resolveBufferSize(buffer: boolean | number | undefined): number {
  if (typeof buffer === 'number') return buffer;
  return buffer ? DEFAULT_BUFFER_SIZE : 0;
}

function consoleMethod({ level, severity }: FormattedLogEntry): ConsoleMethod {
  if (level === 'error' || level === 'warn') return level;
  if (severity === undefined || severity < LOG_LEVEL_SEVERITY.warn) return 'log';
  return severity < LOG_LEVEL_SEVERITY.error ? 'warn' : 'error';
}

/**
 * Prints the logger's formatted lines: error and warn to stderr, other levels
 * to stdout, or to the matching console method where the streams are unavailable.
 */
export class ConsoleTransport extends BaseTransport<ConsoleTransportConfig> {
  private readonly stdout: Sink | null = null;
  private readonly stderr: Sink | null = null;

  constructor(config: ConsoleTransportConfig) {
    super(config);
    if (config.useStdout === false) return;
    const bufferSize = resolveBufferSize(config.buffer);
    this.stdout = createSink('stdout', bufferSize);
    this.stderr = createSink('stderr', bufferSize);
  }

  flush(): void {
    this.stdout?.flush?.();
    this.stderr?.flush?.();
  }

  log(entry: FormattedLogEntry): void {
    const { formattedMessage } = entry;
    const line = this.config.useColors === false ? stripColors(formattedMessage) : formattedMessage;
    const method = consoleMethod(entry);
    const sink = method === 'log' ? this.stdout : this.stderr;

    if (sink !== null && console[method] === initialConsole[method]) {
      sink.write(line);
    } else {
      console[method](line);
    }
  }
}
