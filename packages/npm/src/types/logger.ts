import type { LogLevel, PlipConfig } from './config.js';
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
  levels(...levels: LogLevel[]): Logger;
  minLevel(level: LogLevel): Logger;

  addTransport(transport: Transport): Logger;
  removeTransport(name: string): Logger;
  clearTransports(): Logger;
  getTransports(): Transport[];
  flush(): Promise<void>;

  startTimer(label?: string): LogTimer;
  child(context: Record<string, any>): Logger;
}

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
