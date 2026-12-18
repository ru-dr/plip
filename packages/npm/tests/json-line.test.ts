import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { createPlip, JsonFormatter, TextFormatter, RemoteTransport, BrowserTransport, toJsonRecord, formatJsonLine } from '../src/index.js';
import type { FormattedLogEntry, PlipConfig } from '../src/types/config.js';
import type { Logger } from '../src/types/logger.js';

function capture(config: Partial<PlipConfig> = {}): { logger: Logger; entries: FormattedLogEntry[] } {
  const entries: FormattedLogEntry[] = [];
  const logger = createPlip({ devOnly: false, enableColors: false, ...config });
  logger.clearTransports();
  logger.addTransport({ name: 'capture', log: (e) => { entries.push(e); } });
  return { logger, entries };
}

function errorWithStack(message: string, stack?: string): Error {
  const error = new Error(message);
  error.stack = stack ?? '';
  return error;
}

describe('entry model', () => {
  test('strings and scalars join into message with one space', () => {
    // Structured mode: the text console still renders bigint through JSON.stringify, which throws.
    const { logger, entries } = capture({ enableStructuredOutput: true });
    logger.info('a', 1, true, 10n, null, undefined, 'b');

    expect(entries[0]!.message).toBe('a 1 true 10 null  b');
    expect(entries[0]!.fields).toBeUndefined();
    expect(entries[0]!.err).toBeUndefined();
  });

  test('functions and symbols become empty text', () => {
    const { logger, entries } = capture();
    logger.info('x', () => 1, Symbol('s'), 'y');

    expect(entries[0]!.message).toBe('x   y');
  });

  test('arrays, Dates and class instances are compact JSON in message', () => {
    class Point { constructor(public x: number, public y: number) {} }
    const { logger, entries } = capture();
    logger.info('values', [1, 'two', null], new Date(0), new Point(1, 2), new Map([['k', 1]]));

    expect(entries[0]!.message).toBe('values [1,"two",null] "1970-01-01T00:00:00.000Z" {"x":1,"y":2} {}');
    expect(entries[0]!.fields).toBeUndefined();
  });

  test('a plain object with toJSON is serialized into message', () => {
    const { logger, entries } = capture();
    logger.info({ toJSON: () => ({ replaced: true }) });

    expect(entries[0]!.message).toBe('{"replaced":true}');
    expect(entries[0]!.fields).toBeUndefined();
  });

  test('plain objects merge into fields left to right', () => {
    const { logger, entries } = capture();
    logger.info('merge', { a: 1, b: 1 }, 'tail', { b: 2, c: 3 });

    expect(entries[0]!.message).toBe('merge tail');
    expect(entries[0]!.fields).toEqual({ a: 1, b: 2, c: 3 });
  });

  test('call fields override context, and the context object is not mutated', () => {
    const { logger, entries } = capture();
    const context = { svc: 'api', userId: 1 };
    logger.child(context).info('override', { userId: 2 });
    logger.child(context).info('plain');

    expect(entries[0]!.fields).toEqual({ svc: 'api', userId: 2 });
    expect(entries[1]!.fields).toEqual({ svc: 'api', userId: 1 });
    expect(context).toEqual({ svc: 'api', userId: 1 });
  });

  test('context is left out with includeContext: false', () => {
    const { logger, entries } = capture({ includeContext: false });
    logger.child({ hidden: 1 }).info('x', { shown: 2 });

    expect(entries[0]!.fields).toEqual({ shown: 2 });
  });

  test('empty objects leave fields undefined', () => {
    const { logger, entries } = capture();
    logger.info('x', {});

    expect(entries[0]!.fields).toBeUndefined();
  });

  test('one Error becomes an err object; the stack is omitted when absent', () => {
    const { logger, entries } = capture();
    logger.error('failed', errorWithStack('boom', 'Error: boom\n    at f (a.js:1:1)'));
    logger.error(new TypeError('bad'));
    const noStack = new RangeError('range');
    noStack.stack = '';
    logger.error(noStack);

    expect(entries[0]!.message).toBe('failed');
    expect(entries[0]!.err).toEqual({ name: 'Error', message: 'boom', stack: 'Error: boom\n    at f (a.js:1:1)' });
    // An error logged on its own takes the error's message.
    expect(entries[1]!.message).toBe('bad');
    expect((entries[1]!.err as { name: string }).name).toBe('TypeError');
    expect(entries[2]!.err).toEqual({ name: 'RangeError', message: 'range' });
  });

  test('several Errors become an array, in call order', () => {
    const { logger, entries } = capture();
    logger.error(errorWithStack('one'), 'between', errorWithStack('two'), errorWithStack('three'));

    expect(entries[0]!.message).toBe('between');
    expect(entries[0]!.err).toEqual([
      { name: 'Error', message: 'one' },
      { name: 'Error', message: 'two' },
      { name: 'Error', message: 'three' },
    ]);
  });

  test('args are the raw call arguments', () => {
    const { logger, entries } = capture();
    const payload = { a: 1 };
    logger.child({ svc: 'api' }).info('raw', payload);

    expect(entries[0]!.args).toEqual(['raw', payload]);
    expect(entries[0]!.args[1]).toBe(payload);
  });
});

