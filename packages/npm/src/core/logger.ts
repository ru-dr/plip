import type { Logger, LogTimer } from '../types/logger.js';
import type { LevelName, LogLevel, PlipConfig, ResolvedPlipConfig, PlipTheme, FormattedLogEntry, LogEntry, SerializedError } from '../types/config.js';
import type { Transport } from '../types/transport.js';
import { TransportManager } from './transport.js';
import { createFieldTransform, type FieldTransform } from './fields.js';
import { nearestLevel, severityOf, withCustomLevels } from './levels.js';
import { highlightStringifiedJson } from '../utils/colors.js';
import { isDevelopment } from '../utils/env.js';
import { toIsoString } from '../utils/time.js';
import { safeStringify } from '../utils/safe-json.js';
import { encodeFields, jsonLine, type JsonRecordOptions } from '../formatters/record.js';

type LevelMethod = (...args: any[]) => Promise<void>;

const RESOLVED: Promise<void> = Promise.resolve();
const WITH_TIMESTAMP: JsonRecordOptions = { timestamp: true };
const WITHOUT_TIMESTAMP: JsonRecordOptions = { timestamp: false };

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
  return safeStringify(arg, 2) ?? '';
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && value.constructor === Object;
}

/** Text form of a non-string, non-field, non-error argument inside `message`. */
function messagePart(arg: unknown): string {
  if (arg === null || typeof arg !== 'object') {
    return arg === undefined || typeof arg === 'function' || typeof arg === 'symbol' ? '' : String(arg);
  }
  return safeStringify(arg) ?? '';
}

/** Causes deeper than this are written as their message only. */
const MAX_CAUSE_DEPTH = 8;

/**
 * `name`, `message` and `stack`, then the error's own enumerable properties
 * (`code`, `statusCode`, ...), then `cause`, serialized the same way when it is
 * an Error.
 */
function serializeError(error: Error, depth = 0): SerializedError {
  const serialized: SerializedError = { name: error.name, message: error.message };
  if (error.stack) serialized.stack = error.stack;
  // for-in, not Object.keys: no array allocated on the hot path.
  for (const key in error) {
    if (key !== 'name' && key !== 'message' && key !== 'stack' && key !== 'cause' && Object.hasOwn(error, key)) {
      serialized[key] = (error as unknown as Record<string, unknown>)[key];
    }
  }
  const { cause } = error as { cause?: unknown };
  if (cause !== undefined) {
    serialized.cause = !(cause instanceof Error)
      ? cause
      : depth < MAX_CAUSE_DEPTH
        ? serializeError(cause, depth + 1)
        : { name: cause.name, message: cause.message };
  }
  return serialized;
}

/**
 * State derived from a config. Child loggers share their parent's (same
 * config); `configure()` starts a new one.
 */
interface SharedState {
  /** Resolved on the first call. */
  enabled?: Partial<Record<LevelName, boolean>>;
  /** Present once `setMinLevel()` was called; replaces `config.minLevel`. */
  minLevel?: { level: LevelName | undefined };
  /** Null when the config has no `redact` or `serializers`. */
  transform?: FieldTransform | null;
}

function hasKeys(object: Record<string, unknown>): boolean {
  for (const _ in object) return true;
  return false;
}

export class PlipLogger implements Logger {
  private readonly config: ResolvedPlipConfig;
  private readonly theme: PlipTheme;
  private readonly context: Record<string, any>;
  private readonly hasContext: boolean;
  private readonly transportManager: TransportManager;
  private requestId: string | undefined;
  private readonly shared: SharedState;
  private readonly transform: FieldTransform | null;
  /** The context with `redact` and `serializers` applied, computed on first use. */
  private transformedContext: Record<string, any> | undefined;
  // Context is fixed per instance, so its encoding is computed on first use and kept.
  private contextJson: string | undefined;

