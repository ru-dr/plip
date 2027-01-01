import type { SerializedError } from '../types/config.js';
import { safeStringify } from '../utils/safe-json.js';

/** Causes deeper than this are written as their message only. */
const MAX_CAUSE_DEPTH = 8;

const ERROR_CORE_KEYS: ReadonlySet<string> = new Set(['name', 'message', 'stack', 'cause']);

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && value.constructor === Object;
}

/** Whether an argument is merged into the entry's fields instead of its message. */
export function isFieldObject(arg: unknown): arg is Record<string, unknown> {
  return isPlainObject(arg) && typeof arg['toJSON'] !== 'function';
}

/** An argument as it appears in the text output. */
export function stringifyArg(arg: unknown): string {
  if (typeof arg === 'string') return arg;
  if (arg instanceof Error) return arg.stack || `${arg.name}: ${arg.message}`;
  return safeStringify(arg, 2) ?? '';
}

/** A non-string, non-field, non-error argument as it appears in `message`. */
export function messagePart(arg: unknown): string {
  if (arg !== null && typeof arg === 'object') return safeStringify(arg) ?? '';
  return arg === undefined || typeof arg === 'function' || typeof arg === 'symbol' ? '' : String(arg);
}

function serializeCause(cause: unknown, depth: number): unknown {
  if (!(cause instanceof Error)) return cause;
  return depth < MAX_CAUSE_DEPTH ? serializeError(cause, depth + 1) : { name: cause.name, message: cause.message };
}

export function serializeError(error: Error, depth = 0): SerializedError {
  const serialized: SerializedError = { name: error.name, message: error.message };
  if (error.stack) serialized.stack = error.stack;
  // for-in allocates no key array on the hot path.
  for (const key in error) {
    if (!ERROR_CORE_KEYS.has(key) && Object.hasOwn(error, key)) {
      serialized[key] = (error as unknown as Record<string, unknown>)[key];
    }
  }
  if (error.cause !== undefined) serialized.cause = serializeCause(error.cause, depth);
  return serialized;
}
