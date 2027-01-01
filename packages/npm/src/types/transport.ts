import type { FormattedLogEntry, LevelName, LogErrorHandler, LogLevel } from './config.js';

export interface Transport {
  name: string;
  log(entry: FormattedLogEntry): void | Promise<void>;
  shouldLog?(level: LogLevel): boolean;
  configure?(config: Partial<TransportConfig>): void;
  /** Drains buffered entries. Called by `Logger.flush()`. */
  flush?(): void | Promise<void>;
  close?(): void | Promise<void>;
}

export interface TransportConfig {
  name: string;
  level?: LevelName[];
  silent?: boolean;
  /** Receives delivery failures. Defaults to logging them with console.error. */
  onError?: LogErrorHandler;
}

export interface FileTransportConfig extends TransportConfig {
  filename: string;
  /** Bytes before the file is rotated. */
  maxSize?: number;
  /** Rotated files to keep. */
  maxFiles?: number;
  format?: 'json' | 'text';
  /** Entries waiting for a write before new ones are dropped. Defaults to 10000. */
  maxQueueSize?: number;
}

export interface RemoteTransportConfig extends TransportConfig {
  url: string;
  apiKey?: string;
  batchSize?: number;
  /** Milliseconds between batch sends. */
  flushInterval?: number;
  headers?: Record<string, string>;
  timeout?: number;
}

export interface BrowserTransportConfig extends TransportConfig {
  useLocalStorage?: boolean;
  storageKey?: string;
  /** Size budget for stored logs, in characters of JSON. */
  maxStorageSize?: number;
  enableConsoleGroup?: boolean;
}

export interface ConsoleTransportConfig extends TransportConfig {
  /** Set to false to strip ANSI colors before printing. Defaults to true. */
  useColors?: boolean;
  /**
   * Write to process.stdout and process.stderr on Node and Bun instead of the console
   * methods (faster). Set to false if something patches console. Other runtimes always
   * use the console. Defaults to true.
   */
  useStdout?: boolean;
  /**
   * Write once per event-loop turn (or once this many characters wait) instead
   * of once per line. `true` means 16 KiB. Pending lines are written on exit,
   * after an uncaught exception and on SIGTERM and SIGINT, but lost on SIGKILL.
   * Node and Bun only. Off by default.
   */
  buffer?: boolean | number;
}
