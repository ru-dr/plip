import type { FormattedLogEntry } from '../types/config.js';
import { toIsoString } from '../utils/time.js';

export interface JsonFormatterOptions {
  includeTimestamp?: boolean;
  includeLevel?: boolean;
  includeMessage?: boolean;
  includeContext?: boolean;
  includeRequestId?: boolean;
  pretty?: boolean;
}

/** Formats entries as one JSON object each. Every field is included by default. */
export class JsonFormatter {
  private readonly options: Readonly<Required<JsonFormatterOptions>>;

  constructor(options: JsonFormatterOptions = {}) {
    this.options = {
      includeTimestamp: options.includeTimestamp ?? true,
      includeLevel: options.includeLevel ?? true,
      includeMessage: options.includeMessage ?? true,
      includeContext: options.includeContext ?? true,
      includeRequestId: options.includeRequestId ?? true,
      pretty: options.pretty ?? false,
    };
  }

  format(entry: FormattedLogEntry): string {
    const { options } = this;
    const output: Record<string, unknown> = {};

    if (options.includeTimestamp) output.timestamp = toIsoString(entry.timestamp);
    if (options.includeLevel) output.level = entry.level;
    if (options.includeMessage) output.message = entry.message;
    if (options.includeContext && entry.context) output.context = entry.context;
    if (options.includeRequestId && entry.requestId) output.requestId = entry.requestId;

    return JSON.stringify(output, null, options.pretty ? 2 : undefined);
  }
}
