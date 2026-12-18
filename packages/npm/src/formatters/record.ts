import type { LogEntry, LogLevel, SerializedError } from '../types/config.js';
import { toIsoString } from '../utils/time.js';

/**
 * The JSON form of a log entry, shared by structured console output,
 * `JsonFormatter`, `FileTransport`, `RemoteTransport` and `BrowserTransport`.
 * Fields sit at the top level between `requestId` and `err`.
 */
export interface SerializedLogEntry {
  timestamp?: string;
  level: LogLevel;
  message: string;
  requestId?: string;
  err?: SerializedError | SerializedError[];
  [field: string]: unknown;
}

/** Which keys to write. All default to `true`. */
export interface JsonRecordOptions {
  timestamp?: boolean;
  level?: boolean;
  message?: boolean;
  fields?: boolean;
  requestId?: boolean;
}

const RESERVED_KEYS: ReadonlySet<string> = new Set(['timestamp', 'level', 'message', 'requestId', 'err']);

/** A field named like a core key is written as `_<key>`, so it never overrides one. */
function fieldKey(key: string): string {
  return RESERVED_KEYS.has(key) ? '_' + key : key;
}

function withoutReservedKeys(fields: Record<string, unknown>): Record<string, unknown> {
  for (const key in fields) {
    if (!RESERVED_KEYS.has(key)) continue;
    const renamed: Record<string, unknown> = {};
    for (const k in fields) renamed[fieldKey(k)] = fields[k];
    return renamed;
  }
  return fields;
}

/** Fields as the members of a JSON object, without braces: `"a":1,"b":2`, or '' when none. */
export function encodeFields(fields: Record<string, unknown> | undefined): string {
  if (!fields) return '';
  return JSON.stringify(withoutReservedKeys(fields)).slice(1, -1);
}

export function toJsonRecord(entry: LogEntry, options: JsonRecordOptions = {}): SerializedLogEntry {
  const record = {} as SerializedLogEntry;
  if (options.timestamp !== false) record.timestamp = toIsoString(entry.timestamp);
  if (options.level !== false) record.level = entry.level;
  if (options.message !== false) record.message = entry.message;
  if (options.requestId !== false && entry.requestId) record.requestId = entry.requestId;
  if (options.fields !== false && entry.fields) {
    for (const key in entry.fields) record[fieldKey(key)] = entry.fields[key];
  }
  if (entry.err) record.err = entry.err;
  return record;
}

/**
 * `toJsonRecord` as one compact JSON line. Built by concatenation so the key
 * order holds even for integer-like field names.
 */
export function formatJsonLine(entry: LogEntry, options: JsonRecordOptions = {}): string {
  return jsonLine(entry, options, options.fields !== false ? encodeFields(entry.fields) : '');
}

/** `formatJsonLine` with the fields already encoded, so a logger can reuse its context's encoding. */
export function jsonLine(entry: LogEntry, options: JsonRecordOptions, fieldsJson: string): string {
  // Every member is written with a leading comma; the first one is dropped at the end.
  let line = '';
  if (options.timestamp !== false) line += ',"timestamp":"' + toIsoString(entry.timestamp) + '"';
  if (options.level !== false) line += ',"level":"' + entry.level + '"';
  if (options.message !== false) line += ',"message":' + JSON.stringify(entry.message);
  if (options.requestId !== false && entry.requestId) line += ',"requestId":' + JSON.stringify(entry.requestId);
  if (fieldsJson) line += ',' + fieldsJson;
  if (entry.err) line += ',"err":' + JSON.stringify(entry.err);
  return '{' + line.slice(1) + '}';
}