describe('structured output', () => {
  test('writes keys in order: timestamp, level, message, requestId, fields, err', () => {
    const { logger, entries } = capture({ enableStructuredOutput: true, enableTimestamp: true, includeRequestId: true });
    logger.child({ requestId: 'r-1', svc: 'api' }).error('failed', { userId: 42 }, errorWithStack('boom'));

    const line = entries[0]!.formattedMessage;
    expect(Object.keys(JSON.parse(line))).toEqual(['timestamp', 'level', 'message', 'requestId', 'svc', 'userId', 'err']);
    expect(line).toEndWith('"level":"error","message":"failed","requestId":"r-1","svc":"api","userId":42,"err":{"name":"Error","message":"boom"}}');
  });

  test('keeps core keys first even for integer-like field names', () => {
    const { logger, entries } = capture({ enableStructuredOutput: true });
    logger.info('n', { 2: 'two', z: 1 });

    expect(entries[0]!.formattedMessage).toBe('{"level":"info","message":"n","2":"two","z":1}');
  });

  test('fields named like core keys get a leading underscore', () => {
    const { logger, entries } = capture({ enableStructuredOutput: true });
    logger.child({ level: 'ctx' }).info('m', { timestamp: 1, message: 'm2', requestId: 'x', err: 'e', other: true });

    expect(entries[0]!.formattedMessage).toBe(
      '{"level":"info","message":"m","_level":"ctx","_timestamp":1,"_message":"m2","_requestId":"x","_err":"e","other":true}'
    );
  });

  test('includes the timestamp only with enableTimestamp', () => {
    const plain = capture({ enableStructuredOutput: true });
    const timed = capture({ enableStructuredOutput: true, enableTimestamp: true });
    plain.logger.info('x');
    timed.logger.info('x');

    expect(plain.entries[0]!.formattedMessage).toBe('{"level":"info","message":"x"}');
    expect(timed.entries[0]!.formattedMessage).toBe(
      `{"timestamp":"${timed.entries[0]!.timestamp.toISOString()}","level":"info","message":"x"}`
    );
  });

  test('matches JsonFormatter and formatJsonLine byte for byte', () => {
    const { logger, entries } = capture({ enableStructuredOutput: true, enableTimestamp: true });
    const formatter = new JsonFormatter();

    logger.info('plain "quoted"\n', { a: 1, s: 'x\u2028' });
    logger.child({ requestId: 'r-"1"', nested: { k: [1, 2] } }).warn('child', { b: true });
    logger.configure({ includeRequestId: true }).error(new Error('boom'));
    logger.configure({ includeContext: false }).child({ hidden: 1 }).debug('no ctx');
    logger.child({ level: 'reserved' }).info('ctx only');

    expect(entries).toHaveLength(5);
    for (const entry of entries) {
      expect(entry.formattedMessage).toBe(formatter.format(entry));
      expect(entry.formattedMessage).toBe(formatJsonLine(entry));
      expect(entry.formattedMessage).toBe(JSON.stringify(toJsonRecord(entry)));
    }
  });
});

describe('JsonFormatter options', () => {
  const entry: FormattedLogEntry = {
    level: 'info',
    message: 'm',
    formattedMessage: '',
    timestamp: new Date('2024-01-01T00:00:00.000Z'),
    fields: { a: 1 },
    requestId: 'r',
    args: [],
  };

  test('each key can be switched off', () => {
    const formatter = new JsonFormatter({ includeTimestamp: false, includeLevel: false, includeMessage: false, includeContext: false, includeRequestId: false });
    expect(formatter.format(entry)).toBe('{}');
  });

  test('pretty output keeps the record shape', () => {
    expect(JSON.parse(new JsonFormatter({ pretty: true }).format(entry))).toEqual(toJsonRecord(entry));
  });
});

