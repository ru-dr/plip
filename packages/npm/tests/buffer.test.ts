import { describe, test, expect } from 'bun:test';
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
