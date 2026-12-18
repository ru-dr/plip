export const REDACTED = '[REDACTED]';

/** Log fields describing an error. */
export function errorFields(error: Error): { error: string; stack: string | undefined } {
  return { error: error.message, stack: error.stack };
}
