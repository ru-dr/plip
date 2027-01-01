import type { Logger, LogTimer } from '../types/logger.js';
import type { LevelName, LogLevel, PlipConfig, ResolvedPlipConfig, PlipTheme, FormattedLogEntry, LogEntry } from '../types/config.js';
import type { Transport } from '../types/transport.js';
import { isFieldObject, isPlainObject, messagePart, serializeError, stringifyArg } from './args.js';
import { RESOLVED, TransportManager } from './transport.js';
import { createFieldTransform, type FieldTransform } from './fields.js';
import { nearestLevel, severityOf, withCustomLevels } from './levels.js';
import { highlightStringifiedJson } from '../utils/colors.js';
import { isDevelopment } from '../utils/env.js';
import { toIsoString } from '../utils/time.js';
import { encodeFields, jsonLine, type JsonRecordOptions } from '../formatters/record.js';

type LevelMethod = (...args: any[]) => Promise<void>;

const WITH_TIMESTAMP: JsonRecordOptions = { timestamp: true };
const WITHOUT_TIMESTAMP: JsonRecordOptions = { timestamp: false };

function randomId(): string {
  const cryptoObj = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (typeof cryptoObj?.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  return Math.random().toString(36).substring(2, 15);
}

/** State derived from a config. Child loggers share their parent's; `configure()` starts a new one. */
interface SharedState {
  enabled?: Partial<Record<LevelName, boolean>>;
  /** Set by `setMinLevel()`; replaces `config.minLevel`. */
  minLevel?: { level: LevelName | undefined };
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
  private transformedContext: Record<string, any> | undefined;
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
    if (shared.transform === undefined) shared.transform = createFieldTransform(config);
    this.transform = shared.transform;
    if (config.customLevels) this.addCustomLevels(config.customLevels);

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

  private resolveEnabled(): Partial<Record<LevelName, boolean>> {
    const enabled: Partial<Record<LevelName, boolean>> = {};
    const { silent, devOnly, enabledLevels, customLevels } = this.config;
    const minLevel = this.currentMinLevel();
    if (silent || (devOnly && !isDevelopment())) return enabled;
    const threshold = minLevel ? severityOf(minLevel, customLevels) ?? Infinity : -Infinity;
    for (const level of enabledLevels) {
      const severity = severityOf(level, customLevels);
      if (severity !== undefined && severity >= threshold) enabled[level] = true;
    }
    return enabled;
  }

  private currentMinLevel(): LevelName | undefined {
    return this.shared.minLevel ? this.shared.minLevel.level : this.config.minLevel;
  }

  /** The context with `redact` and `serializers` applied. */
  private loggedContext(): Record<string, any> {
    if (this.transform === null) return this.context;
    return this.transformedContext ??= this.transform.fields(this.context);
  }

  /** Not `async`, so a call allocates no promise unless a transport does. */
  private log(level: LogLevel, args: any[]): Promise<void> {
    try {
      return this.transportManager.dispatch(this.buildEntry(level, args), this.config.onError);
    } catch (error) {
      return Promise.reject(error);
    }
  }

  private buildEntry(level: LogLevel, callArgs: any[]): FormattedLogEntry {
    const { includeContext, includeRequestId, enableStructuredOutput, customLevels } = this.config;
    const { transform } = this;
    const args = transform === null ? callArgs : callArgs.map(arg => transform.argument(arg));
    const withContext = this.hasContext && includeContext;
    const entry: FormattedLogEntry = {
      level,
      severity: customLevels?.[level],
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
    let err: LogEntry['err'];

    const { args } = entry;
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (typeof arg === 'string') {
        message += parts++ === 0 ? arg : ' ' + arg;
      } else if (arg instanceof Error) {
        const serialized = serializeError(arg);
        err = err === undefined ? serialized : Array.isArray(err) ? [...err, serialized] : [err, serialized];
      } else if (isFieldObject(arg)) {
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

  private formatText(entry: FormattedLogEntry, args: any[]): string {
    const { enableSyntaxHighlighting, enableColors } = this.config;
    return this.formatMessage(entry, this.joinArgs(args, enableSyntaxHighlighting && enableColors));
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

  private joinArgs(args: any[], highlight: boolean): string {
    let out = '';
    for (let i = 0; i < args.length; i++) {
      if (i > 0) out += ' ';
      const arg = args[i];
      const text = stringifyArg(arg);
      out += highlight && typeof arg !== 'string' && !(arg instanceof Error) ? highlightStringifiedJson(text) : text;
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

  /** Entries without fields of their own reuse the context's encoding. */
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