describe('remote and browser records', () => {
  const originalFetch = globalThis.fetch;
  const originalStorage = (globalThis as any).localStorage;
  let bodies: any[];

  beforeEach(() => {
    bodies = [];
    globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response('', { status: 200 });
    }) as typeof fetch;
    const data = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
      removeItem: (k: string) => { data.delete(k); },
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    (globalThis as any).localStorage = originalStorage;
  });

  test('have the same shape as the JsonFormatter line', async () => {
    const { logger, entries } = capture({ includeRequestId: true });
    const remote = new RemoteTransport({ name: 'remote', url: 'https://x.dev' });
    const browser = new BrowserTransport({ name: 'browser', useLocalStorage: true, enableConsoleGroup: false });
    const originalLog = console.log;
    console.log = () => {};
    try {
      logger.addTransport(remote).addTransport(browser);
      logger.child({ svc: 'api', level: 'x' }).error('failed', { userId: 42 }, errorWithStack('boom', 'Error: boom\n    at f'));
      await remote.close();
    } finally {
      console.log = originalLog;
    }

    const expected = JSON.parse(new JsonFormatter().format(entries[0]!));
    expect(expected).toMatchObject({ level: 'error', message: 'failed', svc: 'api', _level: 'x', userId: 42 });
    expect(bodies[0].logs[0]).toEqual(expected);
    expect(browser.getLogs()).toEqual([expected]);
  });
});

describe('TextFormatter', () => {
  const base: FormattedLogEntry = {
    level: 'error',
    message: 'first\nsecond\r\nthird',
    formattedMessage: '',
    timestamp: new Date('2024-01-01T00:00:00.000Z'),
    requestId: 'r-1',
    args: [],
  };

  test('writes one line with escaped line breaks, fields and err', () => {
    const line = new TextFormatter().format({
      ...base,
      fields: { userId: 42, level: 'x' },
      err: { name: 'Error', message: 'boom', stack: 'Error: boom\n    at f (a.js:1:1)' },
    });

    expect(line).toBe('2024-01-01T00:00:00.000Z [ERROR  ] [r-1] first\\nsecond\\r\\nthird {"userId":42,"_level":"x"} err=Error: boom\\n    at f (a.js:1:1)');
  });

  test('writes the full stack when it does not start with the error header', () => {
    const line = new TextFormatter({ includeTimestamp: false, includeRequestId: false }).format({
      ...base,
      message: 'm',
      err: { name: 'Error', message: 'boom', stack: 'custom\ntrace' },
    });

    expect(line).toBe('[ERROR  ] m err=Error: boom\\ncustom\\ntrace');
  });

  test('writes each error of several', () => {
    const line = new TextFormatter({ includeTimestamp: false, includeLevel: false, includeRequestId: false }).format({
      ...base,
      message: 'm',
      err: [{ name: 'Error', message: 'one' }, { name: 'TypeError', message: 'two' }],
    });

    expect(line).toBe('m err=Error: one err=TypeError: two');
  });

  test('a logged entry stays on one line', () => {
    const { logger, entries } = capture({ includeRequestId: true });
    logger.child({ requestId: 'r-9' }).error('multi\nline', { userId: 1 }, new Error('boom'));

    const line = new TextFormatter({ includeTimestamp: false }).format(entries[0]!);
    expect(line).not.toContain('\n');
    expect(line).toStartWith('[ERROR  ] [r-9] multi\\nline {"userId":1} err=Error: boom\\n    at ');
  });
});

describe('v3 consistency rules', () => {
  test('a context requestId equal to the entry requestId is written once, as the core key', () => {
    const { logger, entries } = capture({ enableStructuredOutput: true, includeRequestId: true });
    logger.child({ requestId: 'r-1' }).info('x');
    const record = JSON.parse(entries[0]!.formattedMessage);
    expect(record.requestId).toBe('r-1');
    expect(record._requestId).toBeUndefined();
    expect(toJsonRecord(entries[0]!)).not.toHaveProperty('_requestId');
  });

  test('a requestId field is kept, underscored, when the core requestId is not written', () => {
    const { logger, entries } = capture({ enableStructuredOutput: true, includeRequestId: false });
    logger.child({ requestId: 'r-1' }).info('x');
    expect(JSON.parse(entries[0]!.formattedMessage)._requestId).toBe('r-1');
  });

  test('a lone error fills an empty message; text arguments win', () => {
    const { logger, entries } = capture({});
    logger.error(new Error('boom'));
    logger.error('failed', new Error('boom'));
    expect(entries[0]!.message).toBe('boom');
    expect(entries[1]!.message).toBe('failed');
  });
});
