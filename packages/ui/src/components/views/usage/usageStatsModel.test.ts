import { describe, expect, test } from 'bun:test';

import {
  activityAxisScale,
  averagePer,
  buildActivitySeries,
  cacheHitRate,
  costPerMillionTokens,
  isEmptyReport,
  isSameLocalDay,
  isValidCustomRange,
  projectDisplayName,
  rangeStart,
  rangeWindow,
  reasoningShare,
  tokenSegments,
  toolSuccessRate,
} from './usageStatsModel';

const local = (year: number, month: number, day: number, hour = 0) => new Date(year, month - 1, day, hour).getTime();

describe('rangeStart', () => {
  test('starts at local midnight and counts today as the first day', () => {
    const now = new Date(2026, 8, 23, 15, 30);
    expect(rangeStart('1d', now)).toBe(local(2026, 9, 23));
    expect(rangeStart('7d', now)).toBe(local(2026, 9, 17));
    expect(rangeStart('30d', now)).toBe(local(2026, 8, 25));
    expect(rangeStart('all', now)).toBeUndefined();
  });
});

describe('rangeWindow', () => {
  test('leaves a preset open-ended so the read ends at its own time', () => {
    const now = new Date(2026, 8, 23, 15, 30);
    expect(rangeWindow('7d', now)).toEqual({ from: local(2026, 9, 17) });
    expect(rangeWindow('all', now)).toEqual({ from: undefined });
  });

  test('runs a custom range from local midnight of its first day to local midnight after its last', () => {
    const now = new Date(2026, 8, 23, 15, 30);
    expect(rangeWindow({ start: '2026-03-02', end: '2026-03-15' }, now)).toEqual({ from: local(2026, 3, 2), to: local(2026, 3, 16) });
    expect(rangeWindow({ start: '2026-03-05', end: '2026-03-05' }, now)).toEqual({ from: local(2026, 3, 5), to: local(2026, 3, 6) });
    expect(rangeWindow({ start: '2026-12-31', end: '2026-12-31' }, now)).toEqual({ from: local(2026, 12, 31), to: local(2027, 1, 1) });
  });

  test('accepts a custom range only when it ends on or after its first day', () => {
    expect(isValidCustomRange({ start: '2026-03-02', end: '2026-03-15' })).toBe(true);
    expect(isValidCustomRange({ start: '2026-03-05', end: '2026-03-05' })).toBe(true);
    expect(isValidCustomRange({ start: '2026-03-15', end: '2026-03-02' })).toBe(false);
    expect(isValidCustomRange({ start: '', end: '2026-03-02' })).toBe(false);
  });
});

describe('buildActivitySeries', () => {
  test('fills inactive days with zero bars across the whole range', () => {
    const series = buildActivitySeries({
      range: { from: local(2026, 9, 1), to: local(2026, 9, 4, 12) },
      activity: [{ date: '2026-09-02', steps: 5 }, { date: '2026-09-04', steps: 2 }],
    });
    expect(series.unit).toBe('day');
    expect(series.bars.map((bar) => [bar.start, bar.steps])).toEqual([
      ['2026-09-01', 0],
      ['2026-09-02', 5],
      ['2026-09-03', 0],
      ['2026-09-04', 2],
    ]);
    expect(series.max).toBe(5);
  });

  test('treats the range end as exclusive', () => {
    const series = buildActivitySeries({ range: { from: local(2026, 9, 1), to: local(2026, 9, 3) }, activity: [] });
    expect(series.bars.map((bar) => bar.start)).toEqual(['2026-09-01', '2026-09-02']);
  });

  test('groups long ranges into weeks without losing steps', () => {
    const series = buildActivitySeries({
      range: { from: local(2026, 1, 1), to: local(2026, 9, 1) },
      activity: [{ date: '2026-01-01', steps: 3 }, { date: '2026-01-07', steps: 4 }, { date: '2026-08-31', steps: 1 }],
    });
    expect(series.unit).toBe('week');
    expect(series.bars[0]).toEqual({
      start: '2026-01-01',
      end: '2026-01-07',
      from: local(2026, 1, 1),
      to: local(2026, 1, 8),
      steps: 7,
    });
    expect(series.bars.reduce((sum, bar) => sum + bar.steps, 0)).toBe(8);
    expect(series.bars[series.bars.length - 1].end).toBe('2026-08-31');
  });

  test('bounds every bar by local midnights, so token reads match the chart', () => {
    const series = buildActivitySeries({
      range: { from: local(2026, 9, 1), to: local(2026, 9, 3) },
      activity: [],
    });
    expect(series.bars.map((bar) => [bar.from, bar.to])).toEqual([
      [local(2026, 9, 1), local(2026, 9, 2)],
      [local(2026, 9, 2), local(2026, 9, 3)],
    ]);
  });

  test('ends the last bar where the report ends, so tokens after the read are not counted', () => {
    const series = buildActivitySeries({
      range: { from: local(2026, 9, 1), to: local(2026, 9, 3, 12) },
      activity: [],
    });
    expect(series.bars.map((bar) => [bar.from, bar.to])).toEqual([
      [local(2026, 9, 1), local(2026, 9, 2)],
      [local(2026, 9, 2), local(2026, 9, 3)],
      [local(2026, 9, 3), local(2026, 9, 3, 12)],
    ]);
  });

  test('leaves no gap between bars when DST skips midnight', () => {
    const previousZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    process.env.TZ = 'America/Santiago';
    try {
      // Chile moves 00:00 to 01:00 on 2026-09-06, so that day starts at 01:00.
      expect(new Date(2026, 8, 6).getHours()).toBe(1);
      const series = buildActivitySeries({
        range: { from: new Date(2026, 8, 5).getTime(), to: new Date(2026, 8, 8).getTime() },
        activity: [],
      });
      expect(series.bars.map((bar) => bar.start)).toEqual(['2026-09-05', '2026-09-06', '2026-09-07']);
      for (let index = 1; index < series.bars.length; index += 1) {
        expect(series.bars[index].from).toBe(series.bars[index - 1].to);
      }
      expect(series.bars[2].from).toBe(new Date(2026, 8, 7, 0).getTime());
      expect(new Date(series.bars[2].from).getHours()).toBe(0);
    } finally {
      process.env.TZ = previousZone;
    }
  });

  test('skips a calendar date the zone never had and still ends on the last real day', () => {
    const previousZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    process.env.TZ = 'Pacific/Apia';
    try {
      expect(new Date(2011, 11, 30).getTime()).toBe(new Date(2011, 11, 31).getTime());
      const series = buildActivitySeries({
        range: { from: new Date(2011, 11, 29).getTime(), to: new Date(2012, 0, 1).getTime() },
        activity: [{ date: '2011-12-31', steps: 4 }],
      });
      expect(series.bars.map((bar) => [bar.start, bar.steps])).toEqual([['2011-12-29', 0], ['2011-12-31', 4]]);
      expect(series.bars.map((bar) => [bar.from, bar.to])).toEqual([
        [new Date(2011, 11, 29).getTime(), new Date(2011, 11, 31).getTime()],
        [new Date(2011, 11, 31).getTime(), new Date(2012, 0, 1).getTime()],
      ]);
    } finally {
      process.env.TZ = previousZone;
    }
  });
});

