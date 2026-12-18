import type { FormattedLogEntry } from '../types/config.js';
import { formatJsonLine, toJsonRecord, type JsonRecordOptions } from './record.js';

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
      ? JSON.stringify(toJsonRecord(entry, this.record), null, 2)
      : formatJsonLine(entry, this.record);
  }
}
