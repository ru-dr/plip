import type { BrowserTransportConfig } from '../types/transport.js';
import type { FormattedLogEntry } from '../types/config.js';
import { BaseTransport } from '../core/transport.js';
import { serializeEntry, type SerializedLogEntry } from './entry.js';

const DEFAULT_STORAGE_KEY = 'plip-logs';
const DEFAULT_MAX_STORAGE_SIZE = 1024 * 1024;

/** Logs to the browser console and optionally keeps recent entries in localStorage. */
export class BrowserTransport extends BaseTransport {
  private readonly storage: Storage | null = null;
  /**
   * Serialized stored entries, oldest first, loaded once so a log call encodes
   * only the new entry. `null` forces a reload from storage.
   */
  private parts: string[] | null = null;
  /** Each part's length plus one separator, so the stored array is `partsLength + 1` long. */
  private partsLength = 0;
  private partsKey = '';

  constructor(config: BrowserTransportConfig) {
    super(config);
    if (config.useLocalStorage && 'localStorage' in globalThis) {
      this.storage = (globalThis as { localStorage: Storage }).localStorage;
    }
  }

  private get options(): BrowserTransportConfig {
    return this.config as BrowserTransportConfig;
  }

  private get storageKey(): string {
    return this.options.storageKey || DEFAULT_STORAGE_KEY;
  }

  log(entry: FormattedLogEntry): void {
    const { enableConsoleGroup, useLocalStorage } = this.options;

    if (enableConsoleGroup && entry.context && Object.keys(entry.context).length > 0) {
      console.group(`${entry.level.toUpperCase()}: ${entry.message}`);
      console.log('Context:', entry.context);
      if (entry.requestId) console.log('Request ID:', entry.requestId);
      console.groupEnd();
    } else {
      console.log(entry.formattedMessage);
    }

    if (this.storage && useLocalStorage) {
      this.persist(this.storage, entry);
    }
  }

  getLogs(): SerializedLogEntry[] {
    if (!this.storage) return [];
    try {
      const logs = this.storage.getItem(this.storageKey);
      return logs ? JSON.parse(logs) : [];
    } catch (error) {
      this.reportError(error);
      return [];
    }
  }

  clearLogs(): void {
    if (!this.storage) return;
    try {
      this.parts = null;
      this.storage.removeItem(this.storageKey);
    } catch (error) {
      this.reportError(error);
    }
  }

  private persist(storage: Storage, entry: FormattedLogEntry): void {
    const key = this.storageKey;
    const maxSize = this.options.maxStorageSize || DEFAULT_MAX_STORAGE_SIZE;

    try {
      const parts = this.loadParts(storage, key);
      const part = JSON.stringify(serializeEntry(entry));
      parts.push(part);
      this.partsLength += part.length + 1;

      // Drop the oldest until the budget is met, always keeping the newest.
      let drop = 0;
      while (this.partsLength + 1 > maxSize && drop < parts.length - 1) {
        this.partsLength -= parts[drop]!.length + 1;
        drop++;
      }
      if (drop > 0) parts.splice(0, drop);

      storage.setItem(key, '[' + parts.join(',') + ']');
    } catch (error) {
      // The cache may no longer match storage.
      this.parts = null;
      this.reportError(error);
    }
  }

  private loadParts(storage: Storage, key: string): string[] {
    if (this.parts && this.partsKey === key) return this.parts;
    const existing = storage.getItem(key);
    const logs: SerializedLogEntry[] = existing ? JSON.parse(existing) : [];
    this.parts = logs.map(log => JSON.stringify(log));
    this.partsLength = this.parts.reduce((sum, part) => sum + part.length + 1, 0);
    this.partsKey = key;
    return this.parts;
  }
}
