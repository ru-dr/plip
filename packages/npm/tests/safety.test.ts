import { describe, test, expect } from 'bun:test';
import { createPlip, JsonFormatter, formatObject } from '../src/index.js';
import { safeStringify } from '../src/utils/safe-json.js';
import type { FormattedLogEntry, PlipConfig } from '../src/types/config.js';
import type { Logger } from '../src/types/logger.js';

function capture(config: Partial<PlipConfig> = {}): { logger: Logger; entries: FormattedLogEntry[] } {
  const entries: FormattedLogEntry[] = [];
  const logger = createPlip({ devOnly: false, enableColors: false, ...config });
  logger.clearTransports();
  logger.addTransport({ name: 'capture', log: (e) => { entries.push(e); } });
  return { logger, entries };
}

const line = (entries: FormattedLogEntry[], i = 0) => JSON.parse(entries[i]!.formattedMessage);

describe('safeStringify', () => {
  test('matches JSON.stringify for values it can encode', () => {
    const value = { a: 1, b: [1, 'x', null], c: { d: true }, e: undefined, date: new Date(0) };
    expect(safeStringify(value)).toBe(JSON.stringify(value));
    expect(safeStringify(value, 2)).toBe(JSON.stringify(value, null, 2));
    expect(safeStringify(undefined)).toBeUndefined();
  });

  test('writes a cycle as [Circular]', () => {
    const a: Record<string, unknown> = { name: 'a' };
    a['self'] = a;
    expect(JSON.parse(safeStringify(a)!)).toEqual({ name: 'a', self: '[Circular]' });
  });

  test('keeps an object referenced twice from different branches', () => {
    const shared = { id: 1 };
    expect(JSON.parse(safeStringify({ x: shared, y: shared })!)).toEqual({ x: { id: 1 }, y: { id: 1 } });
  });

  test('detects a cycle through an array', () => {
    const list: unknown[] = [1];
    list.push(list);
    expect(JSON.parse(safeStringify({ list })!)).toEqual({ list: [1, '[Circular]'] });
  });

  test('writes a BigInt as its decimal string, exactly', () => {
    expect(JSON.parse(safeStringify({ n: 2n ** 70n })!)).toEqual({ n: '1180591620717411303424' });
  });

  test('never throws, even for a throwing toJSON', () => {
    const bad = { toJSON() { throw new Error('nope'); } };
    expect(safeStringify(bad)).toBe('"[Unserializable: nope]"');
  });
});

describe('log calls that used to throw', () => {
  test('a circular field writes a line instead of rejecting', async () => {
    const { logger, entries } = capture({ enableStructuredOutput: true });
    const req: Record<string, unknown> = { url: '/x' };
    req['self'] = req;

    await expect(logger.info('request', { req })).resolves.toBeUndefined();
    expect(line(entries)).toMatchObject({ level: 'info', message: 'request', req: { url: '/x', self: '[Circular]' } });
  });

  test('a BigInt field writes a line instead of rejecting', async () => {
    const { logger, entries } = capture({ enableStructuredOutput: true });
    await expect(logger.info('big', { n: 10n })).resolves.toBeUndefined();
    expect(line(entries)).toMatchObject({ message: 'big', n: '10' });
  });

  test('a circular context on a child logger writes a line', () => {
    const { logger, entries } = capture({ enableStructuredOutput: true });
    const ctx: Record<string, unknown> = { svc: 'api' };
    ctx['self'] = ctx;
    logger.child({ ctx }).info('hello');
    expect(line(entries)).toMatchObject({ ctx: { svc: 'api', self: '[Circular]' } });
  });

  test('a circular object in the message text is serialized safely', () => {
    class Node { next: Node | null = null; }
    const n = new Node();
    n.next = n;
    const { logger, entries } = capture({ enableStructuredOutput: true });
    logger.info('node', n);
    expect(entries[0]!.message).toBe('node {"next":"[Circular]"}');
  });

  test('text output renders BigInt and cycles too', () => {
    const { logger, entries } = capture();
    const o: Record<string, unknown> = { n: 5n };
    o['self'] = o;
    logger.info('text', o);
    expect(entries[0]!.formattedMessage).toContain('"self": "[Circular]"');
    expect(entries[0]!.formattedMessage).toContain('"n": "5"');
  });

  test('pretty JsonFormatter and formatObject survive cycles', () => {
    const o: Record<string, unknown> = {};
    o['self'] = o;
    const { logger, entries } = capture({ enableStructuredOutput: true });
    logger.info('x', { o });
    expect(new JsonFormatter({ pretty: true }).format(entries[0]!)).toContain('[Circular]');
    expect(formatObject(o, false)).toContain('[Circular]');
  });
});

