import type { FieldSerializer, PlipConfig, RedactOptions, SerializedError } from '../types/config.js';
import { markCopy } from '../utils/safe-json.js';

export const DEFAULT_CENSOR = '[REDACTED]';

/** What to do at one key. Built once per configuration from `redact` and `serializers`. */
interface Rule {
  serialize?: FieldSerializer;
  redact?: boolean;
  /** Rules for named keys below this one. */
  keys: Map<string, Rule>;
  /** Rule for every key below this one (`*`). */
  any?: Rule;
}

type Censor = (value: unknown, path: string[]) => unknown;

/** Returned by the censor to drop the key. */
const REMOVE = Symbol('remove');

const newRule = (): Rule => ({ keys: new Map() });

/** `a.b`, `a.*.b`, `a[0]`, `a[*].b` and `a["x-y"]` as a list of keys. */
export function parsePath(path: string): string[] {
  const keys: string[] = [];
  const token = /(?:^|\.)([^.[\]"']+)|\[(?:"([^"]+)"|'([^']+)'|(\d+|\*))\]/y;
  while (token.lastIndex < path.length) {
    const match = token.exec(path);
    if (!match) break;
    keys.push((match[1] ?? match[2] ?? match[3] ?? match[4])!);
    if (token.lastIndex === path.length) return keys;
  }
  // A path that silently matched nothing would leave the secret in the logs.
  throw new TypeError(`Plip: invalid redact path ${JSON.stringify(path)}`);
}

function reason(error: unknown): string {
  return `[Unserializable: ${error instanceof Error ? error.message : String(error)}]`;
}

function copyOf(source: object): Record<string, unknown> {
  const copy = (Array.isArray(source) ? source.slice() : { ...source }) as Record<string, unknown>;
  markCopy(copy, source);
  return copy;
}

/**
 * Applies `redact` and `serializers` to logged values. Values are never changed
 * in place: only the objects on the way to a match are copied.
 */
export class FieldTransform {
  private readonly root = newRule();
  private readonly censor: Censor;

  constructor(redact: RedactOptions | undefined, serializers: Record<string, FieldSerializer> | undefined) {
    const censor = redact?.censor ?? DEFAULT_CENSOR;
    this.censor = redact?.remove ? () => REMOVE : typeof censor === 'function' ? (value, path) => censor(value, path.slice()) : () => censor;

    for (const key of Object.keys(serializers ?? {})) {
      this.child(this.root, key).serialize = serializers![key];
    }
    for (const path of redact?.paths ?? []) {
      let rule = this.root;
      for (const key of parsePath(path)) {
        rule = key === '*' ? (rule.any ??= newRule()) : this.child(rule, key);
      }
      rule.redact = true;
    }
  }

  /** A context or plain-object argument. */
  fields(fields: Record<string, unknown>): Record<string, unknown> {
    try {
      return this.apply(fields, this.root, []) as Record<string, unknown>;
    } catch (error) {
      return { _fields: reason(error) };
    }
  }

  /**
   * An `Error` argument, given with its serialized form. Paths start with `err`.
   * Returns a stand-in error when something changed, so the text output, which
   * prints the stack, is covered as well.
   */
  error(error: Error, serialized: SerializedError): Error {
    let result: SerializedError = serialized;
    try {
      for (const rule of [this.root.keys.get('err'), this.root.any]) {
        if (rule?.redact) result = { name: error.name, message: DEFAULT_CENSOR };
        else if (rule) result = this.apply(result, rule, ['err']) as SerializedError;
      }
    } catch (failure) {
      result = { name: error.name, message: reason(failure) };
    }
    if (result === serialized) return error;

    const safe = Object.create(Object.getPrototypeOf(error) as object, Object.getOwnPropertyDescriptors({ ...result })) as Error;
    const message = String(result.message ?? '');
    // The stack starts with the message, which may be what was hidden.
    const stack = typeof result.stack === 'string' && message !== serialized.message && serialized.message !== ''
      ? result.stack.replaceAll(serialized.message, () => message)
      : result.stack;
    // `stack` is set even when it was removed: some engines have a getter on the prototype.
    for (const [key, value] of [['name', result.name ?? 'Error'], ['message', message], ['stack', stack]] as const) {
      Object.defineProperty(safe, key, { value, enumerable: false, configurable: true, writable: true });
    }
    return safe;
  }

  /** Any other object argument, which is written as JSON inside the message. */
  argument(value: object): unknown {
    let result: unknown;
    try {
      result = this.apply(value, this.root, []);
    } catch (error) {
      return reason(error);
    }
    if (result === value || Array.isArray(result)) return result;
    // Wrapped so that the logger still treats it as message text and not as fields.
    return { toJSON: () => result };
  }

  private child(rule: Rule, key: string): Rule {
    let next = rule.keys.get(key);
    if (!next) rule.keys.set(key, next = newRule());
    return next;
  }

  /**
   * `value`, or a copy of it when a rule below changed something. `path` is one
   * array for the whole walk; the censor gets a copy.
   */
  private apply(value: unknown, rule: Rule, path: string[]): unknown {
    if (value === null || typeof value !== 'object') return value;
    // Rules match what ends up in the output, so toJSON runs first.
    const { toJSON } = value as { toJSON?: unknown };
    const source: unknown = typeof toJSON === 'function' ? toJSON.call(value, path[path.length - 1] ?? '') : value;
    if (source === null || typeof source !== 'object') return source;

    let result = source as Record<string, unknown>;
    const visit = (key: string, next: Rule): void => {
      let changed: unknown;
      let current: unknown;
      const depth = path.push(key);
      try {
        current = result[key];
        changed = this.change(current, next, path);
      } catch (error) {
        changed = reason(error);
      }
      path.length = depth - 1;
      if (changed === current) return;
      if (result === source) result = copyOf(source);
      if (changed === REMOVE) delete result[key];
      else result[key] = changed;
    };

    for (const [key, next] of rule.keys) {
      if (Object.hasOwn(result, key)) visit(key, next);
    }
    if (rule.any) {
      for (const key of Object.keys(result)) visit(key, rule.any);
    }
    return result;
  }

  private change(value: unknown, rule: Rule, path: string[]): unknown {
    const serialized = rule.serialize ? rule.serialize(value) : value;
    if (rule.redact) return serialized === undefined ? undefined : this.censor(serialized, path);
    return rule.keys.size > 0 || rule.any ? this.apply(serialized, rule, path) : serialized;
  }
}

/** Null when neither option is set, so that loggers without them skip this entirely. */
export function createFieldTransform({ redact, serializers }: Partial<PlipConfig>): FieldTransform | null {
  const options = Array.isArray(redact) ? { paths: redact } : redact;
  const active = (options?.paths.length ?? 0) > 0 || (serializers !== undefined && Object.keys(serializers).length > 0);
  return active ? new FieldTransform(options, serializers) : null;
}
