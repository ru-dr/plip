import { describe, test, expect } from 'bun:test';
import { createPlip, createSSRLogger, type FormattedLogEntry, type PlipConfig } from '../src/index.js';
import { parsePath } from '../src/core/fields.js';

/** Collects entries; `json` and `text` are the lines the console would get. */
function capture<C extends Partial<PlipConfig>>(config: C) {
  const entries: FormattedLogEntry[] = [];
  const logger = createPlip({ enableColors: false, ...config });
  logger.clearTransports().addTransport({ name: 'memory', log: (entry) => { entries.push(entry); } });
  return { logger, entries, last: () => entries[entries.length - 1]!, lines: () => entries.map((e) => e.formattedMessage) };
}
const json = (config: Partial<PlipConfig>) => capture({ enableStructuredOutput: true, ...config });
const SECRET = 'hunter2';

describe('redact', () => {
  test.each([
    ['a top-level field', ['password'], { password: SECRET, user: 1 }, { password: '[REDACTED]', user: 1 }],
    ['a nested field', ['user.token'], { user: { token: SECRET, id: 1 } }, { user: { token: '[REDACTED]', id: 1 } }],
    ['every array item', ['items[*].card'], { items: [{ card: SECRET }, { card: SECRET, n: 2 }] }, { items: [{ card: '[REDACTED]' }, { card: '[REDACTED]', n: 2 }] }],
    ['one array item', ['items[1]'], { items: ['a', SECRET] }, { items: ['a', '[REDACTED]'] }],
    ['a wildcard key', ['*.secret'], { a: { secret: SECRET }, b: { secret: SECRET, c: 1 } }, { a: { secret: '[REDACTED]' }, b: { secret: '[REDACTED]', c: 1 } }],
    ['a quoted key', ['headers["x-api-key"]'], { headers: { 'x-api-key': SECRET } }, { headers: { 'x-api-key': '[REDACTED]' } }],
    ['a whole object', ['user'], { user: { token: SECRET } }, { user: '[REDACTED]' }],
    ['the output of toJSON', ['user.token'], { user: { toJSON: () => ({ token: SECRET }) } }, { user: { token: '[REDACTED]' } }],
  ])('hides %s', (_, redact, fields, expected) => {
    const { logger, lines } = json({ redact });
    logger.info('x', fields);
    expect(JSON.parse(lines()[0]!)).toEqual({ level: 'info', message: 'x', ...expected });
  });

  test('covers text output, entry.args and context as well', () => {
    for (const enableStructuredOutput of [true, false]) {
      const { logger, last } = capture({ enableStructuredOutput, redact: ['password', 'user.token', '[*].password'] });
      const child = logger.withContext({ password: SECRET });
      child.info('context only');
      expect(JSON.stringify(last())).not.toContain(SECRET);
      child.child({ user: { token: SECRET } }).info('merged', { password: SECRET, ok: 'kept' });
      expect(JSON.stringify(last())).not.toContain(SECRET);
      expect(last().formattedMessage).toContain('kept');
      logger.info('array', [{ password: SECRET }]);
      expect(JSON.stringify(last())).not.toContain(SECRET);
      class User { password = SECRET; id = 7; }
      logger.info('instance', new User());
      expect(JSON.stringify(last())).not.toContain(SECRET);
      expect(last().message).toContain('"id":7');
    }
  });

  test('never changes the caller\'s objects', () => {
    const fields = { user: { token: SECRET }, other: { a: 1 } };
    json({ redact: ['user.token'] }).logger.info('x', fields);
    expect(fields).toEqual({ user: { token: SECRET }, other: { a: 1 } });
  });

  test('covers errors, including the stack in text output', () => {
    for (const enableStructuredOutput of [true, false]) {
      const error = Object.assign(new Error(`bad ${SECRET}`), { config: { auth: SECRET }, code: 'E1' });
      const { logger, last } = capture({ enableStructuredOutput, redact: ['err.message', 'err.config.auth'] });
      logger.error('failed', error);
      expect(last().formattedMessage).not.toContain(SECRET);
      expect(last().err).toMatchObject({ name: 'Error', message: '[REDACTED]', code: 'E1', config: { auth: '[REDACTED]' } });
      expect((last().err as { stack: string }).stack).toContain('fields-and-levels');
      expect(error.message).toContain(SECRET);

      const whole = capture({ enableStructuredOutput, redact: ['err'] });
      whole.logger.error(error);
      expect(JSON.stringify(whole.last())).not.toContain(SECRET);
      expect(whole.last().formattedMessage).not.toContain(SECRET);
    }
  });

  test('a cycle does not bring the original value back', () => {
    const user: Record<string, unknown> = { password: SECRET };
    user['self'] = user;
    const { logger, lines } = json({ redact: ['user.password'] });
    logger.info('x', { user });
    expect(lines()[0]).toBe('{"level":"info","message":"x","user":{"password":"[REDACTED]","self":"[Circular]"}}');
  });

  test('custom censor, censor function and remove', () => {
    const run = (redact: PlipConfig['redact']) => {
      const { logger, lines } = json({ redact });
      logger.info('x', { card: '4242424242424242', n: 1 });
      return JSON.parse(lines()[0]!);
    };
    expect(run({ paths: ['card'], censor: '***' }).card).toBe('***');
    expect(run({ paths: ['card'], censor: (v, path) => `${path.join('.')}:${String(v).slice(-4)}` }).card).toBe('card:4242');
    expect(run({ paths: ['card'], remove: true })).toEqual({ level: 'info', message: 'x', n: 1 });
  });

  test('a throwing censor or getter hides the value and does not throw', () => {
    const { logger, lines } = json({ redact: { paths: ['a', 'b.c'], censor: () => { throw new Error('boom'); } } });
    logger.info('x', { a: SECRET, c: 1 });
    expect(JSON.parse(lines()[0]!)).toMatchObject({ a: '[Unserializable: boom]', c: 1 });
    logger.info('x', { a: SECRET, get b() { throw new Error('getter'); } });
    expect(lines()[1]).toBe('{"level":"info","message":"x","_fields":"[Unserializable: getter]"}');
  });

  test('a redacted requestId is not promoted', () => {
    const { logger, lines } = json({ redact: ['requestId'], includeRequestId: true });
    logger.withContext({ requestId: SECRET }).info('x');
    expect(lines()[0]).not.toContain(SECRET);
  });

  test('leaves dates and missing keys alone', () => {
    const at = new Date(0);
    const plain = json({});
    const redacting = json({ redact: ['password', 'a.b.c'] });
    for (const { logger } of [plain, redacting]) {
      logger.info('x', { at, a: null, z: undefined }, at);
      logger.info('x', { a: { b: 'text' } });
    }
    expect(redacting.lines()).toEqual(plain.lines());
  });

  test('parses paths and rejects malformed ones', () => {
    expect(parsePath(`a.b[0].*[*]["x.y"]['z']`)).toEqual(['a', 'b', '0', '*', '*', 'x.y', 'z']);
    for (const bad of ['', 'a.', '.', 'a..b', 'a[', 'a[b]', 'a]', 'a["b"]c']) expect(() => createPlip({ redact: [bad] })).toThrow('invalid redact path');
  });
});

