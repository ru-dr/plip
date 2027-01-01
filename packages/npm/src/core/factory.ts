import type { LoggerFactory, Logger } from '../types/logger.js';
import type { PlipConfig, ResolvedPlipConfig } from '../types/config.js';
import { PlipLogger } from './logger.js';
import { ConsoleTransport } from '../transports/console.js';
import { defaultConfig, defaultTheme, createSSRConfig, createCSRConfig } from './config.js';
import { withCustomLevels } from './levels.js';
import { supportsColor } from '../utils/env.js';

/** Copies the options that are set; `null` and `undefined` fall back to defaults. */
function setOptions(config: Partial<PlipConfig>): Partial<PlipConfig> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (value != null) result[key] = value;
  }
  return result as Partial<PlipConfig>;
}

export class PlipLoggerFactory implements LoggerFactory {
  create(config: Partial<PlipConfig> = {}): Logger {
    return this.build(config, config.enabledLevels == null);
  }

  createSSRLogger(overrides: Partial<PlipConfig> = {}): Logger {
    return this.build(createSSRConfig(overrides), overrides.enabledLevels == null);
  }

  createCSRLogger(overrides: Partial<PlipConfig> = {}): Logger {
    return this.build(createCSRConfig(overrides), overrides.enabledLevels == null);
  }

  private build(config: Partial<PlipConfig>, enableCustomLevels: boolean): Logger {
    const resolved: ResolvedPlipConfig = {
      ...defaultConfig,
      ...setOptions(config),
      enableColors: config.enableColors ?? (defaultConfig.enableColors && supportsColor()),
    };
    if (enableCustomLevels) {
      resolved.enabledLevels = withCustomLevels(resolved.enabledLevels, resolved.customLevels);
    }

    const theme = {
      colors: { ...defaultTheme.colors, ...resolved.theme.colors },
      dimColors: { ...defaultTheme.dimColors, ...resolved.theme.dimColors },
    };

    // No `level` or `silent` here: the logger gates those, and derived loggers change them.
    return new PlipLogger(resolved, theme, {}, [new ConsoleTransport({ name: 'console', buffer: resolved.bufferOutput })]);
  }
}

export const loggerFactory = new PlipLoggerFactory();
