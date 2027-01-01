import type { FieldSerializer, PlipConfig, RedactOptions, SerializedError } from '../types/config.js';
import { REDACTED } from '../utils/constants.js';
import { markCopy, unserializable } from '../utils/safe-json.js';
import { isFieldObject, serializeError } from './args.js';

type Fields = Record<string, unknown>;
type Censor = (value: unknown, path: string[]) => unknown;

/** What to do with one key, and with the keys below it. */
interface Rule {
  serialize?: FieldSerializer;
  redact?: boolean;
  keys: Map<string, Rule>;
  /** Applies to every key (`*`). */
  any?: Rule;
}

/** Returned by a censor to drop the key. */
const REMOVE = Symbol('remove');

const newRule = (): Rule => ({ keys: new Map() });

function childRule(rule: Rule, key: string): Rule {
  let child = rule.keys.get(key);
  if (!child) rule.keys.set(key, child = newRule());
  return child;
}

/** Splits `a.b`, `a.*.b`, `a[0]`, `a[*].b` and `a["x-y"]` into keys. */
export function parsePath(path: string): string[] {
  const keys: string[] = [];
  const token = /(?:^|\.)([^.[\]"']+)|\[(?:"([^"]+)"|'([^']+)'|(\d+|\*))\]/y;
  while (token.lastIndex < path.length) {
    const match = token.exec(path);
    if (!match) break;
    keys.push((match[1] ?? match[2] ?? match[3] ?? match[4])!);
    if (token.lastIndex === path.length) return keys;
  }
  // Ignoring a malformed path would leave the secret in the logs.
  throw new TypeError(`Plip: invalid redact path ${JSON.stringify(path)}`);
}

function createCensor({ censor, remove }: RedactOptions): Censor {
  if (remove) return () => REMOVE;
  if (typeof censor === 'function') return (value, path) => censor(value, path.slice());
  return () => censor ?? REDACTED;
}

function copyOf(source: object): Fields {
  const copy = (Array.isArray(source) ? source.slice() : { ...source }) as Fields;
  markCopy(copy, source);
  return copy;
}

const hiddenProperty = (value: unknown): PropertyDescriptor => ({ value, enumerable: false, configurable: true, writable: true });

/** An error of the same type as `error` that carries only the values in `safe`. */
function standInError(error: Error, original: SerializedError, safe: SerializedError): Error {
  const message = String(safe.message ?? '');
  let { stack } = safe;
  // The stack repeats the message, which may be what was hidden.
  if (typeof stack === 'string' && original.message !== '' && message !== original.message) {
    stack = stack.replaceAll(original.message, () => message);
  }
  const standIn = Object.create(Object.getPrototypeOf(error) as object, Object.getOwnPropertyDescriptors({ ...safe })) as Error;
  return Object.defineProperties(standIn, {
    name: hiddenProperty(safe.name ?? 'Error'),
    message: hiddenProperty(message),
    // Set even when undefined: some engines have a `stack` getter on the prototype.
    stack: hiddenProperty(stack),
  });
}

/** Applies `redact` and `serializers`. Copies the objects it changes, never the caller's. */
export class FieldTransform {
  private readonly root = newRule();
  private readonly censor: Censor;

  constructor(redact: RedactOptions, serializers: Record<string, FieldSerializer>) {
    this.censor = createCensor(redact);

    for (const [key, serialize] of Object.entries(serializers)) {
      childRule(this.root, key).serialize = serialize;
    }
    for (const path of redact.paths) {
      let rule = this.root;
      for (const key of parsePath(path)) {
        rule = key === '*' ? (rule.any ??= newRule()) : childRule(rule, key);
      }
      rule.redact = true;
    }
  }

  /** One argument of a log call. */
  argument(arg: unknown): unknown {
    if (arg === null || typeof arg !== 'object') return arg;
    if (arg instanceof Error) return this.error(arg);
    return isFieldObject(arg) ? this.fields(arg) : this.messageObject(arg);
  }

  fields(fields: Fields): Fields {
    try {
      return this.apply(fields, this.root, []) as Fields;
    } catch (error) {
      return { _fields: unserializable(error) };
    }
  }

  private error(error: Error): Error {
    const serialized = serializeError(error);
    let safe = serialized;
    try {
      for (const rule of [this.root.keys.get('err'), this.root.any]) {
        if (rule?.redact) safe = { name: error.name, message: REDACTED };
        else if (rule) safe = this.apply(safe, rule, ['err']) as SerializedError;
      }
    } catch (failure) {
      safe = { name: error.name, message: unserializable(failure) };
    }
    return safe === serialized ? error : standInError(error, serialized, safe);
  }

  /** An array or class instance, which is written as JSON inside the message. */
  private messageObject(value: object): unknown {
    try {
      const result = this.apply(value, this.root, []);
      if (result === value || Array.isArray(result)) return result;
      // A bare plain object would be merged into the fields.
      return { toJSON: () => result };
    } catch (error) {
      return unserializable(error);
    }
  }

  /** Returns `value` itself when no rule changed anything below it. */
  private apply(value: unknown, rule: Rule, path: string[]): unknown {
    if (value === null || typeof value !== 'object') return value;
    // Rules match the output, so toJSON runs first.
    const { toJSON } = value as { toJSON?: unknown };
    const source: unknown = typeof toJSON === 'function' ? toJSON.call(value, path[path.length - 1] ?? '') : value;
    if (source === null || typeof source !== 'object') return source;

    let result = source as Fields;
    const visit = (key: string, keyRule: Rule): void => {
      let current: unknown;
      let changed: unknown;
      path.push(key);
      const depth = path.length;
      try {
        current = result[key];
        changed = this.change(current, keyRule, path);
      } catch (error) {
        changed = unserializable(error);
      }
      // Also drops keys that a throw further down left behind.
      path.length = depth - 1;
      if (changed === current) return;
      if (result === source) result = copyOf(source);
      if (changed === REMOVE) delete result[key];
      else result[key] = changed;
    };

    for (const [key, keyRule] of rule.keys) {
      if (Object.hasOwn(result, key)) visit(key, keyRule);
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

/** Null when neither option is set, so loggers without them skip the work. */
export function createFieldTransform(config: Partial<PlipConfig>): FieldTransform | null {
  const redact = Array.isArray(config.redact) ? { paths: config.redact } : config.redact ?? { paths: [] };
  const serializers = config.serializers ?? {};
  const unused = redact.paths.length === 0 && Object.keys(serializers).length === 0;
  return unused ? null : new FieldTransform(redact, serializers);
}
