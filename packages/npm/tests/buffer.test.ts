import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SRC = join(import.meta.dir, '..', 'src', 'index.ts');

const lines = (text: string) => text.split('\n').filter(Boolean).map((l) => JSON.parse(l));

async function runFile(runtime: string, file: string) {
  const proc = Bun.spawn([runtime, file], { stdout: 'pipe', stderr: 'pipe', env: { ...process.env, NO_COLOR: '1' } });
  const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  await proc.exited;
  return { stdout, stderr, code: proc.exitCode, signal: proc.signalCode };
}

/** A script that starts with a JSON logger named `log`. */
const script = (entry: string, body: string, bufferOutput: boolean | number = true) => `
  import { createPlip } from ${JSON.stringify(entry)};
  const log = createPlip({ enableStructuredOutput: true, enableColors: false, bufferOutput: ${bufferOutput} });
  ${body}
`;

let dir: string;
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'plip-buffer-')); });
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function runScript(runtime: string, source: string) {
  const file = join(dir, `case-${crypto.randomUUID()}.mjs`);
  await Bun.write(file, source);
  return runFile(runtime, file);
}

describe('bufferOutput', () => {
  const run = (body: string, bufferOutput?: boolean | number) => runScript('bun', script(SRC, body, bufferOutput));

  test('writes every line, in order', async () => {
    const { stdout } = await run(`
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
      log.info('before exit');
      process.exit(0);
    `);
    expect(lines(stdout).map((l) => l.message)).toEqual(['before exit']);
  });

  test('flushes pending lines when an uncaught exception ends the process', async () => {
    const { stdout, stderr, code } = await run(`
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
      log.info('flushed');
      await log.flush();
      process.stdout.write('marker\\n');
    `);
    expect(stdout.indexOf('flushed')).toBeLessThan(stdout.indexOf('marker'));
  });

  test('a small size limit writes as soon as it fills', async () => {
    const { stdout } = await run(`
      log.info('a line long enough to pass sixty-four characters on its own');
      process.stdout.write('marker\\n');
    `, 64);
    expect(stdout).toContain('sixty-four');
    expect(stdout.indexOf('sixty-four')).toBeLessThan(stdout.indexOf('marker'));
  });

  test('is off by default: each line is written at once', async () => {
    const { stdout } = await runScript('bun', `
      import { createPlip } from ${JSON.stringify(SRC)};
      createPlip({ enableStructuredOutput: true, enableColors: false }).info('direct');
      process.stdout.write('marker\\n');
    `);
    expect(stdout).toContain('direct');
    expect(stdout.indexOf('direct')).toBeLessThan(stdout.indexOf('marker'));
  });
});

// Signal handling differs between runtimes, so these run on Node as well as Bun.
describe.each(Bun.which('node') ? ['node', 'bun'] : ['bun'])('bufferOutput and signals on %s', (runtime) => {
  let entry: string;

  beforeAll(async () => {
    const out = join(dir, `build-${runtime}`);
    const tsc = Bun.spawnSync(['bun', 'x', 'tsc', '-p', 'tsconfig.json', '--outDir', out, '--declaration', 'false', '--declarationMap', 'false'], { cwd: join(import.meta.dir, '..') });
    if (tsc.exitCode !== 0) throw new Error(tsc.stdout.toString() + tsc.stderr.toString());
    await Bun.write(join(out, 'package.json'), '{"type":"module"}');
    entry = join(out, 'index.js');
  }, 30_000);

  async function runSignal(body: string) {
    const { stdout, ...rest } = await runScript(runtime, script(entry, `
      setTimeout(() => process.exit(99), 2000); // still alive: the signal was swallowed
      ${body}
    `));
    return { messages: lines(stdout).map((l) => l.message), ...rest };
  }

  test.each(['SIGTERM', 'SIGINT'])('%s writes pending lines and still ends the process', async (signal) => {
    const res = await runSignal(`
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
      log.info('pending');
      process.kill(process.pid, 'SIGTERM');
    `);
    expect(res.messages).toEqual(['pending', 'closing', 'closed']);
    expect(res.code).toBe(7);
  });

  test('keeps working when the app survives the first signal', async () => {
    const res = await runSignal(`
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
    const { code } = await runScript(runtime, script(entry, `log.info('done');`));
    expect(code).toBe(0);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
