import { describe, test, expect } from 'bun:test';
import { createPlip, JsonFormatter } from '../src/index.js';
import type { FormattedLogEntry } from '../src/types/config.js';

describe('structured output fast path', () => {
  test('is byte-identical to JsonFormatter', () => {
    const seen: FormattedLogEntry[] = [];
    const base = createPlip({ devOnly: false, enableStructuredOutput: true, enableColors: false });
    base.clearTransports();
    base.addTransport({ name: 'capture', log: (e) => { seen.push(e); } });
    const formatter = new JsonFormatter({ pretty: false });

    base.info('plain "quoted"\n', { a: 1, s: 'x\u2028' });
    base.child({ requestId: 'r-"1"', nested: { k: [1, 2] } }).warn('child', { b: true });
    base.configure({ includeRequestId: true }).error(new Error('boom'));
    base.configure({ includeContext: false }).child({ hidden: 1 }).debug('no ctx');

    expect(seen).toHaveLength(4);
    for (const entry of seen) {
      expect(entry.formattedMessage).toBe(formatter.format(entry));
    }
  });
});
