import type { BrowserTransportConfig } from '../types/transport.js';
import type { FormattedLogEntry } from '../types/config.js';
import { BaseTransport } from '../core/transport.js';
import { toJsonRecord, type SerializedLogEntry } from '../formatters/record.js';
import { safeStringify } from '../utils/safe-json.js';

const DEFAULT_STORAGE_KEY = 'plip-logs';
const DEFAULT_MAX_STORAGE_SIZE = 1024 * 1024;

/** Logs to the browser console and optionally keeps recent entries in localStorage. */
export class BrowserTransport extends BaseTransport<BrowserTransportConfig> {
  private readonly storage: Storage | null = null;
  /** The stored entries as JSON, oldest first, so a log call encodes only the new one. */
  private parts: string[] | null = null;
  /** Total length of `parts`, counting one separator each. */
  private partsLength = 0;
  private partsKey = '';

  constructor(config: BrowserTransportConfig) {
    super(config);
    if (config.useLocalStorage && 'localStorage' in globalThis) {
      this.storage = (globalThis as { localStorage: Storage }).localStorage;
    }
  }

  private get storageKey(): string {
    return this.config.storageKey || DEFAULT_STORAGE_KEY;
  }

  log(entry: FormattedLogEntry): void {
    const { enableConsoleGroup, useLocalStorage } = this.config;

    if (enableConsoleGroup && entry.fields && Object.keys(entry.fields).length > 0) {
      console.group(`${entry.level.toUpperCase()}: ${entry.message}`);
      console.log('Context:', entry.fields);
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
    const maxSize = this.config.maxStorageSize || DEFAULT_MAX_STORAGE_SIZE;

    try {
      const parts = this.loadParts(storage, key);
      const part = safeStringify(toJsonRecord(entry)) ?? '{}';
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
      this.parts = null; // may no longer match storage
      this.reportError(error);
    }
  }

  private loadParts(storage: Storage, key: string): string[] {
    if (this.parts && this.partsKey === key) return this.parts;
    const existing = storage.getItem(key);
    const logs: SerializedLogEntry[] = existing ? JSON.parse(existing) : [];
    this.parts = logs.map(log => safeStringify(log) ?? '{}');
    this.partsLength = this.parts.reduce((sum, part) => sum + part.length + 1, 0);
    this.partsKey = key;
    return this.parts;
  }
}
