import type { Transport, TransportConfig } from '../types/transport.js';
import type { FormattedLogEntry, LogErrorHandler, LogLevel } from '../types/config.js';

const RESOLVED: Promise<void> = Promise.resolve();
const noop = (): void => {};

function reportTransportError(error: unknown, transportName: string, onError?: LogErrorHandler): void {
  if (onError) {
    onError(error, transportName);
    return;
  }
  console.error(`Plip: transport "${transportName}" failed:`, error);
}

export abstract class BaseTransport<C extends TransportConfig = TransportConfig> implements Transport {
  protected config: C;

  constructor(config: C) {
    this.config = config;
  }

  get name(): string {
    return this.config.name;
  }

  abstract log(entry: FormattedLogEntry): void | Promise<void>;

  shouldLog(level: LogLevel): boolean {
    const { silent, level: levels } = this.config;
    if (silent) return false;
    return !levels || levels.length === 0 || levels.includes(level);
  }

  configure(config: Partial<C>): void {
    this.config = { ...this.config, ...config };
  }

  close(): void | Promise<void> {}

  /** Reports a delivery failure through `onError`, or to the console. */
  protected reportError(error: unknown): void {
    reportTransportError(error, this.name, this.config.onError);
  }
}

interface WrappedResult {
  raw: Promise<unknown>;
  wrapped: Promise<void>;
  onError: LogErrorHandler | undefined;
}

export class TransportManager {
  private readonly transports = new Map<string, Transport>();
  private readonly inFlight = new Set<Promise<unknown>>();
  // Batching transports return one promise for a whole batch; wrap and track it once.
  private readonly lastResults = new WeakMap<Transport, WrappedResult>();

  addTransport(transport: Transport): void {
    this.transports.set(transport.name, transport);
  }

  removeTransport(name: string): boolean {
    void this.transports.get(name)?.close?.();
    return this.transports.delete(name);
  }

  clearTransports(): void {
    for (const transport of this.transports.values()) void transport.close?.();
    this.transports.clear();
  }

  getTransports(): Transport[] {
    return Array.from(this.transports.values());
  }

  getTransport(name: string): Transport | undefined {
    return this.transports.get(name);
  }

  log(entry: FormattedLogEntry, onError?: LogErrorHandler): Promise<void> {
    return this.dispatch(entry, onError);
  }

  /** Delivers synchronously; allocates a promise only if some transport returns one. */
  dispatch(entry: FormattedLogEntry, onError?: LogErrorHandler): Promise<void> {
    let promises: Promise<void>[] | undefined;

    for (const transport of this.transports.values()) {
      if (transport.shouldLog && !transport.shouldLog(entry.level)) continue;

      // A failing transport must not stop the others, and every failure reaches `onError`.
      try {
        const result = transport.log(entry);
        if (result instanceof Promise) {
          (promises ??= []).push(this.wrap(transport, result, onError));
        }
      } catch (error) {
        reportTransportError(error, transport.name, onError);
      }
    }

    if (!promises) return RESOLVED;
    return promises.length === 1 ? promises[0]! : Promise.all(promises).then(noop);
  }

  /** Resolves once every transport has drained its pending work. */
  async flush(): Promise<void> {
    await Promise.all(this.inFlight);

    const flushes: Promise<void>[] = [];
    for (const transport of this.transports.values()) {
      if (typeof transport.flush !== 'function') continue;
      flushes.push(Promise.resolve(transport.flush()).catch(error => reportTransportError(error, transport.name)));
    }
    await Promise.all(flushes);
  }

  private wrap(transport: Transport, result: Promise<unknown>, onError?: LogErrorHandler): Promise<void> {
    const last = this.lastResults.get(transport);
    if (last && last.raw === result && last.onError === onError) return last.wrapped;
    const wrapped = this.track(result.then(noop, error => reportTransportError(error, transport.name, onError)));
    this.lastResults.set(transport, { raw: result, wrapped, onError });
    return wrapped;
  }

  private track<T>(promise: Promise<T>): Promise<T> {
    this.inFlight.add(promise);
    void promise.finally(() => this.inFlight.delete(promise));
    return promise;
  }
}
