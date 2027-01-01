export type LogLevel = "info" | "warn" | "error" | "success" | "debug" | "trace" | "verbose";

/** A built-in level, or the name of one of `customLevels`. */
export type LevelName = LogLevel | (string & {});

export type ColorFn = (text: string) => string;

/** Called when a transport throws or rejects. */
export type LogErrorHandler = (error: unknown, transportName: string) => void;

export interface PlipTheme {
  colors: Record<LogLevel, ColorFn>;
  /** Reduced-emphasis variants, used for the message text. */
  dimColors: Record<LogLevel, ColorFn>;
}

/** Returns what to log in place of a field's value. */
export type FieldSerializer = (value: any) => unknown;

export interface RedactOptions {
  /**
   * Where the sensitive values are: `password`, `user.token`, `items[*].card`,
   * `*.secret`, `headers["x-api-key"]`. `*` stands for every key at one depth.
   * Properties of `Error` arguments start with `err`, as in `err.config.auth`.
   */
  paths: string[];
  /** Written in place of the value. Defaults to `[REDACTED]`. */
  censor?: string | ((value: unknown, path: string[]) => unknown);
  /** Leave the key out instead of writing the censor. */
  remove?: boolean;
}

export interface PlipConfig {
  silent?: boolean;
  enableColors?: boolean;
  enableSyntaxHighlighting?: boolean;
  theme?: Partial<PlipTheme>;
  /** Explicit allowlist of levels. Combined with `minLevel` when both are set. */
  enabledLevels?: LevelName[];
  /** Severity threshold: levels ranked below this one are dropped. */
  minLevel?: LevelName;
  /**
   * Extra levels by name, with a severity on the scale of `LOG_LEVEL_SEVERITY`
   * (`info` is 40, `warn` 50, `error` 60). Each becomes a method on the logger.
   * From 50 up they are written to stderr.
   */
  customLevels?: Record<string, number>;
  /** Hides sensitive fields in every output. A list is short for `{ paths }`. */
  redact?: string[] | RedactOptions;
  /** Converts top-level fields by name before they are logged. Runs before `redact`. */
  serializers?: Record<string, FieldSerializer>;
  devOnly?: boolean;
  enableTimestamp?: boolean;
  enableStructuredOutput?: boolean;
  includeRequestId?: boolean;
  includeContext?: boolean;
  onError?: LogErrorHandler;
  /**
   * Buffers the default console output. `true` means 16 KiB; a number sets the
   * size in characters. Off by default. See `ConsoleTransportConfig.buffer`.
   */
  bufferOutput?: boolean | number;
}

/** Options that stay optional in a resolved config because "unset" is meaningful for them. */
type UnsetOptions = 'minLevel' | 'onError' | 'bufferOutput' | 'customLevels' | 'redact' | 'serializers';

/** A config with every presentation option resolved. */
export type ResolvedPlipConfig = Required<Omit<PlipConfig, UnsetOptions>> & Pick<PlipConfig, UnsetOptions>;

export interface SerializedError {
  name: string;
  message: string;
  stack?: string;
  /** `error.cause`: a serialized error when the cause is an Error, otherwise the value as is. */
  cause?: unknown;
  /** The error's own enumerable properties, such as `code` or `statusCode`. */
  [property: string]: unknown;
}

/**
 * One log call, split once by the logger: `message` holds the text arguments,
 * `fields` the context merged with every plain-object argument (later keys
 * win), and `err` every `Error` argument (an array when there are several).
 */
export interface LogEntry {
  /** For a custom level, its name. */
  level: LogLevel;
  /** Set for custom levels only. */
  severity?: number;
  message: string;
  timestamp: Date;
  fields?: Record<string, unknown>;
  err?: SerializedError | SerializedError[];
  requestId?: string;
  /** The call's arguments. Objects in them have `redact` and `serializers` applied. */
  args: unknown[];
}

export interface FormattedLogEntry extends LogEntry {
  formattedMessage: string;
}