  constructor(
    config: ResolvedPlipConfig,
    theme: PlipTheme,
    context: Record<string, any> = {},
    transports: Transport[] | TransportManager = [],
    shared: SharedState = {}
  ) {
    this.config = config;
    this.theme = theme;
    this.context = context;
    this.hasContext = hasKeys(context);
    this.shared = shared;
    this.transform = shared.transform === undefined ? shared.transform = createFieldTransform(config) : shared.transform;
    if (config.customLevels) this.addCustomLevels(config.customLevels);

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

  private addCustomLevels(custom: Record<string, number>): void {
    for (const level of Object.keys(custom)) {
      if (level in this) throw new TypeError(`Plip: custom level "${level}" is already a logger method or property`);
      if (!Number.isFinite(custom[level])) throw new TypeError(`Plip: custom level "${level}" needs a numeric severity`);
      Object.assign(this, { [level]: this.levelMethod(level as LogLevel) });
    }
  }

  private levelMethod(level: LogLevel): LevelMethod {
    return (...args) => this.shouldLog(level) ? this.log(level, args) : RESOLVED;
  }

  private shouldLog(level: LogLevel): boolean {
    return (this.shared.enabled ??= this.resolveEnabled())[level] === true;
  }

  /** NODE_ENV is read here, on the first call, not on every call. */
  private resolveEnabled(): Partial<Record<LevelName, boolean>> {
    const enabled: Partial<Record<LevelName, boolean>> = {};
    const { silent, devOnly, enabledLevels, customLevels } = this.config;
    const minLevel = this.currentMinLevel();
    const threshold = minLevel ? severityOf(minLevel, customLevels) ?? NaN : -Infinity;
    if (silent || (devOnly && !isDevelopment())) return enabled;
    for (const level of enabledLevels) {
      if ((severityOf(level, customLevels) ?? NaN) >= threshold) enabled[level] = true;
    }
    return enabled;
  }

  private currentMinLevel(): LevelName | undefined {
    return this.shared.minLevel ? this.shared.minLevel.level : this.config.minLevel;
  }

  /** The context as it is logged. */
  private loggedContext(): Record<string, any> {
    return this.transform === null ? this.context : this.transformedContext ??= this.transform.fields(this.context);
  }

  /** Arguments with `redact` and `serializers` applied, so text, JSON and transports all get the safe values. */
  private transformArgs(transform: FieldTransform, args: any[]): any[] {
    return args.map((arg) =>
      arg === null || typeof arg !== 'object' ? arg
        : arg instanceof Error ? transform.error(arg, serializeError(arg))
        : isPlainObject(arg) && typeof arg['toJSON'] !== 'function' ? transform.fields(arg) : transform.argument(arg));
  }

  /** Synchronous so a call allocates no promise unless a transport is async. */
  private log(level: LogLevel, args: any[]): Promise<void> {
    try {
      return this.transportManager.dispatch(this.buildEntry(level, args), this.config.onError);
    } catch (error) {
      return Promise.reject(error);
    }
  }

  private buildEntry(level: LogLevel, callArgs: any[]): FormattedLogEntry {
    const { includeContext, includeRequestId, enableStructuredOutput, customLevels } = this.config;
    const args = this.transform === null ? callArgs : this.transformArgs(this.transform, callArgs);
    const withContext = this.hasContext && includeContext;
    const entry: FormattedLogEntry = {
      level,
      severity: customLevels === undefined ? undefined : customLevels[level],
      message: '',
      formattedMessage: '',
      timestamp: new Date(),
      fields: undefined,
      err: undefined,
      requestId: includeRequestId ? this.resolveRequestId() : undefined,
      args,
    };
    this.splitArgs(entry, withContext);
    entry.formattedMessage = enableStructuredOutput
      ? this.formatJsonLine(entry)
      : this.formatText(entry, withContext ? this.mergeContext(args) : args);
    return entry;
  }

  /** Strings and scalars form `message`, plain objects merge into `fields`, errors become `err`. */
  private splitArgs(entry: LogEntry, withContext: boolean): void {
    let message = '';
    let parts = 0;
    let fields: Record<string, unknown> | undefined = withContext ? this.loggedContext() : undefined;
    let ownsFields = false;
    let err: SerializedError | SerializedError[] | undefined;

    const { args } = entry;
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (typeof arg === 'string') {
        message += parts++ === 0 ? arg : ' ' + arg;
      } else if (arg instanceof Error) {
        const serialized = serializeError(arg);
        err = err === undefined ? serialized : Array.isArray(err) ? [...err, serialized] : [err, serialized];
      } else if (isPlainObject(arg) && typeof arg['toJSON'] !== 'function') {
        // The first source is shared, not copied; a copy is made only to merge into it.
        if (fields === undefined) {
          fields = arg;
        } else {
          if (!ownsFields) {
            fields = { ...fields };
            ownsFields = true;
          }
          Object.assign(fields, arg);
        }
      } else {
        message += parts++ === 0 ? messagePart(arg) : ' ' + messagePart(arg);
      }
    }

    // An error logged on its own still gets a readable message.
    const firstError = Array.isArray(err) ? err[0] : err;
    entry.message = message === '' && firstError ? firstError.message : message;
    if (fields !== undefined && hasKeys(fields)) entry.fields = fields;
    entry.err = err;
  }

