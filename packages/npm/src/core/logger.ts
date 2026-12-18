import type { Logger, LogTimer } from '../types/logger.js';
import type { LogLevel, PlipConfig, ResolvedPlipConfig, PlipTheme, FormattedLogEntry } from '../types/config.js';
import type { Transport } from '../types/transport.js';
import { TransportManager } from './transport.js';
import { meetsMinLevel } from './levels.js';
import { highlightStringifiedJson } from '../utils/colors.js';
import { isDevelopment } from '../utils/env.js';
import { toIsoString } from '../utils/time.js';

const RESOLVED: Promise<void> = Promise.resolve();

function randomId(): string {
  const cryptoObj = (globalThis as any).crypto;
  if (typeof cryptoObj?.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  return Math.random().toString(36).substring(2, 15);
}

export class PlipLogger implements Logger {

  private config: ResolvedPlipConfig;
  private theme: PlipTheme;
  private context: Record<string, any>;
  /** Context is fixed per instance (derivations create new loggers). */
  private hasContext: boolean;
  private transportManager: TransportManager;
  private requestId?: string;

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

    // Derived loggers share the parent's manager so transport lifecycle stays
    // consistent across a logger family.
    if (transports instanceof TransportManager) {
      this.transportManager = transports;
    } else {
      this.transportManager = new TransportManager();
      transports.forEach(transport => this.transportManager.addTransport(transport));
    }
  }

  configure(newConfig: Partial<PlipConfig>): Logger {
    const updatedConfig = { ...this.config, ...newConfig };
    return new PlipLogger(updatedConfig, this.theme, this.context, this.transportManager);
  }

  /**
   * Level gating is resolved once per instance: config is fixed for a logger
   * (derivations create new ones), and NODE_ENV is documented as read at
   * creation, so the per-call check is a single property lookup.
   */
  private enabled: Partial<Record<LogLevel, boolean>> | undefined;

  private resolveEnabled(): Partial<Record<LogLevel, boolean>> {
    const enabled: Partial<Record<LogLevel, boolean>> = {};
    const { silent, devOnly, minLevel, enabledLevels } = this.config;
    if (silent || (devOnly && !isDevelopment())) return enabled;
    for (const level of enabledLevels) {
      if (!minLevel || meetsMinLevel(level, minLevel)) enabled[level] = true;
    }
    return enabled;
  }

  private shouldLog(level: LogLevel): boolean {
    return (this.enabled ??= this.resolveEnabled())[level] === true;
  }

  /**
   * A `requestId` in the context wins, so callers can correlate a real request
   * via `child({ requestId })`. Otherwise the id identifies this logger
   * instance and is generated once.
   */
  private resolveRequestId(): string {
    const fromContext = this.context['requestId'];
    if (typeof fromContext === 'string') return fromContext;

    this.requestId ??= randomId();
    return this.requestId;
  }

  private formatMessage(level: LogLevel, message: string, timestamp: Date): string {
    const prefix = this.config.enableTimestamp ? `${toIsoString(timestamp)} ` : '';
    const levelText = `[${level.toUpperCase()}]`;

    if (!this.config.enableColors) {
      return `${prefix}${levelText} ${message}`;
    }

    const levelColor = this.theme.colors[level];
    const messageColor = this.theme.dimColors[level];

    const coloredLevel = levelColor ? levelColor(levelText) : levelText;
    const coloredMessage = messageColor ? messageColor(message) : message;

    return `${prefix}${coloredLevel} ${coloredMessage}`;
  }

  private processArgument(arg: any): string {
    if (typeof arg === "string") {
      return arg;
    }

    if (arg instanceof Error) {
      return arg.stack || `${arg.name}: ${arg.message}`;
    }

    return JSON.stringify(arg, null, 2);
  }

  /**
   * Runs synchronously so a call costs no promise or await continuation unless
   * a transport is actually asynchronous. A synchronous failure while building
   * the entry is surfaced as a rejected promise, as it was when this was async.
   */
  private log(level: LogLevel, args: any[]): Promise<void> {
    try {
      return this.transportManager.dispatch(this.buildEntry(level, args), this.config.onError);
    } catch (error) {
      return Promise.reject(error);
    }
  }

  private joinArgs(args: any[]): string {
    let out = '';
    for (let i = 0; i < args.length; i++) {
      if (i > 0) out += ' ';
      out += this.processArgument(args[i]) ?? '';
    }
    return out;
  }

  /**
   * Builds the plain and the highlighted text together, so each object is
   * serialized once and the highlighter runs on that same JSON.
   */
  private joinArgsHighlighted(args: any[]): [plain: string, highlighted: string] {
    let plain = '';
    let highlighted = '';
    for (let i = 0; i < args.length; i++) {
      if (i > 0) {
        plain += ' ';
        highlighted += ' ';
      }
      const text = this.processArgument(args[i]) ?? '';
      plain += text;
      highlighted += typeof args[i] === 'string' || args[i] instanceof Error || typeof text !== 'string'
        ? text
        : highlightStringifiedJson(text);
    }
    return [plain, highlighted];
  }

  /** `,"context":{...}` serialized once: context is fixed per instance. */
  private contextJson: string | undefined;

  /**
   * Byte-identical to `JsonFormatter.format` with default options, built by
   * concatenation so the fixed context is not re-serialized on every call.
   */
  private formatJsonLine(entry: FormattedLogEntry): string {
    this.contextJson ??= entry.context ? ',"context":' + JSON.stringify(entry.context) : '';
    let line = '{"timestamp":"' + toIsoString(entry.timestamp) + '","level":"' + entry.level +
      '","message":' + JSON.stringify(entry.message) + this.contextJson;
    if (entry.requestId) line += ',"requestId":' + JSON.stringify(entry.requestId);
    return line + '}';
  }

  private buildEntry(level: LogLevel, args: any[]): FormattedLogEntry {
    // Context is folded into the trailing plain object when there is one, so
    // callers get a single merged payload rather than two objects.
    let processedArgs = args;
    if (this.hasContext && this.config.includeContext) {
      const lastArgIndex = args.length - 1;
      const lastArg = args[lastArgIndex];

      if (lastArg && typeof lastArg === 'object' && lastArg.constructor === Object) {
        processedArgs = args.slice();
        processedArgs[lastArgIndex] = { ...this.context, ...lastArg };
      } else {
        processedArgs = [...args, this.context];
      }
    }

    // `message` stays free of ANSI codes so file and remote sinks get clean
    // text; only `formattedMessage` carries colors.
    const highlight = !this.config.enableStructuredOutput
      && this.config.enableSyntaxHighlighting && this.config.enableColors;
    let message: string;
    let highlighted: string;
    if (highlight) {
      [message, highlighted] = this.joinArgsHighlighted(processedArgs);
    } else {
      message = highlighted = this.joinArgs(processedArgs);
    }
    const timestamp = new Date();
    const entry: FormattedLogEntry = {
      level,
      message,
      formattedMessage: '',
      timestamp,
      context: this.config.includeContext ? this.context : undefined,
      requestId: this.config.includeRequestId ? this.resolveRequestId() : undefined,
      args: processedArgs,
    };

    // Structured output replaces the human-readable rendering so log
    // aggregators receive one JSON object per line.
    if (this.config.enableStructuredOutput) {
      entry.formattedMessage = this.formatJsonLine(entry);
    } else {
      entry.formattedMessage = this.formatMessage(level, highlighted, timestamp);
    }

    return entry;
  }

  /** Resolves once every transport has drained its pending writes. */
  flush(): Promise<void> {
    return this.transportManager.flush();
  }

  // Filtered calls return a shared resolved promise without building anything.
  info = (...args: any[]): Promise<void> => this.shouldLog("info") ? this.log("info", args) : RESOLVED;
  warn = (...args: any[]): Promise<void> => this.shouldLog("warn") ? this.log("warn", args) : RESOLVED;
  error = (...args: any[]): Promise<void> => this.shouldLog("error") ? this.log("error", args) : RESOLVED;
  success = (...args: any[]): Promise<void> => this.shouldLog("success") ? this.log("success", args) : RESOLVED;
  debug = (...args: any[]): Promise<void> => this.shouldLog("debug") ? this.log("debug", args) : RESOLVED;
  trace = (...args: any[]): Promise<void> => this.shouldLog("trace") ? this.log("trace", args) : RESOLVED;
  verbose = (...args: any[]): Promise<void> => this.shouldLog("verbose") ? this.log("verbose", args) : RESOLVED;

  silent(): Logger {
    return this.configure({ silent: true });
  }

  withColors(enabled: boolean = true): Logger {
    return this.configure({ enableColors: enabled });
  }

  withSyntaxHighlighting(enabled: boolean = true): Logger {
    return this.configure({ enableSyntaxHighlighting: enabled });
  }

  withContext(context: Record<string, any>): Logger {
    return new PlipLogger(
      this.config,
      this.theme,
      { ...this.context, ...context },
      this.transportManager
    );
  }

  levels(...levels: LogLevel[]): Logger {
    return this.configure({ enabledLevels: levels });
  }

  minLevel(level: LogLevel): Logger {
    return this.configure({ minLevel: level });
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
        const endTime = performance.now();
        const duration = endTime - startTime;
        const logMessage = message
          ? `${message} (${duration.toFixed(2)}ms)`
          : `Timer "${timerLabel}" completed in ${duration.toFixed(2)}ms`;

        this.info(logMessage);
      }
    };
  }

  child(context: Record<string, any>): Logger {
    return this.withContext(context);
  }
}
