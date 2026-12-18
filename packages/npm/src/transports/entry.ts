import type { FormattedLogEntry } from '../types/config.js';
import { toIsoString } from '../utils/time.js';

/** Plain, JSON-ready form of a log entry, as stored or sent by transports. */
export interface SerializedLogEntry {
  timestamp: string;
  level: string;
  message: string;
  context?: Record<string, any>;
  requestId?: string;
}

export function serializeEntry(entry: FormattedLogEntry): SerializedLogEntry {
  return {
    timestamp: toIsoString(entry.timestamp),
    level: entry.level,
    message: entry.message,
    context: entry.context,
    requestId: entry.requestId,
  };
}
