import type { LevelName, LogLevel } from '../types/config.js';

/** Severity ranking used by `minLevel`. `success` ranks the same as `info`. */
export const LOG_LEVEL_SEVERITY: Record<LogLevel, number> = {
  trace: 10,
  verbose: 20,
  debug: 30,
  info: 40,
  success: 40,
  warn: 50,
  error: 60,
};

/** All levels ranked at or above `minLevel`, ordered from least to most severe. */
export function levelsAtOrAbove(minLevel: LogLevel): LogLevel[] {
  const threshold = LOG_LEVEL_SEVERITY[minLevel];

  return (Object.keys(LOG_LEVEL_SEVERITY) as LogLevel[])
    .filter(level => LOG_LEVEL_SEVERITY[level] >= threshold)
    .sort((a, b) => LOG_LEVEL_SEVERITY[a] - LOG_LEVEL_SEVERITY[b]);
}

export function meetsMinLevel(level: LogLevel, minLevel: LogLevel): boolean {
  return LOG_LEVEL_SEVERITY[level] >= LOG_LEVEL_SEVERITY[minLevel];
}

type CustomLevels = Record<string, number>;

/** Severity of a built-in or custom level, or undefined for an unknown name. */
export function severityOf(level: LevelName, custom?: CustomLevels): number | undefined {
  if (Object.hasOwn(LOG_LEVEL_SEVERITY, level)) return LOG_LEVEL_SEVERITY[level as LogLevel];
  return custom && Object.hasOwn(custom, level) ? custom[level] : undefined;
}

/** Adds the custom levels, unless `levels` is empty because everything is off. */
export function withCustomLevels(levels: LevelName[], custom: CustomLevels | undefined): LevelName[] {
  return custom && levels.length > 0 ? [...new Set([...levels, ...Object.keys(custom)])] : levels;
}

const BY_SEVERITY_DESC = ['error', 'warn', 'info', 'debug', 'verbose'] as const;

/** The most severe built-in level at or below `severity`; custom levels borrow its colors. */
export function nearestLevel(severity: number): LogLevel {
  return BY_SEVERITY_DESC.find(level => LOG_LEVEL_SEVERITY[level] <= severity) ?? 'trace';
}
