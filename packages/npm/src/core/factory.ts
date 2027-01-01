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
    const resolved: ResolvedPlipConfig = {
      ...defaultConfig,
      ...setOptions(config),
      enableColors: config.enableColors ?? (defaultConfig.enableColors && supportsColor()),
    };

    if (config.enabledLevels == null) {
      resolved.enabledLevels = withCustomLevels(resolved.enabledLevels, resolved.customLevels);
    }

    const theme = {
      colors: { ...defaultTheme.colors, ...resolved.theme.colors },
      dimColors: { ...defaultTheme.dimColors, ...resolved.theme.dimColors },
    };

    // No `level`/`silent` on the console transport: the logger gates those, and a
    // snapshot here would desync from levels()/silent() on derived loggers.
    return new PlipLogger(resolved, theme, {}, [new ConsoleTransport({ name: 'console', buffer: resolved.bufferOutput })]);
  }

  createSSRLogger(overrides: Partial<PlipConfig> = {}): Logger {
    return this.createPreset(createSSRConfig(overrides), overrides);
  }

  createCSRLogger(overrides: Partial<PlipConfig> = {}): Logger {
    return this.createPreset(createCSRConfig(overrides), overrides);
  }

  private createPreset(config: ResolvedPlipConfig, overrides: Partial<PlipConfig>): Logger {
    if (overrides.enabledLevels != null) return this.create(config);
    return this.create({ ...config, enabledLevels: withCustomLevels(config.enabledLevels, config.customLevels) });
  }
}

export const loggerFactory = new PlipLoggerFactory();
