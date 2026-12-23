import type { FormattedLogEntry } from '../types/config.js';
import { formatJsonLine, toJsonRecord, type JsonRecordOptions } from './record.js';
import { safeStringify } from '../utils/safe-json.js';

export interface JsonFormatterOptions {
  includeTimestamp?: boolean;
  includeLevel?: boolean;
  includeMessage?: boolean;
  /** Writes `fields` (context plus plain-object arguments). */
  includeContext?: boolean;
  includeRequestId?: boolean;
  pretty?: boolean;
}

/** Formats entries as one JSON object each. Every key is included by default. */
export class JsonFormatter {
  private readonly record: Readonly<JsonRecordOptions>;
  private readonly pretty: boolean;

  constructor(options: JsonFormatterOptions = {}) {
    this.record = {
      timestamp: options.includeTimestamp ?? true,
      level: options.includeLevel ?? true,
      message: options.includeMessage ?? true,
      fields: options.includeContext ?? true,
      requestId: options.includeRequestId ?? true,
    };
    this.pretty = options.pretty ?? false;
  }

  format(entry: FormattedLogEntry): string {
    return this.pretty
      ? safeStringify(toJsonRecord(entry, this.record), 2) ?? '{}'
      : formatJsonLine(entry, this.record);
  }
}