  /** The human-readable console line, with context folded into the arguments. */
  private formatText(entry: FormattedLogEntry, args: any[]): string {
    const { enableSyntaxHighlighting, enableColors } = this.config;
    const text = enableSyntaxHighlighting && enableColors ? this.joinArgsHighlighted(args) : this.joinArgs(args);
    return this.formatMessage(entry, text);
  }

  /** Merges context into a trailing plain object, or appends it as one. */
  private mergeContext(args: any[]): any[] {
    const last = args.length - 1;
    const context = this.loggedContext();
    if (!isPlainObject(args[last])) return [...args, context];
    const merged = args.slice();
    merged[last] = { ...context, ...args[last] };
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
  private joinArgsHighlighted(args: any[]): string {
    let out = '';
    for (let i = 0; i < args.length; i++) {
      if (i > 0) out += ' ';
      const arg = args[i];
      const text = stringifyArg(arg);
      out += typeof arg === 'string' || arg instanceof Error ? text : highlightStringifiedJson(text);
    }
    return out;
  }

  private formatMessage({ level, severity, timestamp }: FormattedLogEntry, message: string): string {
    const prefix = this.config.enableTimestamp ? `${toIsoString(timestamp)} ` : '';
    const levelText = `[${level.toUpperCase()}]`;
    if (!this.config.enableColors) {
      return `${prefix}${levelText} ${message}`;
    }
    const { colors, dimColors } = this.theme;
    const fallback = severity === undefined ? level : nearestLevel(severity);
    const levelColor = colors[level] ?? colors[fallback];
    const messageColor = dimColors[level] ?? dimColors[fallback];
    return `${prefix}${levelColor ? levelColor(levelText) : levelText} ${messageColor ? messageColor(message) : message}`;
  }

  /** Same line as `formatJsonLine`; context-only fields reuse the context's encoding. */
  private formatJsonLine(entry: FormattedLogEntry): string {
    const fieldsJson = entry.fields === (this.transformedContext ?? this.context)
      ? this.contextJson ??= encodeFields(entry.fields, entry.requestId)
      : encodeFields(entry.fields, entry.requestId);
    return jsonLine(entry, this.config.enableTimestamp ? WITH_TIMESTAMP : WITHOUT_TIMESTAMP, fieldsJson);
  }

  /** A string `requestId` in the context wins; otherwise one id per logger instance. */
  private resolveRequestId(): string {
    const fromContext = this.loggedContext()['requestId'];
    if (typeof fromContext === 'string') return fromContext;
    return this.requestId ??= randomId();
  }

  /** Resolves once every transport has drained its pending writes. */
  flush(): Promise<void> {
    return this.transportManager.flush();
  }

  configure(newConfig: Partial<PlipConfig>): Logger {
    const config: ResolvedPlipConfig = { ...this.config, minLevel: this.currentMinLevel(), ...newConfig };
    if (newConfig.customLevels && !newConfig.enabledLevels) {
      config.enabledLevels = withCustomLevels(config.enabledLevels, newConfig.customLevels);
    }
    return new PlipLogger(config, this.theme, this.context, this.transportManager);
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

  levels(...levels: LevelName[]): Logger {
    return this.configure({ enabledLevels: levels });
  }

  minLevel(level: LevelName): Logger {
    return this.configure({ minLevel: level });
  }

  setMinLevel(level: LevelName | undefined): void {
    // An unknown name would silently turn every level off.
    if (level !== undefined && severityOf(level, this.config.customLevels) === undefined) {
      throw new TypeError(`Plip: unknown level ${JSON.stringify(level)}`);
    }
    this.shared.minLevel = { level };
    this.shared.enabled = undefined;
  }

  withContext(context: Record<string, any>): Logger {
    return new PlipLogger(this.config, this.theme, { ...this.context, ...context }, this.transportManager, this.shared);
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
