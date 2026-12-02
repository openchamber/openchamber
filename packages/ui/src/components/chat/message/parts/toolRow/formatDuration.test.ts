import { describe, expect, test } from 'bun:test';
import { formatDuration } from './formatDuration';

describe('formatDuration', () => {
  test('a running tool counts whole seconds under a minute', () => {
    expect(formatDuration(0, undefined, 42_900)).toBe('42s');
  });

  test('a finished tool keeps a tenth of a second under a minute', () => {
    expect(formatDuration(0, 1_234)).toBe('1.2s');
  });

  test('a long run reads in minutes, then hours', () => {
    expect(formatDuration(0, undefined, 1_521_000)).toBe('25m 21s');
    expect(formatDuration(0, 1_521_400)).toBe('25m 21s');
    expect(formatDuration(0, undefined, 4_000_000)).toBe('1h 6m');
  });
});
