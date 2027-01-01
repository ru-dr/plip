import { loggerFactory } from './factory.js';
import type { PlipConfig } from '../types/config.js';
import type { Logger, LoggerWithLevels } from '../types/logger.js';

export { PlipLogger } from './logger.js';
export { LOG_LEVEL_SEVERITY, levelsAtOrAbove, meetsMinLevel } from './levels.js';
export { BaseTransport, TransportManager } from './transport.js';
export { PlipLoggerFactory, loggerFactory } from './factory.js';

export {
  defaultTheme,
  defaultConfig,
  ssrConfig,
  csrConfig,
  getAutoConfig,
  createSSRConfig,
  createCSRConfig
} from './config.js';

export type { LogLevel, LevelName, FieldSerializer, RedactOptions, ColorFn, PlipConfig, ResolvedPlipConfig, LogErrorHandler, PlipTheme, LogEntry, FormattedLogEntry, SerializedError } from '../types/config.js';

export const plip = loggerFactory.createCSRLogger();

type WithLevels<L extends string> = Partial<PlipConfig> & { customLevels: Record<L, number> };

/** Creates a logger. With `customLevels`, the result has a typed method for each of them. */
export function createPlip<L extends string>(config: WithLevels<L>): LoggerWithLevels<L>;
export function createPlip(config?: Partial<PlipConfig>): Logger;
export function createPlip(config: Partial<PlipConfig> = {}): Logger {
  return loggerFactory.create(config);
}

export const createSSRLogger = (overrides: Partial<PlipConfig> = {}) => loggerFactory.createSSRLogger(overrides);
export const createCSRLogger = (overrides: Partial<PlipConfig> = {}) => loggerFactory.createCSRLogger(overrides);
export const ssrLogger = loggerFactory.createSSRLogger();
export const csrLogger = loggerFactory.createCSRLogger();