describe('serializers', () => {
  test('convert fields by name, in arguments and context, before redact', () => {
    const { logger, lines } = json({
      serializers: { req: (r: { method: string; auth: string }) => ({ method: r.method, auth: r.auth }), n: (n: number) => n * 2 },
      redact: ['req.auth'],
    });
    logger.withContext({ n: 2 }).info('x', { req: { method: 'GET', auth: SECRET, socket: {} } });
    expect(JSON.parse(lines()[0]!)).toEqual({ level: 'info', message: 'x', n: 4, req: { method: 'GET', auth: '[REDACTED]' } });
  });

  test('a throwing serializer does not throw from the log call', () => {
    const { logger, lines } = json({ serializers: { a: () => { throw new Error('boom'); } } });
    logger.info('x', { a: 1, b: 2 });
    expect(JSON.parse(lines()[0]!)).toMatchObject({ a: '[Unserializable: boom]', b: 2 });
  });
});

describe('customLevels', () => {
  const levels = { fatal: 70, notice: 45 };

  test('add typed methods that children keep', () => {
    const logger = createPlip({ enableColors: false, customLevels: levels });
    const seen: FormattedLogEntry[] = [];
    logger.clearTransports().addTransport({ name: 'memory', log: (entry) => { seen.push(entry); } });
    logger.fatal('a');
    logger.child({ id: 1 }).notice('b');
    logger.withColors(false).fatal('c');
    expect(seen.map((e) => [String(e.level), e.severity])).toEqual([['fatal', 70], ['notice', 45], ['fatal', 70]]);
    expect(seen[0]!.formattedMessage).toBe('[FATAL] a');
    // @ts-expect-error not a declared level
    expect(logger.missing).toBeUndefined();
  });

  test('take part in minLevel and enabledLevels', () => {
    const logger = createPlip({ enableColors: false, customLevels: levels, minLevel: 'notice' });
    const seen: string[] = [];
    logger.clearTransports().addTransport({ name: 'memory', log: (entry) => { seen.push(entry.level); } });
    logger.info('no');
    logger.notice('yes');
    logger.levels('fatal').notice('no');
    logger.minLevel('fatal').error('no');
    logger.minLevel('fatal').fatal('yes');
    expect(seen).toEqual(['notice', 'fatal']);
  });

  test('work in presets and configure()', () => {
    const ssr = createSSRLogger({ customLevels: levels, enableColors: false }) as unknown as Record<string, unknown>;
    expect(typeof ssr['fatal']).toBe('function');
    const { logger, entries } = capture({});
    (logger.configure({ customLevels: levels }) as unknown as { fatal(m: string): void }).fatal('x');
    expect(entries).toHaveLength(1);
  });

  test('go to stderr from warn severity up', async () => {
    const script = `import { createPlip } from ${JSON.stringify(new URL('../src/index.ts', import.meta.url).pathname)};
      const l = createPlip({ enableColors: false, customLevels: { fatal: 70, notice: 45 } }); l.fatal('f'); l.notice('n');`;
    const proc = Bun.spawn(['bun', '-e', script], { stdout: 'pipe', stderr: 'pipe' });
    expect(await new Response(proc.stdout).text()).toBe('[NOTICE] n\n');
    expect(await new Response(proc.stderr).text()).toBe('[FATAL] f\n');
  });

  test('borrow the color of the nearest built-in level', () => {
    const { logger, last } = capture({ enableColors: true, customLevels: { fatal: 70 } });
    (logger as unknown as { fatal(m: string): void }).fatal('x');
    expect(last().formattedMessage).toContain('\x1b[31m[FATAL]');
  });

  test('reject names already in use and bad severities', () => {
    for (const name of ['info', 'child', 'toString', 'config']) expect(() => createPlip({ customLevels: { [name]: 10 } })).toThrow('already');
    expect(() => createPlip({ customLevels: { fatal: NaN } })).toThrow('numeric severity');
  });
});

describe('setMinLevel', () => {
  test('changes existing children and the parent, but not reconfigured loggers', () => {
    const { logger, lines } = capture({ minLevel: 'info' });
    const child = logger.child({});
    const separate = logger.minLevel('error');
    child.debug('1');
    logger.setMinLevel('debug');
    child.debug('2');
    separate.info('3');
    child.setMinLevel('error');
    logger.warn('4');
    logger.setMinLevel(undefined);
    logger.trace('5');
    expect(lines()).toEqual(['[DEBUG] 2', '[TRACE] 5']);
  });

  test('carries over to loggers derived later', () => {
    const { logger, lines } = capture({ minLevel: 'error' });
    logger.setMinLevel('info');
    logger.withColors(false).info('kept');
    expect(lines()).toEqual(['[INFO] kept']);
  });

  test('rejects an unknown level', () => {
    expect(() => capture({}).logger.setMinLevel('loud')).toThrow('unknown level "loud"');
  });
});
