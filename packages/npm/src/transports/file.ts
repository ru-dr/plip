import type { FileTransportConfig } from '../types/transport.js';
import type { FormattedLogEntry } from '../types/config.js';
import { BaseTransport } from '../core/transport.js';
import { JsonFormatter } from '../formatters/json.js';
import { TextFormatter } from '../formatters/text.js';

type FsModule = typeof import('fs');
type PathModule = typeof import('path');

const DEFAULT_MAX_FILES = 5;

/** Appends entries to a file as JSON or plain text, with optional size-based rotation. Node and Bun only. */
export class FileTransport extends BaseTransport {
  private readonly formatter: JsonFormatter | TextFormatter;
  private queue: string[] = [];
  private pending: Promise<void> = Promise.resolve();
  /** Drain shared by every entry queued since the last one started. */
  private scheduled: Promise<void> | null = null;
  private fs: FsModule | null = null;
  private path: PathModule | null = null;
  private dirReady = false;
  /** Bytes in the current file, tracked locally to avoid a stat per write; -1 until known. */
  private size = -1;

  constructor(config: FileTransportConfig) {
    super(config);
    this.formatter = config.format === 'json' ? new JsonFormatter() : new TextFormatter();
  }

  private get options(): FileTransportConfig {
    return this.config as FileTransportConfig;
  }

  /**
   * Entries logged in the same tick share one write and one promise. The
   * returned promise resolves once the entry is in the file.
   */
  log(entry: FormattedLogEntry): Promise<void> {
    this.queue.push(this.formatter.format(entry) + '\n');
    return this.scheduled ??= this.scheduleDrain();
  }

  /** Drains until empty: entries can arrive while an earlier write awaits. */
  async flush(): Promise<void> {
    while (this.queue.length > 0) {
      await this.scheduleDrain();
    }
    await this.pending;
  }

  close(): Promise<void> {
    return this.flush();
  }

  private scheduleDrain(): Promise<void> {
    this.pending = this.pending.then(() => {
      this.scheduled = null;
      return this.drain();
    });
    return this.pending;
  }

  private async drain(): Promise<void> {
    if (this.queue.length === 0) return;
    const data = this.queue.join('');
    this.queue = [];

    try {
      if (!(await this.loadModules())) {
        console.warn('FileTransport: File writing not supported in this environment');
        return;
      }
      await this.append(data);
      this.rotateIfNeeded(data);
    } catch (error) {
      this.reportError(error);
    }
  }

  private async loadModules(): Promise<boolean> {
    if (this.fs) return true;
    if (typeof process === 'undefined' || !process.versions?.node) return false;
    this.fs = await import('fs');
    this.path = await import('path');
    return true;
  }

  private async append(data: string): Promise<void> {
    const { filename } = this.options;
    if (!this.dirReady) {
      this.ensureDir(filename);
      this.dirReady = true;
    }
    try {
      await this.fs!.promises.appendFile(filename, data, 'utf8');
    } catch (error) {
      // The directory may have been removed since the first write.
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error;
      this.ensureDir(filename);
      await this.fs!.promises.appendFile(filename, data, 'utf8');
    }
  }

  private ensureDir(filename: string): void {
    const dir = this.path!.dirname(filename);
    if (!this.fs!.existsSync(dir)) this.fs!.mkdirSync(dir, { recursive: true });
  }

  private rotateIfNeeded(written: string): void {
    const { filename, maxSize } = this.options;
    if (!maxSize) return;
    const fs = this.fs!;

    if (this.size < 0) {
      this.size = fs.existsSync(filename) ? fs.statSync(filename).size : 0;
    } else {
      this.size += Buffer.byteLength(written, 'utf8');
    }
    if (this.size > maxSize) {
      this.rotate();
      this.size = 0;
    }
  }

  /** Shifts `name.N.ext` up by one, dropping the oldest, then moves the live file to `name.1.ext`. */
  private rotate(): void {
    const fs = this.fs!;
    const path = this.path!;
    const { filename, maxFiles } = this.options;
    const { dir, name, ext } = path.parse(filename);
    const backup = (n: number): string => path.join(dir, `${name}.${n}${ext}`);
    const last = (maxFiles || DEFAULT_MAX_FILES) - 1;

    for (let i = last; i > 0; i--) {
      const file = backup(i);
      if (!fs.existsSync(file)) continue;
      if (i === last) fs.unlinkSync(file);
      else fs.renameSync(file, backup(i + 1));
    }

    if (fs.existsSync(filename)) {
      fs.renameSync(filename, backup(1));
    }
  }
}
