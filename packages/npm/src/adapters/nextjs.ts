import type { Logger } from '../types/logger.js';
import { REDACTED, errorFields } from './shared.js';

export interface RequestLike {
  method: string;
  url: string;
  headers: Map<string, string> | Headers | Record<string, string>;
  ip?: string;
  nextUrl?: {
    pathname: string;
  };
}

export interface NextJSLoggerOptions {
  includeRequestInfo?: boolean;
  includeUserAgent?: boolean;
  includeIP?: boolean;
  sanitizeHeaders?: boolean;
}

type HeaderSource = RequestLike['headers'];

const SENSITIVE_HEADERS = ['authorization', 'cookie', 'x-api-key', 'x-auth-token'];

function getHeader(headers: HeaderSource, name: string): string | null {
  if (headers instanceof Map) return headers.get(name) || null;
  if (typeof headers === 'object' && 'get' in headers) return (headers as Headers).get(name);
  return (headers as Record<string, string>)[name] || null;
}

function forEachHeader(headers: HeaderSource, callback: (value: string, key: string) => void): void {
  if (typeof headers === 'object' && 'forEach' in headers) {
    (headers as Headers | Map<string, string>).forEach(callback);
  } else {
    for (const [key, value] of Object.entries(headers)) callback(value, key);
  }
}

function sanitizeHeaders(headers: HeaderSource): Record<string, string> {
  const sanitized: Record<string, string> = {};
  forEachHeader(headers, (value, key) => {
    sanitized[key] = SENSITIVE_HEADERS.includes(key.toLowerCase()) ? REDACTED : value;
  });
  return sanitized;
}

const describeRoute = (request: RequestLike) => `${request.method} ${request.nextUrl?.pathname}`;

const elapsedMs = (startTime: number) => (performance.now() - startTime).toFixed(2);

export class NextJSAdapter {
  private logger: Logger;
  private options: NextJSLoggerOptions;

  constructor(logger: Logger, options: NextJSLoggerOptions = {}) {
    this.logger = logger;
    this.options = {
      includeRequestInfo: true,
      includeUserAgent: false,
      includeIP: false,
      sanitizeHeaders: true,
      ...options,
    };
  }

  /** A child logger carrying request context; reuses `x-request-id` or generates an id. */
  withRequest(request: RequestLike): Logger {
    if (!this.options.includeRequestInfo) return this.logger;

    const { headers } = request;
    const context: Record<string, any> = {
      method: request.method,
      url: request.url,
      pathname: request.nextUrl?.pathname,
    };

    if (this.options.includeUserAgent) {
      context.userAgent = getHeader(headers, 'user-agent');
    }
    if (this.options.includeIP) {
      context.ip = request.ip || getHeader(headers, 'x-forwarded-for') || getHeader(headers, 'x-real-ip');
    }
    if (this.options.sanitizeHeaders) {
      context.headers = sanitizeHeaders(headers);
    }
    context.requestId = getHeader(headers, 'x-request-id') ||
      `req_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

    return this.logger.withContext(context);
  }

  middleware() {
    return (request: RequestLike) => {
      const logger = this.withRequest(request);
      const route = describeRoute(request);
      const startTime = performance.now();

      logger.info(`${route} - Request started`);

      return {
        logger,
        onComplete: (status?: number, error?: Error) => {
          const context = {
            duration: `${elapsedMs(startTime)}ms`,
            status: status || (error ? 500 : 200),
          };

          if (error) {
            logger.error(`${route} - Request failed`, { ...context, ...errorFields(error) });
          } else {
            logger.success(`${route} - Request completed`, context);
          }
        },
      };
    };
  }

  withAPIRoute<T extends (...args: any[]) => any>(handler: T): T {
    return (async (...args: any[]) => {
      const [request] = args;
      const logger = this.withRequest(request);
      const startTime = performance.now();

      try {
        logger.info(`API Route: ${describeRoute(request)}`);
        const result = await handler(...args);
        logger.success(`API Route completed in ${elapsedMs(startTime)}ms`);
        return result;
      } catch (error) {
        logger.error(`API Route failed after ${elapsedMs(startTime)}ms`,
          error instanceof Error ? errorFields(error) : { error: 'Unknown error', stack: undefined });
        throw error;
      }
    }) as T;
  }
}
