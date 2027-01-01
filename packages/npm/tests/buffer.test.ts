import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SRC = join(import.meta.dir, '..', 'src', 'index.ts');

/** Runs a script in a fresh process with stdout and stderr captured as files would be. */
async function run(body: string): Promise<{ stdout: string; stderr: string; code: number }> {
  const script = `import { createPlip } from ${JSON.stringify(SRC)};\n${body}`;
  const proc = Bun.spawn(['bun', '-e', script], { stdout: 'pipe', stderr: 'pipe', env: { ...process.env, NO_COLOR: '1' } });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, code };
}

const lines = (text: string) => text.split('\n').filter(Boolean).map((l) => JSON.parse(l));

describe('bufferOutput', () => {
  test('writes every line, in order', async () => {
    const { stdout } = await run(`
      const log = createPlip({ enableStructuredOutput: true, enableColors: false, bufferOutput: true });
      for (let i = 0; i < 5000; i++) log.info('line', { i });
      await new Promise((r) => setTimeout(r, 20));
      for (let i = 5000; i < 6000; i++) log.info('line', { i });
    `);
    const out = lines(stdout);
    expect(out).toHaveLength(6000);
    expect(out.every((l, i) => l.i === i)).toBe(true);
  });

  test('flushes pending lines on process.exit()', async () => {
    const { stdout } = await run(`
      const log = createPlip({ enableStructuredOutput: true, enableColors: false, bufferOutput: true });
      log.info('before exit');
      process.exit(0);
    `);
    expect(lines(stdout).map((l) => l.message)).toEqual(['before exit']);
  });

  test('flushes pending lines when an uncaught exception ends the process', async () => {
    const { stdout, stderr, code } = await run(`
      const log = createPlip({ enableStructuredOutput: true, enableColors: false, bufferOutput: true });
      log.info('last words');
      log.error('also on stderr');
      throw new Error('crash');
    `);
    expect(code).not.toBe(0);
    expect(lines(stdout).map((l) => l.message)).toEqual(['last words']);
    expect(stderr).toContain('"message":"also on stderr"');
  });

  test('logger.flush() writes buffered lines immediately', async () => {
    const { stdout } = await run(`
      const log = createPlip({ enableStructuredOutput: true, enableColors: false, bufferOutput: true });
      log.info('flushed');
      await log.flush();
      process.stdout.write('marker\\n');
    `);
    expect(stdout.indexOf('flushed')).toBeLessThan(stdout.indexOf('marker'));
  });

  test('a small size limit writes as soon as it fills', async () => {
    const { stdout } = await run(`
      const log = createPlip({ enableStructuredOutput: true, enableColors: false, bufferOutput: 64 });
      log.info('a line long enough to pass sixty-four characters on its own');
      process.stdout.write('marker\\n');
    `);
    expect(stdout.indexOf('sixty-four')).toBeLessThan(stdout.indexOf('marker'));
  });

  test('is off by default: each line is written at once', async () => {
    const { stdout } = await run(`
      const log = createPlip({ enableStructuredOutput: true, enableColors: false });
      log.info('direct');
      process.stdout.write('marker\\n');
    `);
    expect(stdout.indexOf('direct')).toBeLessThan(stdout.indexOf('marker'));
  });
});

// Signal handling differs between runtimes, so these run on Node as well as Bun.
describe.each(Bun.which('node') ? ['node', 'bun'] : ['bun'])('bufferOutput and signals on %s', (runtime) => {
  let dir: string;
  let entry: string;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'plip-signal-'));
    const pkg = join(import.meta.dir, '..');
    const tsc = Bun.spawnSync(['bun', 'x', 'tsc', '-p', 'tsconfig.json', '--outDir', dir, '--declaration', 'false', '--declarationMap', 'false'], { cwd: pkg });
    if (tsc.exitCode !== 0) throw new Error(tsc.stdout.toString() + tsc.stderr.toString());
    await Bun.write(join(dir, 'package.json'), '{"type":"module"}');
    entry = join(dir, 'index.js');
  }, 30_000);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  async function runSignal(body: string) {
    const file = join(dir, `case-${crypto.randomUUID()}.mjs`);
    await Bun.write(file, `
      import { createPlip } from ${JSON.stringify(entry)};
      const create = () => createPlip({ enableStructuredOutput: true, enableColors: false, bufferOutput: true });
      setTimeout(() => process.exit(99), 2000); // still alive: the signal was swallowed
      ${body}
    `);
    const proc = Bun.spawn([runtime, file], { stdout: 'pipe', stderr: 'pipe' });
    const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
    await proc.exited;
    return { messages: lines(stdout).map((l) => l.message), stderr, code: proc.exitCode, signal: proc.signalCode };
  }

  test.each(['SIGTERM', 'SIGINT'])('%s writes pending lines and still ends the process', async (signal) => {
    const res = await runSignal(`
      const log = create();
      log.info('pending');
      log.error('pending error');
      process.kill(process.pid, '${signal}');
    `);
    expect(res.messages).toEqual(['pending']);
    expect(res.stderr).toContain('pending error');
    expect(res.signal).toBe(signal as NodeJS.Signals);
  });

  test.each(['on', 'once'])("leaves shutdown to the app's own process.%s handler", async (method) => {
    const res = await runSignal(`
      process.${method}('SIGTERM', () => {
        log.info('closing');
        setTimeout(() => { log.info('closed'); process.exit(7); }, 50);
      });
      const log = create();
      log.info('pending');
      process.kill(process.pid, 'SIGTERM');
    `);
    expect(res.messages).toEqual(['pending', 'closing', 'closed']);
    expect(res.code).toBe(7);
  });

  test('keeps working when the app survives the first signal', async () => {
    const res = await runSignal(`
      const log = create();
      log.info('first');
      process.once('SIGTERM', () => setTimeout(() => {
        log.info('second');
        process.kill(process.pid, 'SIGTERM');
      }, 50));
      process.kill(process.pid, 'SIGTERM');
    `);
    expect(res.messages).toEqual(['first', 'second']);
    expect(res.signal).toBe('SIGTERM');
  });

  test('does not block a handler that exits only when it is the last listener', async () => {
    const res = await runSignal(`
      const log = create();
      const last = () => {
        if (process.listenerCount('SIGTERM') !== 1) return;
        process.removeListener('SIGTERM', last);
        process.kill(process.pid, 'SIGTERM');
      };
      process.on('SIGTERM', last);
      log.info('pending');
      process.kill(process.pid, 'SIGTERM');
    `);
    expect(res.messages).toEqual(['pending']);
    expect(res.signal).toBe('SIGTERM');
  });

  test('the signal listeners do not keep the process alive', async () => {
    const started = Date.now();
    const file = join(dir, 'idle.mjs');
    await Bun.write(file, `import { createPlip } from ${JSON.stringify(entry)};
      createPlip({ enableStructuredOutput: true, bufferOutput: true }).info('done');`);
    const proc = Bun.spawn([runtime, file], { stdout: 'ignore', stderr: 'ignore' });
    expect(await proc.exited).toBe(0);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
