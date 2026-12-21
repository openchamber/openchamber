import { expect, test } from 'bun:test';
import type { UsageLimitRow } from '@/components/usage/usageGroups';
import type { UsageLimitReset, UsageWindow } from '@/types';
import { placeLimitResets } from './limitResetPlacement';

const window = (usedPercent: number | null): UsageWindow => ({
  usedPercent, remainingPercent: usedPercent === null ? null : 100 - usedPercent, windowSeconds: null,
  resetAfterSeconds: null, resetAt: null, resetAtFormatted: null, resetAfterFormatted: null,
});
const row = (key: string, usedPercent: number | null = 10, subtitle?: string): UsageLimitRow => ({ key, label: key, subtitle, window: window(usedPercent) });
const reset = (kind: UsageLimitReset['kind'], model?: string): UsageLimitReset => ({ kind, model, count: 1, expiresAt: null });
const placed = (rows: UsageLimitRow[], resets: UsageLimitReset[]) => {
  const { byRow, unplaced } = placeLimitResets(rows, resets);
  return { byRow: Object.fromEntries([...byRow].map(([key, list]) => [key, list.map((entry) => entry.model ?? entry.kind)])), unplaced: unplaced.length };
};

test('each reset sits on the limit it refills', () => {
  const claude = [row('window-5h'), row('window-7d'), row('model-Fable-7d', 10, 'Fable')];
  expect(placed(claude, [reset('session'), reset('weekly'), reset('model', 'Fable')])).toEqual({
    byRow: { 'window-5h': ['session'], 'window-7d': ['weekly'], 'model-Fable-7d': ['Fable'] },
    unplaced: 0,
  });
});

test('a reset with no row of its own lands on the first percentage row, and only a provider with no rows leaves it unplaced', () => {
  const codex = [row('window-credits_balance', null), row('window-weekly')];
  expect(placed(codex, [reset('general'), reset('model', 'Hidden')])).toEqual({ byRow: { 'window-weekly': ['general', 'Hidden'] }, unplaced: 0 });
  expect(placed([row('window-credits', null)], [reset('general')])).toEqual({ byRow: { 'window-credits': ['general'] }, unplaced: 0 });
  expect(placed([], [reset('weekly')])).toEqual({ byRow: {}, unplaced: 1 });
});
