import type { FileTransportConfig } from '../types/transport.js';
import type { FormattedLogEntry } from '../types/config.js';
import { BaseTransport } from '../core/transport.js';
import { JsonFormatter } from '../formatters/json.js';
import { TextFormatter } from '../formatters/text.js';

type FsModule = typeof import('fs');
type PathModule = typeof import('path');

const DEFAULT_MAX_FILES = 5;

export class FileTransport extends BaseTransport {
  private formatter: JsonFormatter | TextFormatter;
  private writeQueue: string[] = [];
  private pending: Promise<void> = Promise.resolve();
  /** Shared by every entry queued before the next drain starts. */
  private scheduled: Promise<void> | null = null;
  private fs: FsModule | null = null;
  private path: PathModule | null = null;
  private dirReady = false;
  /** Bytes in the current file, tracked locally to avoid a stat per write. */
  private size = -1;

  constructor(config: FileTransportConfig) {
    super(config);

    if (config.format === 'json') {
      this.formatter = new JsonFormatter({
        includeTimestamp: true,
        includeLevel: true,
        includeMessage: true,
        includeContext: true,
        includeRequestId: true,
        pretty: false,
      });
    } else {
      this.formatter = new TextFormatter({
        includeTimestamp: true,
        includeLevel: true,
        includeRequestId: true,
        timestampFormat: 'iso',
      });
    }
  }

  /**
   * Entries logged in the same tick share one drain and one promise, so a
   * burst costs a single write rather than a promise chain link per entry.
   * Awaiting the returned promise still guarantees the entry reached the file.
   */
  log(entry: FormattedLogEntry): Promise<void> {
    this.writeQueue.push(this.formatter.format(entry) + '\n');
    return this.scheduled ??= this.flushQueue();
  }

  private flushQueue(): Promise<void> {
    this.pending = this.pending.then(() => {
      this.scheduled = null;
      return this.drain();
    });
    return this.pending;
  }

  private async loadModules(): Promise<boolean> {
    if (this.fs) return true;
    if (typeof process === 'undefined' || !process.versions?.node) return false;
    this.fs = await import('fs');
    this.path = await import('path');
    return true;
  }

  private async drain(): Promise<void> {
    if (this.writeQueue.length === 0) return;

    const config = this.config as FileTransportConfig;

    // Take only what we have now; entries appended while we await stay queued
    // for the next drain rather than being wiped.
    const batch = this.writeQueue.splice(0, this.writeQueue.length);

    try {
      if (!(await this.loadModules())) {
        console.warn('FileTransport: File writing not supported in this environment');
        return;
      }
      const fs = this.fs!;
      const path = this.path!;

      if (!this.dirReady) {
        const dir = path.dirname(config.filename);
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }
        this.dirReady = true;
      }

      const data = batch.join('');
      try {
        await fs.promises.appendFile(config.filename, data, 'utf8');
      } catch (error) {
        // The directory may have been removed since the first write.
        if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error;
        fs.mkdirSync(path.dirname(config.filename), { recursive: true });
        await fs.promises.appendFile(config.filename, data, 'utf8');
      }

      if (config.maxSize) {
        if (this.size < 0) {
          this.size = fs.existsSync(config.filename) ? fs.statSync(config.filename).size : 0;
        } else {
          this.size += Buffer.byteLength(data, 'utf8');
        }
        if (this.size > config.maxSize) {
          this.rotateFile(fs, path);
          this.size = 0;
        }
      }
    } catch (error) {
      this.reportError(error);
    }
  }

  private rotateFile(fs: FsModule, path: PathModule): void {
    const config = this.config as FileTransportConfig;
    const maxFiles = config.maxFiles || DEFAULT_MAX_FILES;
    const { dir, name, ext } = path.parse(config.filename);

    for (let i = maxFiles - 1; i > 0; i--) {
      const oldFile = path.join(dir, `${name}.${i}${ext}`);
      const newFile = path.join(dir, `${name}.${i + 1}${ext}`);

      if (fs.existsSync(oldFile)) {
        if (i === maxFiles - 1) {
          fs.unlinkSync(oldFile);
        } else {
          fs.renameSync(oldFile, newFile);
        }
      }
    }

    const rotatedFile = path.join(dir, `${name}.1${ext}`);
    if (fs.existsSync(config.filename)) {
      fs.renameSync(config.filename, rotatedFile);
    }
  }

  /**
   * Drains repeatedly: entries can be appended while an earlier write awaits.
   * Called by `Logger.flush()`.
   */
  async flush(): Promise<void> {
    while (this.writeQueue.length > 0) {
      await this.flushQueue();
    }
    await this.pending;
  }

  async close(): Promise<void> {
    await this.flush();
  }
}
