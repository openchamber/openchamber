import { describe, expect, test } from 'bun:test';
import { daypartAt, msUntilNextDaypart } from './daypart';

describe('daypartAt', () => {
  test('splits the day at 5, 12, 17 and 22', () => {
    expect([0, 4, 5, 11, 12, 16, 17, 21, 22, 23].map(daypartAt)).toEqual([
      'night', 'night', 'morning', 'morning', 'day', 'day', 'evening', 'evening', 'night', 'night',
    ]);
  });
});

describe('msUntilNextDaypart', () => {
  test('waits for the next start on the same day', () => {
    expect(msUntilNextDaypart(new Date(2026, 0, 10, 11, 30))).toBe(30 * 60 * 1000);
  });

  test('waits for tomorrow morning after the last start', () => {
    expect(msUntilNextDaypart(new Date(2026, 0, 10, 23, 0))).toBe(6 * 60 * 60 * 1000);
  });
});
