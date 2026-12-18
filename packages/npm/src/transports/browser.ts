import type { BrowserTransportConfig } from '../types/transport.js';
import type { FormattedLogEntry } from '../types/config.js';
import { BaseTransport } from '../core/transport.js';
import { toIsoString } from '../utils/time.js';

interface StoredLogEntry {
  timestamp: string;
  level: string;
  message: string;
  context?: Record<string, any>;
  requestId?: string;
}

const DEFAULT_STORAGE_KEY = 'plip-logs';
const DEFAULT_MAX_STORAGE_SIZE = 1024 * 1024;

export class BrowserTransport extends BaseTransport {
  private storage: Storage | null = null;

  constructor(config: BrowserTransportConfig) {
    super(config);

    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && config.useLocalStorage) {
      this.storage = (globalThis as any).localStorage;
    }
  }

  log(entry: FormattedLogEntry): void {
    const config = this.config as BrowserTransportConfig;

    if (config.enableConsoleGroup && entry.context && Object.keys(entry.context).length > 0) {
      console.group(`${entry.level.toUpperCase()}: ${entry.message}`);
      console.log('Context:', entry.context);
      if (entry.requestId) {
        console.log('Request ID:', entry.requestId);
      }
      console.groupEnd();
    } else {
      console.log(entry.formattedMessage);
    }

    if (this.storage && config.useLocalStorage) {
      this.storeInLocalStorage(entry, config);
    }
  }

  /**
   * Serialized entries currently persisted, oldest first, plus their total
   * length. Loaded from storage once, so a log call serializes only the new
   * entry instead of parsing and re-encoding the whole stored array.
   */
  private parts: string[] | null = null;
  private partsLength = 0;
  private partsKey = '';

  private loadParts(storageKey: string): string[] {
    if (this.parts && this.partsKey === storageKey) return this.parts;
    const existing = this.storage!.getItem(storageKey);
    const logs: StoredLogEntry[] = existing ? JSON.parse(existing) : [];
    this.parts = logs.map(log => JSON.stringify(log));
    this.partsLength = this.parts.reduce((sum, part) => sum + part.length + 1, 0);
    this.partsKey = storageKey;
    return this.parts;
  }

  private storeInLocalStorage(entry: FormattedLogEntry, config: BrowserTransportConfig): void {
    if (!this.storage) return;

    const storageKey = config.storageKey || DEFAULT_STORAGE_KEY;
    const maxSize = config.maxStorageSize || DEFAULT_MAX_STORAGE_SIZE;

    try {
      const parts = this.loadParts(storageKey);
      const part = JSON.stringify({
        timestamp: toIsoString(entry.timestamp),
        level: entry.level,
        message: entry.message,
        context: entry.context,
        requestId: entry.requestId,
      });
      parts.push(part);
      this.partsLength += part.length + 1;

      // Drop the oldest until the budget is met, always keeping the newest.
      let drop = 0;
      while (this.partsLength + 1 > maxSize && drop < parts.length - 1) {
        this.partsLength -= parts[drop]!.length + 1;
        drop++;
      }
      if (drop > 0) parts.splice(0, drop);

      this.storage.setItem(storageKey, '[' + parts.join(',') + ']');
    } catch (error) {
      // Storage may be out of sync now; reload it on the next call.
      this.parts = null;
      this.reportError(error);
    }
  }

  getLogs(): StoredLogEntry[] {
    if (!this.storage) return [];

    const config = this.config as BrowserTransportConfig;
    const storageKey = config.storageKey || DEFAULT_STORAGE_KEY;

    try {
      const logs = this.storage.getItem(storageKey);
      return logs ? JSON.parse(logs) : [];
    } catch (error) {
      this.reportError(error);
      return [];
    }
  }

  clearLogs(): void {
    if (!this.storage) return;

    const config = this.config as BrowserTransportConfig;
    const storageKey = config.storageKey || DEFAULT_STORAGE_KEY;

    try {
      this.parts = null;
      this.storage.removeItem(storageKey);
    } catch (error) {
      this.reportError(error);
    }
  }
}
