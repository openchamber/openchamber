import { describe, expect, test } from 'bun:test';
import { bufferToThreshold, parseThreshold, thresholdToBuffer } from './compactionThreshold';

describe('compaction threshold', () => {
  test('keeps the precision of a stored reserve', () => {
    const pairs: Array<[string, number]> = [['80%', 20], ['87.25%', 12.75], ['80.04%', 19.96], ['99.94%', 0.06]];
    for (const [buffer, threshold] of pairs) {
      expect(bufferToThreshold(buffer)).toBe(threshold);
      expect(thresholdToBuffer(threshold)).toBe(buffer);
    }
  });

  test('accepts 1 to 99 with either decimal mark', () => {
    expect(['1', ' 18 ', '12.5', '12,5', '99'].map(parseThreshold)).toEqual([1, 18, 12.5, 12.5, 99]);
    expect(['', '0', '0.9', '99.1', '100', '-5', '1e1', '20%'].map(parseThreshold)).toEqual(Array(8).fill(null));
  });
});
