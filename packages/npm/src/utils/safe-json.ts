/**
 * `JSON.stringify` that never throws. The native call runs first; only if it
 * throws does a slower pass run, writing cycles as `"[Circular]"` and BigInts
 * as decimal strings.
 */
export function safeStringify(value: unknown, indent?: number): string | undefined {
  try {
    return indent === undefined ? JSON.stringify(value) : JSON.stringify(value, null, indent);
  } catch {
    try {
      return JSON.stringify(value, safeReplacer(), indent);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return JSON.stringify(`[Unserializable: ${reason}]`);
    }
  }
}

class ReturnArgument {
  constructor(target: object) {
    return target;
  }
}

/**
 * Remembers on a redacted copy which object it stands for, in a private field
 * of the copy itself. A WeakMap does the same but made redaction 15-25% slower.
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

/** Lets a cycle back to `original` be recognised from inside `copy`. */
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
