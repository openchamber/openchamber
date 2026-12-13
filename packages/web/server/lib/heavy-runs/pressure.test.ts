import { describe, expect, it } from 'vitest';

import { pressureReason } from './pressure.js';

const darwin = (level: string, load: number[] = [0, 0, 0]) => ({
  platform: 'darwin' as const,
  load: () => load,
  parallelism: () => 8,
  macPressure: () => level,
});

describe('macOS memory pressure admission', () => {
  it('stays conservative at warning level without a holder count', () => {
    expect(pressureReason(undefined, darwin('2\n'))).toBe('macOS memory pressure');
  });

  it('admits at warning level when no job holds a slot', () => {
    expect(pressureReason(0, darwin('2\n'))).toBeNull();
  });

  it.each([1, 2])('defers at warning level while %i jobs hold a slot', (holders: number) => {
    expect(pressureReason(holders, darwin('2\n'))).toBe('macOS memory pressure');
  });

  it('defers at critical level even when no job holds a slot', () => {
    expect(pressureReason(0, darwin('4\n'))).toBe('macOS memory pressure');
  });

  it('defers at an unknown elevated level even when no job holds a slot', () => {
    expect(pressureReason(0, darwin('3\n'))).toBe('macOS memory pressure');
  });

  it('keeps the CPU guard ahead of the warning exception', () => {
    expect(pressureReason(0, darwin('2\n', [13, 0, 0]))).toBe('high CPU load');
  });

  it('admits normally when pressure leaves the warning level', () => {
    expect(pressureReason(0, darwin('1\n'))).toBeNull();
    expect(pressureReason(1, darwin('1\n'))).toBeNull();
  });
});
