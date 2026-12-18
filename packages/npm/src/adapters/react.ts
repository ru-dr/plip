import type { Logger, LogTimer } from '../types/logger.js';
import { REDACTED, errorFields } from './shared.js';

export interface ReactLoggerOptions {
  includeComponentName?: boolean;
  includeProps?: boolean;
  sanitizeProps?: boolean;
  logLifecycle?: boolean;
}

const SENSITIVE_PROP_FRAGMENTS = ['password', 'token', 'secret', 'key', 'auth'];

/** Redacts sensitive-looking keys and replaces functions and objects with placeholders. */
function sanitizeProps(props: Record<string, any>): Record<string, any> {
  const sanitized: Record<string, any> = {};
  for (const [key, value] of Object.entries(props)) {
    const lowerKey = key.toLowerCase();
    if (SENSITIVE_PROP_FRAGMENTS.some(fragment => lowerKey.includes(fragment))) {
      sanitized[key] = REDACTED;
    } else if (typeof value === 'function') {
      sanitized[key] = '[Function]';
    } else if (value && typeof value === 'object') {
      sanitized[key] = '[Object]';
    } else {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

export class ReactAdapter {
  private logger: Logger;
  private options: ReactLoggerOptions;

  constructor(logger: Logger, options: ReactLoggerOptions = {}) {
    this.logger = logger;
    this.options = {
      includeComponentName: true,
      includeProps: false,
      sanitizeProps: true,
      logLifecycle: false,
      ...options,
    };
  }

  useLogger(componentName?: string, props?: Record<string, any>): Logger {
    const { includeComponentName, includeProps } = this.options;
    if (!includeComponentName && !includeProps) return this.logger;

    const context: Record<string, any> = {};
    if (includeComponentName && componentName) context.component = componentName;
    if (includeProps && props) context.props = this.options.sanitizeProps ? sanitizeProps(props) : props;

    return this.logger.withContext(context);
  }

  withErrorBoundary(componentName: string) {
    return {
      onError: (error: Error, errorInfo: { componentStack: string }) => {
        this.logger.error(`React Error Boundary: ${componentName}`, {
          ...errorFields(error),
          componentStack: errorInfo.componentStack,
          component: componentName,
        });
      },
    };
  }

  withLifecycle(componentName: string) {
    if (!this.options.logLifecycle) return {};

    const logger = this.logger.withContext({ component: componentName });
    const includeProps = this.options.includeProps;

    return {
      onMount: (props?: Record<string, any>) => {
        logger.debug(`Component mounted: ${componentName}`,
          includeProps && props ? { props: sanitizeProps(props) } : {}
        );
      },
      onUpdate: (prevProps?: Record<string, any>, nextProps?: Record<string, any>) => {
        if (includeProps && prevProps && nextProps) {
          logger.debug(`Component updated: ${componentName}`, {
            prevProps: sanitizeProps(prevProps),
            nextProps: sanitizeProps(nextProps),
          });
        } else {
          logger.debug(`Component updated: ${componentName}`);
        }
      },
      onUnmount: () => {
        logger.debug(`Component unmounted: ${componentName}`);
      },
    };
  }

  withPerformance(componentName: string) {
    return {
      startRender: () => this.logger.startTimer(`${componentName}-render`),
      endRender: (timer: LogTimer) => {
        timer.end(`Component ${componentName} render completed`);
      },
    };
  }
}

export function createReactLogger(logger: Logger, options?: ReactLoggerOptions) {
  const adapter = new ReactAdapter(logger, options);
  return {
    useLogger: (componentName?: string, props?: Record<string, any>) => adapter.useLogger(componentName, props),
    withErrorBoundary: (componentName: string) => adapter.withErrorBoundary(componentName),
    withLifecycle: (componentName: string) => adapter.withLifecycle(componentName),
    withPerformance: (componentName: string) => adapter.withPerformance(componentName),
  };
}
