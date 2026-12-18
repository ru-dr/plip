import type { FormattedLogEntry, SerializedError } from '../types/config.js';
import { toIsoString } from '../utils/time.js';
import { encodeFields } from './record.js';

export interface TextFormatterOptions {
  includeTimestamp?: boolean;
  includeLevel?: boolean;
  includeRequestId?: boolean;
  timestampFormat?: 'iso' | 'local' | 'time';
  levelPadding?: number;
}

const LINE_BREAKS = /\r|\n/g;

/** Keeps an entry on one line: line breaks become the two-character escapes `\n` and `\r`. */
function escapeLineBreaks(text: string): string {
  return text.replace(LINE_BREAKS, (match) => (match === '\n' ? '\\n' : '\\r'));
}

/** `err=<name>: <message>`, followed by the rest of the stack. */
function formatError(error: SerializedError): string {
  const header = `${error.name}: ${error.message}`;
  const { stack } = error;
  const trace = !stack ? '' : stack.startsWith(header) ? stack.slice(header.length) : '\n' + stack;
  return 'err=' + escapeLineBreaks(header + trace);
}

/**
 * Formats each entry as one uncolored line:
 * `<timestamp> [LEVEL] [requestId] message {fields} err=<name>: <message>`.
 */
export class TextFormatter {
  private readonly options: Readonly<Required<TextFormatterOptions>>;

  constructor(options: TextFormatterOptions = {}) {
    this.options = {
      includeTimestamp: options.includeTimestamp ?? true,
      includeLevel: options.includeLevel ?? true,
      includeRequestId: options.includeRequestId ?? true,
      timestampFormat: options.timestampFormat ?? 'iso',
      levelPadding: options.levelPadding ?? 7,
    };
  }

  format(entry: FormattedLogEntry): string {
    const { options } = this;
    const parts: string[] = [];

    if (options.includeTimestamp) parts.push(this.formatTimestamp(entry.timestamp));
    if (options.includeLevel) parts.push(`[${entry.level.toUpperCase().padEnd(options.levelPadding)}]`);
    if (options.includeRequestId && entry.requestId) parts.push(`[${entry.requestId}]`);
    // formattedMessage carries ANSI codes, which must not reach plain-text sinks.
    if (entry.message) parts.push(escapeLineBreaks(entry.message));
    const fields = encodeFields(entry.fields, options.includeRequestId ? entry.requestId : undefined);
    if (fields) parts.push('{' + fields + '}');
    if (entry.err) {
      for (const error of Array.isArray(entry.err) ? entry.err : [entry.err]) parts.push(formatError(error));
    }

    return parts.join(' ');
  }

  private formatTimestamp(timestamp: Date): string {
    switch (this.options.timestampFormat) {
      case 'local':
        return timestamp.toLocaleString();
      case 'time':
        return timestamp.toLocaleTimeString();
      default:
        return toIsoString(timestamp);
    }
  }
}
