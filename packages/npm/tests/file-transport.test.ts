import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { FileTransport } from '../src/transports/file.js';
import type { FormattedLogEntry, LogLevel } from '../src/types/config.js';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

function entry(message: string, level: LogLevel = 'info'): FormattedLogEntry {
  return {
    level,
    message,
    formattedMessage: `[${level.toUpperCase()}] ${message}`,
    timestamp: new Date('2024-01-01T00:00:00.000Z'),
    fields: { service: 'api' },
    requestId: 'req-1',
    args: [message],
  };
}

describe('FileTransport', () => {
  let dir: string;
  let filename: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'plip-file-'));
    filename = join(dir, 'app.log');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test('creates missing directories', async () => {
    const nested = join(dir, 'a', 'b', 'app.log');
    const transport = new FileTransport({ name: 'file', filename: nested });

    await transport.log(entry('nested'));

    expect(existsSync(nested)).toBe(true);
  });

  test('writes text format with timestamp, padded level and request id', async () => {
    const transport = new FileTransport({ name: 'file', filename, format: 'text' });

    await transport.log(entry('text line'));

    const line = readFileSync(filename, 'utf8').trim();
    expect(line).toBe('2024-01-01T00:00:00.000Z [INFO   ] [req-1] text line {"service":"api"}');
  });

  test('writes one JSON object per line in json format', async () => {
    const transport = new FileTransport({ name: 'file', filename, format: 'json' });

    await transport.log(entry('first'));
    await transport.log(entry('second', 'error'));

    const lines = readFileSync(filename, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0]!)).toEqual({
      timestamp: '2024-01-01T00:00:00.000Z',
      level: 'info',
      message: 'first',
      requestId: 'req-1',
      service: 'api',
    });
    expect(JSON.parse(lines[1]!).level).toBe('error');
  });

  test('appends to an existing file rather than truncating it', async () => {
    writeFileSync(filename, 'pre-existing\n', 'utf8');
    const transport = new FileTransport({ name: 'file', filename, format: 'text' });

    await transport.log(entry('appended'));

    const contents = readFileSync(filename, 'utf8');
    expect(contents).toContain('pre-existing');
    expect(contents).toContain('appended');
  });

  test('rotates the file once maxSize is exceeded', async () => {
    const transport = new FileTransport({
      name: 'file',
      filename,
      format: 'text',
      maxSize: 200,
      maxFiles: 3,
    });

    for (let i = 0; i < 10; i++) {
      await transport.log(entry(`entry-${i}`));
    }

    expect(existsSync(join(dir, 'app.1.log'))).toBe(true);
    expect(readFileSync(join(dir, 'app.1.log'), 'utf8')).toContain('entry-');
  });

  test('keeps at most maxFiles rotations and discards the oldest', async () => {
    const transport = new FileTransport({
      name: 'file',
      filename,
      format: 'text',
      maxSize: 100,
      maxFiles: 3,
    });

    for (let i = 0; i < 40; i++) {
      await transport.log(entry(`entry-${i}`));
    }

    expect(existsSync(join(dir, 'app.1.log'))).toBe(true);
    expect(existsSync(join(dir, 'app.2.log'))).toBe(true);
    // maxFiles: 3 means the current file plus rotations 1 and 2.
    expect(existsSync(join(dir, 'app.3.log'))).toBe(false);
  });

  test('does not rotate when maxSize is unset', async () => {
    const transport = new FileTransport({ name: 'file', filename, format: 'text' });

    for (let i = 0; i < 200; i++) {
      await transport.log(entry(`entry-${i}`));
    }

    expect(existsSync(join(dir, 'app.1.log'))).toBe(false);
    expect(readFileSync(filename, 'utf8').trim().split('\n')).toHaveLength(200);
  });

  test('flush drains entries queued during an in-flight write', async () => {
    const transport = new FileTransport({ name: 'file', filename, format: 'text' });

    for (let i = 0; i < 30; i++) {
      void transport.log(entry(`queued-${i}`));
    }
    await transport.flush();

    expect(readFileSync(filename, 'utf8').trim().split('\n')).toHaveLength(30);
  });

  test('reports write failures through onError', async () => {
    const errors: unknown[] = [];
    // A directory cannot be appended to, so the write fails.
    const transport = new FileTransport({
      name: 'file',
      filename: dir,
      format: 'text',
      onError: error => errors.push(error),
    });

    await transport.log(entry('doomed'));

    expect(errors).toHaveLength(1);
  });

  test('drops entries past maxQueueSize and reports each burst once after the next write', async () => {
    const errors: unknown[] = [];
    const transport = new FileTransport({
      name: 'file',
      filename,
      format: 'text',
      maxQueueSize: 3,
      onError: (error, name) => errors.push([name, (error as Error).message]),
    });
    const lines = (): string[] => readFileSync(filename, 'utf8').trim().split('\n');
    const burst = (prefix: string): void => {
      for (let i = 0; i < 5; i++) void transport.log(entry(`${prefix}-${i}`));
    };

    burst('a');
    await transport.flush();
    expect(lines().map(line => line.match(/\b[ab]-\d\b/)?.[0])).toEqual(['a-0', 'a-1', 'a-2']);
    expect(errors).toEqual([['file', 'FileTransport dropped 2 entries: write queue full']]);

    await transport.log(entry('recovered'));
    expect(lines()).toHaveLength(4);
    expect(errors).toHaveLength(1);

    burst('b');
    await transport.flush();
    expect(lines()).toHaveLength(7);
    expect(errors).toEqual([
      ['file', 'FileTransport dropped 2 entries: write queue full'],
      ['file', 'FileTransport dropped 2 entries: write queue full'],
    ]);
  });

  test('keeps the drop count until a write succeeds', async () => {
    const errors: string[] = [];
    const transport = new FileTransport({
      name: 'file',
      filename: dir,
      format: 'text',
      maxQueueSize: 1,
      onError: error => errors.push((error as Error).message),
    });

    void transport.log(entry('doomed'));
    await transport.log(entry('dropped'));
    expect(errors).toHaveLength(1);
    expect(errors[0]).not.toContain('dropped 1');

    transport.configure({ filename });
    await transport.log(entry('written'));
    expect(errors[1]).toBe('FileTransport dropped 1 entries: write queue full');
  });

  test('defaults maxQueueSize to 10000', async () => {
    const errors: string[] = [];
    const transport = new FileTransport({
      name: 'file',
      filename,
      format: 'text',
      onError: error => errors.push((error as Error).message),
    });

    for (let i = 0; i < 10_001; i++) void transport.log(entry(`e${i}`));
    await transport.flush();

    expect(readFileSync(filename, 'utf8').trim().split('\n')).toHaveLength(10_000);
    expect(errors).toEqual(['FileTransport dropped 1 entries: write queue full']);
  });

  test('datePattern is no longer part of the config type', () => {
    // @ts-expect-error removed in 3.0.0; it was never used.
    const transport = new FileTransport({ name: 'file', filename, datePattern: 'YYYY-MM-DD' });
    expect(transport.name).toBe('file');
  });

  test('maxQueueSize below 1 is treated as 1, so drops are still reported', async () => {
    const errors: unknown[] = [];
    const transport = new FileTransport({
      name: 'file', filename, format: 'text', maxQueueSize: 0,
      onError: error => errors.push((error as Error).message),
    });
    void transport.log(entry('kept'));
    void transport.log(entry('dropped'));
    await transport.flush();
    expect(readFileSync(filename, 'utf8')).toContain('kept');
    expect(errors).toEqual(['FileTransport dropped 1 entries: write queue full']);
  });
});
