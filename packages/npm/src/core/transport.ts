import type { Transport, TransportConfig } from '../types/transport.js';
import type { FormattedLogEntry, LogErrorHandler, LogLevel } from '../types/config.js';

export abstract class BaseTransport implements Transport {
  protected config: TransportConfig;

  constructor(config: TransportConfig) {
    this.config = config;
  }

  get name(): string {
    return this.config.name;
  }

  abstract log(entry: FormattedLogEntry): void | Promise<void>;

  shouldLog(level: LogLevel): boolean {
    if (this.config.silent) return false;
    if (!this.config.level || this.config.level.length === 0) return true;
    return this.config.level.includes(level);
  }

  configure(config: Partial<TransportConfig>): void {
    this.config = { ...this.config, ...config };
  }

  close(): void | Promise<void> {
  }

  /** Reports a delivery failure through `onError`, or to the console. */
  protected reportError(error: unknown): void {
    if (this.config.onError) {
      this.config.onError(error, this.name);
      return;
    }
    console.error(`Plip: transport "${this.name}" failed:`, error);
  }
}

const RESOLVED: Promise<void> = Promise.resolve();
const noop = (): void => {};

export class TransportManager {
  private transports: Map<string, Transport> = new Map();
  private inFlight: Set<Promise<unknown>> = new Set();

  addTransport(transport: Transport): void {
    this.transports.set(transport.name, transport);
  }

  removeTransport(name: string): boolean {
    const transport = this.transports.get(name);
    if (transport && transport.close) {
      transport.close();
    }
    return this.transports.delete(name);
  }

  clearTransports(): void {
    for (const transport of this.transports.values()) {
      if (transport.close) {
        transport.close();
      }
    }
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

  /**
   * Delivers synchronously to every transport. A promise is allocated only
   * when some transport returns one; otherwise a shared resolved promise is
   * returned.
   */
  dispatch(entry: FormattedLogEntry, onError?: LogErrorHandler): Promise<void> {
    let promises: Promise<void>[] | undefined;

    for (const transport of this.transports.values()) {
      if (transport.shouldLog && !transport.shouldLog(entry.level)) continue;

      // One failing transport must not stop the others, and it must not fail
      // silently either: every rejection reaches `onError`.
      try {
        const result = transport.log(entry);
        if (result instanceof Promise) {
          (promises ??= []).push(this.wrap(transport, result, onError));
        }
      } catch (error) {
        this.report(error, transport.name, onError);
      }
    }

    if (!promises) return RESOLVED;
    return promises.length === 1 ? promises[0]! : Promise.all(promises).then(noop);
  }

  /**
   * Batching transports hand back the same promise for every entry in a
   * batch; it is wrapped and tracked once per transport, not once per entry.
   */
  private lastResults = new WeakMap<Transport, { raw: Promise<unknown>; wrapped: Promise<void>; onError?: LogErrorHandler }>();

  private wrap(transport: Transport, result: Promise<unknown>, onError?: LogErrorHandler): Promise<void> {
    const last = this.lastResults.get(transport);
    if (last && last.raw === result && last.onError === onError) return last.wrapped;
    const wrapped = this.track(result.then(noop, error => this.report(error, transport.name, onError)));
    this.lastResults.set(transport, { raw: result, wrapped, onError });
    return wrapped;
  }

  /** Resolves once every transport has drained its pending work. */
  async flush(): Promise<void> {
    await Promise.all(Array.from(this.inFlight));

    const flushes = this.getTransports()
      .filter((transport): transport is Transport & { flush: () => void | Promise<void> } =>
        typeof transport.flush === 'function')
      .map(transport => Promise.resolve(transport.flush()).catch(error =>
        this.report(error, transport.name)));

    await Promise.all(flushes);
  }

  private track<T>(promise: Promise<T>): Promise<T> {
    this.inFlight.add(promise);
    void promise.finally(() => this.inFlight.delete(promise));
    return promise;
  }

  private report(error: unknown, transportName: string, onError?: LogErrorHandler): void {
    if (onError) {
      onError(error, transportName);
      return;
    }
    console.error(`Plip: transport "${transportName}" failed:`, error);
  }
}
