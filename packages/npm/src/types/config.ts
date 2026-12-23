export type LogLevel = "info" | "warn" | "error" | "success" | "debug" | "trace" | "verbose";

export type ColorFn = (text: string) => string;

/** Called when a transport throws or rejects. */
export type LogErrorHandler = (error: unknown, transportName: string) => void;

export interface PlipTheme {
  colors: Record<LogLevel, ColorFn>;
  /** Reduced-emphasis variants, used for the message text. */
  dimColors: Record<LogLevel, ColorFn>;
}

export interface PlipConfig {
  silent?: boolean;
  enableColors?: boolean;
  enableSyntaxHighlighting?: boolean;
  theme?: Partial<PlipTheme>;
  /** Explicit allowlist of levels. Combined with `minLevel` when both are set. */
  enabledLevels?: LogLevel[];
  /** Severity threshold: levels ranked below this one are dropped. */
  minLevel?: LogLevel;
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

/**
 * A config with every presentation option resolved. `minLevel`, `onError` and
 * `bufferOutput` stay optional because "unset" is meaningful for them.
 */
export type ResolvedPlipConfig =
  Required<Omit<PlipConfig, 'minLevel' | 'onError' | 'bufferOutput'>> & Pick<PlipConfig, 'minLevel' | 'onError' | 'bufferOutput'>;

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
  level: LogLevel;
  message: string;
  timestamp: Date;
  fields?: Record<string, unknown>;
  err?: SerializedError | SerializedError[];
  requestId?: string;
  /** The call's arguments, unchanged. */
  args: unknown[];
}

export interface FormattedLogEntry extends LogEntry {
  formattedMessage: string;
}
