import type { RemoteTransportConfig } from '../types/transport.js';
import type { FormattedLogEntry } from '../types/config.js';
import { BaseTransport } from '../core/transport.js';
import { serializeEntry, type SerializedLogEntry } from './entry.js';

const DEFAULT_BATCH_SIZE = 10;
const DEFAULT_FLUSH_INTERVAL = 5000;
/** Cap on entries per request and on entries kept while the endpoint fails. */
const MAX_BUFFERED_LOGS = 1000;

/**
 * POSTs entries in batches as `{ logs, timestamp }`, when `batchSize` is reached
 * and every `flushInterval`. At most one request is in flight: entries logged
 * meanwhile go out together once it settles.
 */
export class RemoteTransport extends BaseTransport {
  private batch: SerializedLogEntry[] = [];
  private flushTimer: ReturnType<typeof setInterval> | null;
  private sending: Promise<void> | null = null;
  private failedLast = false;

  constructor(config: RemoteTransportConfig) {
    super(config);
    this.flushTimer = setInterval(() => { void this.send(); }, config.flushInterval || DEFAULT_FLUSH_INTERVAL);
    // Never keep a Node process alive just to flush logs.
    (this.flushTimer as { unref?: () => void }).unref?.();
  }

  private get options(): RemoteTransportConfig {
    return this.config as RemoteTransportConfig;
  }

  private get batchFull(): boolean {
    return this.batch.length >= (this.options.batchSize || DEFAULT_BATCH_SIZE);
  }

  log(entry: FormattedLogEntry): void {
    this.batch.push(serializeEntry(entry));
    if (!this.sending && this.batchFull) {
      void this.send();
    }
  }

  /** Sends until the buffer is empty. Stops early if the endpoint fails. */
  async flush(): Promise<void> {
    do {
      await this.send();
    } while (this.batch.length > 0 && !this.failedLast);
  }

  /** @deprecated Use `flush()`. */
  async forceFlush(): Promise<void> {
    await this.send();
  }

  async close(): Promise<void> {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    await this.flush();
  }

  getBatchSize(): number {
    return this.batch.length;
  }

  private send(): Promise<void> {
    if (this.sending) {
      return this.sending.then(() => this.send());
    }
    if (this.batch.length === 0) return Promise.resolve();

    const run = this.sendBatch().finally(() => {
      this.sending = null;
      if (this.flushTimer && this.batchFull && !this.failedLast) {
        void this.send();
      }
    });
    this.sending = run;
    return run;
  }

  private async sendBatch(): Promise<void> {
    this.failedLast = false;
    const logs = this.takeChunk();
    const { url, timeout } = this.options;
    const controller = timeout ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), timeout) : null;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify({ logs, timestamp: Date.now() }),
        signal: controller?.signal,
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
    } catch (error) {
      this.requeue(logs);
      this.failedLast = true;
      this.reportError(error);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  private takeChunk(): SerializedLogEntry[] {
    if (this.batch.length > MAX_BUFFERED_LOGS) {
      return this.batch.splice(0, MAX_BUFFERED_LOGS);
    }
    const logs = this.batch;
    this.batch = [];
    return logs;
  }

  /** Puts failed entries back ahead of newer ones, keeping only the newest MAX_BUFFERED_LOGS. */
  private requeue(logs: SerializedLogEntry[]): void {
    this.batch.unshift(...logs);
    if (this.batch.length > MAX_BUFFERED_LOGS) {
      this.batch = this.batch.slice(-MAX_BUFFERED_LOGS);
    }
  }

  private buildHeaders(): Record<string, string> {
    const { headers, apiKey } = this.options;
    const result: Record<string, string> = { 'Content-Type': 'application/json', ...headers };
    if (apiKey) result['Authorization'] = `Bearer ${apiKey}`;
    return result;
  }
}
