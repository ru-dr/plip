import { describe, test, expect } from 'bun:test';
import { toIsoString } from '../src/utils/time.js';

describe('toIsoString', () => {
  test('matches Date#toISOString across random instants', () => {
    for (let i = 0; i < 20000; i++) {
      const date = new Date(Math.floor(Math.random() * 4e12));
      expect(toIsoString(date)).toBe(date.toISOString());
    }
  });

  test('handles millisecond padding and repeated seconds', () => {
    for (const ms of [0, 5, 50, 999]) {
      const date = new Date(Date.UTC(2024, 0, 1, 0, 0, 0, ms));
      expect(toIsoString(date)).toBe(date.toISOString());
      expect(toIsoString(date)).toBe(date.toISOString());
    }
  });

  test('falls back for extended years', () => {
    const date = new Date(Date.UTC(12345, 0, 1));
    expect(toIsoString(date)).toBe(date.toISOString());
  });
});
