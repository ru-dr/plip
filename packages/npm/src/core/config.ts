import { colors } from '../utils/colors.js';
import { isNode, isBrowser, isProduction } from '../utils/env.js';
import type { ColorFn, LogLevel, PlipTheme, PlipConfig, ResolvedPlipConfig } from '../types/config.js';

export type { LogLevel, ColorFn, PlipTheme, PlipConfig, ResolvedPlipConfig, LogErrorHandler, LogEntry, FormattedLogEntry } from '../types/config.js';

const allLevels = (): LogLevel[] => ['info', 'warn', 'error', 'success', 'debug', 'trace', 'verbose'];

function levelColors(suffix: '' | 'Dim'): Record<LogLevel, ColorFn> {
  const result = {} as Record<LogLevel, ColorFn>;
  for (const level of allLevels()) result[level] = colors[`${level}${suffix}`];
  return result;
}

export const defaultTheme: PlipTheme = {
  colors: levelColors(''),
  dimColors: levelColors('Dim'),
};

export const defaultConfig: ResolvedPlipConfig = {
  silent: false,
  enableColors: true,
  enableSyntaxHighlighting: true,
  theme: {},
  enabledLevels: allLevels(),
  devOnly: false,
  enableTimestamp: false,
  enableStructuredOutput: false,
  includeRequestId: false,
  includeContext: true,
};

// Presets read NODE_ENV when this module is imported. In production every level
// is off until the caller opts back in.
const productionLevels = (): LogLevel[] => isProduction() ? [] : allLevels();

/** Server-side preset: timestamps and request ids for log aggregation; JSON lines in production. */
export const ssrConfig: ResolvedPlipConfig = {
  ...defaultConfig,
  enableColors: !isProduction(),
  enabledLevels: productionLevels(),
  enableTimestamp: true,
  enableStructuredOutput: isProduction(),
  includeRequestId: true,
};

/** Browser preset: devtools render objects well, so no timestamps or structured output. */
export const csrConfig: ResolvedPlipConfig = {
  ...defaultConfig,
  enabledLevels: productionLevels(),
};

/** Returns the SSR preset on a non-browser Node runtime, CSR otherwise. */
export function getAutoConfig(): ResolvedPlipConfig {
  return isNode() && !isBrowser() ? ssrConfig : csrConfig;
}

/** SSR preset with `overrides` applied. */
export function createSSRConfig(overrides: Partial<PlipConfig> = {}): ResolvedPlipConfig {
  return { ...ssrConfig, ...overrides };
}

/** CSR preset with `overrides` applied. */
export function createCSRConfig(overrides: Partial<PlipConfig> = {}): ResolvedPlipConfig {
  return { ...csrConfig, ...overrides };
}
