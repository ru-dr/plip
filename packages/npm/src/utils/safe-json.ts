/** Written in place of a value that could not be read or serialized. */
export function unserializable(error: unknown): string {
  return `[Unserializable: ${error instanceof Error ? error.message : String(error)}]`;
}

/** `JSON.stringify` that never throws. Cycles become `"[Circular]"`, BigInts decimal strings. */
export function safeStringify(value: unknown, indent?: number): string | undefined {
  try {
    return indent === undefined ? JSON.stringify(value) : JSON.stringify(value, null, indent);
  } catch {
    try {
      return JSON.stringify(value, safeReplacer(), indent);
    } catch (error) {
      return JSON.stringify(unserializable(error));
    }
  }
}

class ReturnArgument {
  constructor(target: object) {
    return target;
  }
}

/**
 * Stores a copy's original in a private field added to the copy itself.
 * A WeakMap would do the same but made redaction 15-25% slower.
 */
class CopyMark extends ReturnArgument {
  #original: object;

  constructor(copy: object, original: object) {
    super(copy);
    this.#original = original;
  }

  static originalOf(value: object): object | undefined {
    return #original in value ? (value as CopyMark).#original : undefined;
  }
}

/** Makes a reference to `original` inside `copy` count as a cycle. */
export function markCopy(copy: object, original: object): void {
  new CopyMark(copy, original);
}

/** Replaces only real cycles: an object shared by two branches is written twice. */
function safeReplacer(): (this: unknown, key: string, value: unknown) => unknown {
  const ancestors: unknown[] = [];
  return function (this: unknown, _key: string, value: unknown): unknown {
    if (typeof value === 'bigint') return value.toString();
    if (value === null || typeof value !== 'object') return value;
    while (ancestors.length > 0 && ancestors[ancestors.length - 1] !== this) ancestors.pop();
    if (ancestors.some((a) => a === value || CopyMark.originalOf(a as object) === value)) return '[Circular]';
    ancestors.push(value);
    return value;
  };
}
