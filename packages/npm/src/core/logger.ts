import type { Logger, LogTimer } from '../types/logger.js';
import type { LogLevel, PlipConfig, ResolvedPlipConfig, PlipTheme, FormattedLogEntry } from '../types/config.js';
import type { Transport } from '../types/transport.js';
import { TransportManager } from './transport.js';
import { meetsMinLevel } from './levels.js';
import { highlightStringifiedJson } from '../utils/colors.js';
import { isDevelopment } from '../utils/env.js';
import { toIsoString } from '../utils/time.js';

type LevelMethod = (...args: any[]) => Promise<void>;

const RESOLVED: Promise<void> = Promise.resolve();

function randomId(): string {
  const cryptoObj = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (typeof cryptoObj?.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  return Math.random().toString(36).substring(2, 15);
}

function stringifyArg(arg: unknown): string {
  if (typeof arg === 'string') return arg;
  if (arg instanceof Error) return arg.stack || `${arg.name}: ${arg.message}`;
  // JSON.stringify returns undefined for undefined, functions and symbols.
  return JSON.stringify(arg, null, 2) ?? '';
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && value.constructor === Object;
}

export class PlipLogger implements Logger {
  private readonly config: ResolvedPlipConfig;
  private readonly theme: PlipTheme;
  private readonly context: Record<string, any>;
  private readonly hasContext: boolean;
  private readonly transportManager: TransportManager;
  private requestId: string | undefined;
  // Config and context are fixed per instance, so these are computed on first use and kept.
  private enabled: Partial<Record<LogLevel, boolean>> | undefined;
  private contextJson: string | undefined;

  constructor(
    config: ResolvedPlipConfig,
    theme: PlipTheme,
    context: Record<string, any> = {},
    transports: Transport[] | TransportManager = []
  ) {
    this.config = config;
    this.theme = theme;
    this.context = context;
    this.hasContext = Object.keys(context).length > 0;

    // Derived loggers share the parent's manager so a logger family has one transport set.
    if (transports instanceof TransportManager) {
      this.transportManager = transports;
    } else {
      this.transportManager = new TransportManager();
      for (const transport of transports) this.transportManager.addTransport(transport);
    }
  }

  // Instance arrows so `const { info } = logger` works. Filtered calls build nothing.
  info: LevelMethod = this.levelMethod('info');
  warn: LevelMethod = this.levelMethod('warn');
  error: LevelMethod = this.levelMethod('error');
  success: LevelMethod = this.levelMethod('success');
  debug: LevelMethod = this.levelMethod('debug');
  trace: LevelMethod = this.levelMethod('trace');
  verbose: LevelMethod = this.levelMethod('verbose');

  private levelMethod(level: LogLevel): LevelMethod {
    return (...args) => this.shouldLog(level) ? this.log(level, args) : RESOLVED;
  }

  private shouldLog(level: LogLevel): boolean {
    return (this.enabled ??= this.resolveEnabled())[level] === true;
  }

  /** NODE_ENV is read here, on the first call, not on every call. */
  private resolveEnabled(): Partial<Record<LogLevel, boolean>> {
    const enabled: Partial<Record<LogLevel, boolean>> = {};
    const { silent, devOnly, minLevel, enabledLevels } = this.config;
    if (silent || (devOnly && !isDevelopment())) return enabled;
    for (const level of enabledLevels) {
      if (!minLevel || meetsMinLevel(level, minLevel)) enabled[level] = true;
    }
    return enabled;
  }

  /** Synchronous so a call allocates no promise unless a transport is async. */
  private log(level: LogLevel, args: any[]): Promise<void> {
    try {
      return this.transportManager.dispatch(this.buildEntry(level, args), this.config.onError);
    } catch (error) {
      return Promise.reject(error);
    }
  }

  private buildEntry(level: LogLevel, args: any[]): FormattedLogEntry {
    const { includeContext, includeRequestId, enableStructuredOutput, enableSyntaxHighlighting, enableColors } = this.config;
    const finalArgs = this.hasContext && includeContext ? this.mergeContext(args) : args;

    // `message` stays free of ANSI codes for file and remote sinks; only `formattedMessage` is colored.
    let message: string;
    let highlighted: string;
    if (!enableStructuredOutput && enableSyntaxHighlighting && enableColors) {
      [message, highlighted] = this.joinArgsHighlighted(finalArgs);
    } else {
      message = highlighted = this.joinArgs(finalArgs);
    }

    const timestamp = new Date();
    const entry: FormattedLogEntry = {
      level,
      message,
      formattedMessage: '',
      timestamp,
      context: includeContext ? this.context : undefined,
      requestId: includeRequestId ? this.resolveRequestId() : undefined,
      args: finalArgs,
    };
    entry.formattedMessage = enableStructuredOutput
      ? this.formatJsonLine(entry)
      : this.formatMessage(level, highlighted, timestamp);
    return entry;
  }

  /** Folds context into a trailing plain object so callers get one merged payload. */
  private mergeContext(args: any[]): any[] {
    const last = args.length - 1;
    if (!isPlainObject(args[last])) return [...args, this.context];
    const merged = args.slice();
    merged[last] = { ...this.context, ...args[last] };
    return merged;
  }

  private joinArgs(args: any[]): string {
    let out = '';
    for (let i = 0; i < args.length; i++) {
      if (i > 0) out += ' ';
      out += stringifyArg(args[i]);
    }
    return out;
  }

  /** Each object is serialized once; the highlighter runs on that same JSON. */
  private joinArgsHighlighted(args: any[]): [plain: string, highlighted: string] {
    let plain = '';
    let highlighted = '';
    for (let i = 0; i < args.length; i++) {
      if (i > 0) {
        plain += ' ';
        highlighted += ' ';
      }
      const arg = args[i];
      const text = stringifyArg(arg);
      plain += text;
      highlighted += typeof arg === 'string' || arg instanceof Error ? text : highlightStringifiedJson(text);
    }
    return [plain, highlighted];
  }

  private formatMessage(level: LogLevel, message: string, timestamp: Date): string {
    const prefix = this.config.enableTimestamp ? `${toIsoString(timestamp)} ` : '';
    const levelText = `[${level.toUpperCase()}]`;
    if (!this.config.enableColors) {
      return `${prefix}${levelText} ${message}`;
    }
    const levelColor = this.theme.colors[level];
    const messageColor = this.theme.dimColors[level];
    return `${prefix}${levelColor ? levelColor(levelText) : levelText} ${messageColor ? messageColor(message) : message}`;
  }

  /** Byte-identical to `JsonFormatter.format` with default options, without re-serializing context. */
  private formatJsonLine(entry: FormattedLogEntry): string {
    this.contextJson ??= entry.context ? ',"context":' + JSON.stringify(entry.context) : '';
    let line = '{"timestamp":"' + toIsoString(entry.timestamp) + '","level":"' + entry.level +
      '","message":' + JSON.stringify(entry.message) + this.contextJson;
    if (entry.requestId) line += ',"requestId":' + JSON.stringify(entry.requestId);
    return line + '}';
  }

  /** A string `requestId` in the context wins; otherwise one id per logger instance. */
  private resolveRequestId(): string {
    const fromContext = this.context['requestId'];
    if (typeof fromContext === 'string') return fromContext;
    return this.requestId ??= randomId();
  }

  /** Resolves once every transport has drained its pending writes. */
  flush(): Promise<void> {
    return this.transportManager.flush();
  }

  configure(newConfig: Partial<PlipConfig>): Logger {
    return new PlipLogger({ ...this.config, ...newConfig }, this.theme, this.context, this.transportManager);
  }

  silent(): Logger {
    return this.configure({ silent: true });
  }

  withColors(enabled: boolean = true): Logger {
    return this.configure({ enableColors: enabled });
  }

  withSyntaxHighlighting(enabled: boolean = true): Logger {
    return this.configure({ enableSyntaxHighlighting: enabled });
  }

  levels(...levels: LogLevel[]): Logger {
    return this.configure({ enabledLevels: levels });
  }

  minLevel(level: LogLevel): Logger {
    return this.configure({ minLevel: level });
  }

  withContext(context: Record<string, any>): Logger {
    return new PlipLogger(this.config, this.theme, { ...this.context, ...context }, this.transportManager);
  }

  child(context: Record<string, any>): Logger {
    return this.withContext(context);
  }

  addTransport(transport: Transport): Logger {
    this.transportManager.addTransport(transport);
    return this;
  }

  removeTransport(name: string): Logger {
    this.transportManager.removeTransport(name);
    return this;
  }

  clearTransports(): Logger {
    this.transportManager.clearTransports();
    return this;
  }

  getTransports(): Transport[] {
    return this.transportManager.getTransports();
  }

  startTimer(label?: string): LogTimer {
    const timerLabel = label || `Timer-${Date.now()}`;
    const startTime = performance.now();
    return {
      label: timerLabel,
      startTime,
      end: (message?: string) => {
        const duration = (performance.now() - startTime).toFixed(2);
        this.info(message ? `${message} (${duration}ms)` : `Timer "${timerLabel}" completed in ${duration}ms`);
      }
    };
  }
}