describe('activityAxisScale', () => {
  test('rounds step counts to integer ticks with headroom for the tallest bar', () => {
    expect(activityAxisScale(68, true)).toEqual({ top: 80, ticks: [80, 60, 40, 20, 0] });
    expect(activityAxisScale(1, true)).toEqual({ top: 1, ticks: [1, 0] });
    expect(activityAxisScale(0, true)).toEqual({ top: 1, ticks: [1, 0] });
  });

  test('uses compact magnitude for token totals', () => {
    expect(activityAxisScale(439_000_000, false)).toEqual({
      top: 500_000_000,
      ticks: [500_000_000, 400_000_000, 300_000_000, 200_000_000, 100_000_000, 0],
    });
    expect(activityAxisScale(9_200_000, false)).toEqual({
      top: 10_000_000,
      ticks: [10_000_000, 8_000_000, 6_000_000, 4_000_000, 2_000_000, 0],
    });
  });
});

test('a report with no prompts and no steps is empty', () => {
  expect(isEmptyReport({ prompts: 0, steps: 0 })).toBe(true);
  expect(isEmptyReport({ prompts: 1, steps: 0 })).toBe(false);
});

test('a project reads as its label, else its folder name', () => {
  expect(projectDisplayName({ label: ' Chamber ', path: '/code/openchamber' })).toBe('Chamber');
  expect(projectDisplayName({ path: '/code/openchamber/' })).toBe('openchamber');
  expect(projectDisplayName({ label: '', path: 'C:\\code\\app' })).toBe('app');
});

test('same local day compares calendar dates, not 24 hours', () => {
  expect(isSameLocalDay(local(2026, 9, 23, 0), local(2026, 9, 23, 23))).toBe(true);
  expect(isSameLocalDay(local(2026, 9, 22, 23), local(2026, 9, 23, 0))).toBe(false);
});

describe('cacheHitRate', () => {
  test('reads over everything that could have been a miss', () => {
    expect(cacheHitRate({ input: 10, cacheRead: 30, cacheWrite: 10 })).toEqual(0.6);
    expect(cacheHitRate({ input: 0, cacheRead: 0, cacheWrite: 0 })).toBeNull();
    expect(cacheHitRate({ input: 5, cacheRead: 0, cacheWrite: 0 })).toBe(0);
  });
});

describe('averagePer', () => {
  test('divides only when there is something to divide by', () => {
    expect(averagePer(10, 4)).toEqual(2.5);
    expect(averagePer(10, 0)).toBeNull();
  });
});

describe('toolSuccessRate', () => {
  test('succeeded over completed calls, unfinished excluded', () => {
    expect(toolSuccessRate({ succeeded: 3, failed: 1 })).toEqual(0.75);
    expect(toolSuccessRate({ succeeded: 0, failed: 0 })).toBeNull();
  });
});

describe('costPerMillionTokens', () => {
  test('scales spend to a million tokens', () => {
    expect(costPerMillionTokens(2, 1_000_000)).toEqual(2);
    expect(costPerMillionTokens(1, 250_000)).toEqual(4);
    expect(costPerMillionTokens(3, 0)).toBeNull();
  });
});

describe('reasoningShare', () => {
  test('reasoning over everything the model produced', () => {
    expect(reasoningShare({ output: 30, reasoning: 10 })).toEqual(0.25);
    expect(reasoningShare({ output: 0, reasoning: 5 })).toEqual(1);
    expect(reasoningShare({ output: 0, reasoning: 0 })).toBeNull();
  });
});

describe('tokenSegments', () => {
  test('fixed order with reasoning folded into output, zeros kept for the legend', () => {
    const segments = tokenSegments({ input: 10, output: 2, reasoning: 3, cacheRead: 30, cacheWrite: 5, total: 50 });
    expect(segments).toEqual([
      { key: 'input', value: 10 },
      { key: 'output', value: 5 },
      { key: 'cacheRead', value: 30 },
      { key: 'cacheWrite', value: 5 },
    ]);
    expect(tokenSegments({ input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 0 }).map((segment) => segment.key)).toEqual([
      'input',
      'output',
      'cacheRead',
      'cacheWrite',
    ]);
  });
});
