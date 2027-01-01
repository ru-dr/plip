import type { LevelName, PlipConfig } from './config.js';
import type { Transport } from './transport.js';

export interface Logger {
  info(...args: any[]): Promise<void>;
  warn(...args: any[]): Promise<void>;
  error(...args: any[]): Promise<void>;
  success(...args: any[]): Promise<void>;
  debug(...args: any[]): Promise<void>;
  trace(...args: any[]): Promise<void>;
  verbose(...args: any[]): Promise<void>;

  configure(config: Partial<PlipConfig>): Logger;
  silent(): Logger;
  withColors(enabled?: boolean): Logger;
  withSyntaxHighlighting(enabled?: boolean): Logger;
  withContext(context: Record<string, any>): Logger;
  levels(...levels: LevelName[]): Logger;
  /** A new logger with this severity threshold. */
  minLevel(level: LevelName): Logger;
  /**
   * Changes the severity threshold of this logger while it is in use, along with
   * every logger it shares a configuration with: its parent and the loggers made
   * with `child()` or `withContext()`. `undefined` removes the threshold.
   */
  setMinLevel(level: LevelName | undefined): void;

  addTransport(transport: Transport): Logger;
  removeTransport(name: string): Logger;
  clearTransports(): Logger;
  getTransports(): Transport[];
  flush(): Promise<void>;

  startTimer(label?: string): LogTimer;
  child(context: Record<string, any>): Logger;
}

/** A logger with a method for each of its `customLevels`. */
export type LoggerWithLevels<L extends string> = {
  [K in keyof Logger]: Logger[K] extends (...args: infer A) => Logger ? (...args: A) => LoggerWithLevels<L> : Logger[K];
} & { [K in L]: (...args: any[]) => Promise<void> };

export interface LogTimer {
  end(message?: string): void;
  label: string;
  startTime: number;
}

export interface LoggerFactory {
  create(config?: Partial<PlipConfig>): Logger;
  createSSRLogger(overrides?: Partial<PlipConfig>): Logger;
  createCSRLogger(overrides?: Partial<PlipConfig>): Logger;
}