describe('error serialization', () => {
  test('keeps own enumerable properties like code and statusCode', () => {
    const { logger, entries } = capture({ enableStructuredOutput: true });
    const err = Object.assign(new Error('declined'), { code: 'E_CARD', statusCode: 402 });
    logger.error('payment failed', err);
    expect(line(entries).err).toMatchObject({ name: 'Error', message: 'declined', code: 'E_CARD', statusCode: 402 });
  });

  test('serializes the cause chain', () => {
    const { logger, entries } = capture({ enableStructuredOutput: true });
    const root = Object.assign(new Error('connection reset'), { code: 'ECONNRESET' });
    const err = new Error('payment failed', { cause: new Error('gateway timeout', { cause: root }) });
    logger.error(err);
    const out = line(entries).err;
    expect(out.message).toBe('payment failed');
    expect(out.cause).toMatchObject({ name: 'Error', message: 'gateway timeout' });
    expect(out.cause.cause).toMatchObject({ message: 'connection reset', code: 'ECONNRESET' });
    expect(typeof out.cause.stack).toBe('string');
  });

  test('a non-Error cause is written as is', () => {
    const { logger, entries } = capture({ enableStructuredOutput: true });
    logger.error(new Error('failed', { cause: { retry: 3 } }));
    expect(line(entries).err.cause).toEqual({ retry: 3 });
  });

  test('a cyclic cause chain stops at the depth limit', () => {
    const { logger, entries } = capture({ enableStructuredOutput: true });
    const a = new Error('a');
    const b = new Error('b', { cause: a });
    (a as { cause?: unknown }).cause = b;
    logger.error(a);
    let depth = 0;
    let node = line(entries).err;
    while (node.cause) { node = node.cause; depth++; }
    expect(depth).toBe(9);
    expect(node.stack).toBeUndefined();
  });

  test('the custom name of an error subclass is kept, not duplicated', () => {
    class PaymentError extends Error {
      constructor(message: string) { super(message); this.name = 'PaymentError'; }
    }
    const { logger, entries } = capture({ enableStructuredOutput: true });
    logger.error(new PaymentError('declined'));
    const out = line(entries).err;
    expect(out.name).toBe('PaymentError');
    expect(Object.keys(out)).toEqual(['name', 'message', 'stack']);
  });

  test('an error property holding a cycle still writes the line', () => {
    const { logger, entries } = capture({ enableStructuredOutput: true });
    const request: Record<string, unknown> = { method: 'GET' };
    request['self'] = request;
    logger.error(Object.assign(new Error('boom'), { request }));
    expect(line(entries).err.request).toEqual({ method: 'GET', self: '[Circular]' });
  });
});

describe('child loggers', () => {
  test('share the parent level cache but not one from configure()', () => {
    const { logger, entries } = capture({ enableStructuredOutput: true, minLevel: 'info' });
    const child = logger.child({ a: 1 });
    child.debug('hidden');
    child.info('shown');
    logger.minLevel('debug').child({ b: 2 }).debug('now shown');
    expect(entries.map((e) => e.message)).toEqual(['shown', 'now shown']);
  });
});
