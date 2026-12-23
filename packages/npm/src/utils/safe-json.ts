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

/** Replaces only real cycles: an object shared by two branches is written twice. */
function safeReplacer(): (this: unknown, key: string, value: unknown) => unknown {
  const ancestors: unknown[] = [];
  return function (this: unknown, _key: string, value: unknown): unknown {
    if (typeof value === 'bigint') return value.toString();
    if (value === null || typeof value !== 'object') return value;
    while (ancestors.length > 0 && ancestors[ancestors.length - 1] !== this) ancestors.pop();
    if (ancestors.includes(value)) return '[Circular]';
    ancestors.push(value);
    return value;
  };
}
