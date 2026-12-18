import type { RemoteTransportConfig } from '../types/transport.js';
import type { FormattedLogEntry } from '../types/config.js';
import { BaseTransport } from '../core/transport.js';
import { toIsoString } from '../utils/time.js';

const DEFAULT_BATCH_SIZE = 10;
const DEFAULT_FLUSH_INTERVAL = 5000;
const MAX_BUFFERED_LOGS = 1000;

interface RemoteLogEntry {
  timestamp: string;
  level: string;
  message: string;
  context?: Record<string, any>;
  requestId?: string;
}

interface LogBatch {
  logs: RemoteLogEntry[];
  timestamp: number;
}

export class RemoteTransport extends BaseTransport {
  private batch: RemoteLogEntry[] = [];
  private flushTimer: ReturnType<typeof setInterval> | null = null;

  constructor(config: RemoteTransportConfig) {
    super(config);
    this.startFlushTimer();
  }

  log(entry: FormattedLogEntry): void {
    const config = this.config as RemoteTransportConfig;

    this.batch.push({
      timestamp: toIsoString(entry.timestamp),
      level: entry.level,
      message: entry.message,
      context: entry.context,
      requestId: entry.requestId,
    });

    if (!this.sending && this.batch.length >= (config.batchSize || DEFAULT_BATCH_SIZE)) {
      void this.send();
    }
  }

  /**
   * At most one request is in flight. Entries logged meanwhile accumulate and
   * go out together once it settles, so a burst costs a few large requests
   * instead of one concurrent request per `batchSize` entries.
   */
  private sending: Promise<void> | null = null;

  private send(): Promise<void> {
    if (this.sending) {
      return this.sending.then(() => this.send());
    }
    if (this.batch.length === 0) return Promise.resolve();
    const run = this.sendBatch().finally(() => {
      this.sending = null;
      const config = this.config as RemoteTransportConfig;
      if (this.flushTimer && this.batch.length >= (config.batchSize || DEFAULT_BATCH_SIZE) && !this.failedLast) {
        void this.send();
      }
    });
    this.sending = run;
    return run;
  }

  private failedLast = false;

  private startFlushTimer(): void {
    const config = this.config as RemoteTransportConfig;
    const interval = config.flushInterval || DEFAULT_FLUSH_INTERVAL;

    this.flushTimer = setInterval(() => {
      void this.send();
    }, interval);

    // Never keep a Node process alive just to flush logs.
    (this.flushTimer as any)?.unref?.();
  }

  private async sendBatch(): Promise<void> {
    this.failedLast = false;

    const config = this.config as RemoteTransportConfig;
    // Bound each request; anything beyond goes out in the next one.
    const logsToSend = this.batch.length > MAX_BUFFERED_LOGS
      ? this.batch.splice(0, MAX_BUFFERED_LOGS)
      : this.batch;
    if (logsToSend === this.batch) this.batch = [];

    const payload: LogBatch = { logs: logsToSend, timestamp: Date.now() };

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...config.headers,
    };

    if (config.apiKey) {
      headers['Authorization'] = `Bearer ${config.apiKey}`;
    }

    const controller = config.timeout ? new AbortController() : null;
    const timeoutId = controller
      ? setTimeout(() => controller.abort(), config.timeout)
      : null;

    try {
      const response = await fetch(config.url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller?.signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
    } catch (error) {
      // Requeue ahead of newer entries so ordering survives a retry, then cap
      // the buffer so a persistently failing endpoint cannot leak memory.
      this.batch.unshift(...logsToSend);
      if (this.batch.length > MAX_BUFFERED_LOGS) {
        this.batch = this.batch.slice(-MAX_BUFFERED_LOGS);
      }

      this.failedLast = true;
      this.reportError(error);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  async close(): Promise<void> {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }

    await this.flush();
  }

  /** @deprecated Use `flush()`. */
  async forceFlush(): Promise<void> {
    await this.send();
  }

  /** Called by `Logger.flush()`. Stops early if the endpoint fails. */
  async flush(): Promise<void> {
    do {
      await this.send();
    } while (this.batch.length > 0 && !this.failedLast);
  }

  getBatchSize(): number {
    return this.batch.length;
  }
}
