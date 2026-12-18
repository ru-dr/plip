export interface PerformanceTimer {
  label: string;
  start(): void;
  end(): number;
  elapsed(): number;
}

const now = (): number =>
  typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();

export class Timer implements PerformanceTimer {
  label: string;
  private startTime = 0;
  private endTime = 0;

  constructor(label: string) {
    this.label = label;
  }

  start(): void {
    this.startTime = now();
  }

  end(): number {
    this.endTime = now();
    return this.elapsed();
  }

  /** Milliseconds since `start()`, up to `end()` if it was called. */
  elapsed(): number {
    return (this.endTime || now()) - this.startTime;
  }
}

/** Chrome-only `performance.memory`. */
interface BrowserMemory {
  usedJSHeapSize: number;
  totalJSHeapSize: number;
}

const heapStats = (used: number, total: number) => ({ used, total, percentage: (used / total) * 100 });

export class MemoryUsage {
  /** Heap usage from Node's `process.memoryUsage()` or Chrome's `performance.memory`; null elsewhere. */
  static getUsage(): { used: number; total: number; percentage: number } | null {
    if (typeof process !== 'undefined' && process.memoryUsage) {
      const { heapUsed, heapTotal } = process.memoryUsage();
      return heapStats(heapUsed, heapTotal);
    }

    if (typeof performance !== 'undefined' && 'memory' in performance) {
      const memory = (performance as { memory: BrowserMemory }).memory;
      return heapStats(memory.usedJSHeapSize, memory.totalJSHeapSize);
    }

    return null;
  }

  static formatBytes(bytes: number): string {
    if (bytes === 0) return '0 Bytes';

    const units = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return parseFloat((bytes / Math.pow(1024, i)).toFixed(2)) + ' ' + units[i];
  }
}

export interface Metrics {
  timers: Record<string, number>;
  counters: Record<string, number>;
  gauges: Record<string, number>;
}

const emptyMetrics = (): Metrics => ({ timers: {}, counters: {}, gauges: {} });

export class MetricsCollector {
  private metrics = emptyMetrics();

  addTimer(name: string, duration: number): void {
    this.metrics.timers[name] = duration;
  }

  incrementCounter(name: string, value: number = 1): void {
    this.metrics.counters[name] = (this.metrics.counters[name] || 0) + value;
  }

  setGauge(name: string, value: number): void {
    this.metrics.gauges[name] = value;
  }

  getMetrics(): Metrics {
    return { ...this.metrics };
  }

  reset(): void {
    this.metrics = emptyMetrics();
  }
}
