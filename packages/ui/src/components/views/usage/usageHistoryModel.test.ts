import { describe, expect, test } from 'bun:test';

import {
  buildHistorySeries,
  createPriceLookup,
  groupHistory,
  historyDayRange,
  historyTotals,
  OTHER_GROUP,
  UNATTRIBUTED_GROUP,
  type PriceLookup,
} from './usageHistoryModel';
import type { UsageHistoryDay, UsageHistoryModel } from './usageHistoryStore';

const model = (providerID: string, modelID: string, cost: number, input = 1_000_000, output = 0): UsageHistoryModel => ({
  providerID,
  modelID,
  variant: null,
  steps: 1,
  tokens: { input, output, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
  cost,
});

const NO_TOKENS = { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 };

const day = (date: string, project: string, models: UsageHistoryModel[], prompts = 1, unattributed = { tokens: NO_TOKENS, cost: 0 }): UsageHistoryDay => ({
  date, project, sessions: 1, subagents: 0, prompts, steps: models.length, models, unattributed,
});

const prices: PriceLookup = (_provider, modelID) => (modelID === 'gpt-5' ? { input: 2, output: 8, cacheRead: 0, cacheWrite: 0 } : null);

describe('usage history model', () => {
  test('prices usage the provider charged nothing for at API prices, and keeps unknown prices apart', () => {
    const days = [
      day('2026-11-03', 'p1', [model('anthropic', 'sonnet', 3), model('openai', 'gpt-5', 0, 1_000_000, 500_000)]),
      day('2026-11-04', 'p2', [model('copilot', 'mystery', 0)]),
    ];
    const groups = groupHistory(days, 'provider', prices);
    expect(groups.map((group) => [group.key, group.cost, group.estimate, group.unpriced])).toEqual([
      ['openai', 0, 6, 0],
      ['anthropic', 3, 0, 0],
      ['copilot', 0, 0, 1_000_000],
    ]);
    expect(historyTotals(days, prices)).toEqual({ cost: 3, estimate: 6, tokens: 3_500_000, prompts: 2 });
    expect(groupHistory(days, 'project', prices).map((group) => group.key)).toEqual(['p1', 'p2']);
  });

  test('shows usage outside any model as its own group, counted in the project it happened in', () => {
    const days = [day('2026-11-03', 'p1', [model('anthropic', 'sonnet', 3)], 1, { tokens: { ...NO_TOKENS, input: 500 }, cost: 0.2 })];
    expect(groupHistory(days, 'model', prices).map((group) => [group.key, group.cost, group.tokens])).toEqual([
      ['anthropic/sonnet', 3, 1_000_000],
      [UNATTRIBUTED_GROUP, 0.2, 500],
    ]);
    expect(groupHistory(days, 'project', prices).map((group) => [group.key, group.cost])).toEqual([['p1', 3.2]]);
  });

  test('draws every day of the range, empty ones included, and folds the rest of the groups into Other', () => {
    const days = [
      day('2026-11-01', 'p1', [model('a', 'm1', 5), model('b', 'm2', 1)]),
      day('2026-11-03', 'p1', [model('a', 'm1', 2)]),
    ];
    const series = buildHistorySeries(days, { start: '2026-11-01', end: '2026-11-04' }, 'provider', ['a'], 'spend', prices);
    expect(series.unit).toBe('day');
    expect(series.bars.map((bar) => [bar.start, bar.total])).toEqual([
      ['2026-11-01', 6], ['2026-11-02', 0], ['2026-11-03', 2], ['2026-11-04', 0],
    ]);
    expect(series.bars[0].segments).toEqual([{ key: 'a', value: 5 }, { key: OTHER_GROUP, value: 1 }]);
  });

  test('groups long ranges into weeks', () => {
    const series = buildHistorySeries([], { start: '2026-01-01', end: '2026-12-31' }, 'model', [], 'tokens', prices);
    expect(series.unit).toBe('week');
    expect(series.bars[0]).toMatchObject({ start: '2026-01-01', end: '2026-01-07' });
  });

  test('starts an all-time range at the first saved day', () => {
    const now = new Date(2026, 10, 5, 12);
    expect(historyDayRange('all', '2026-10-01', now)).toEqual({ start: '2026-10-01', end: '2026-11-05' });
    expect(historyDayRange('all', null, now)).toBeNull();
    expect(historyDayRange('7d', null, now)).toEqual({ start: '2026-10-30', end: '2026-11-05' });
  });

  test('takes the provider price first, else a price every catalog entry of the model agrees on', () => {
    const catalog = new Map([
      ['openai/gpt-5', { cost: { input: 1.25, output: 10 } }],
      ['azure/gpt-5', { cost: { input: 1.25, output: 10 } }],
      ['a/split', { cost: { input: 1, output: 2 } }],
      ['b/split', { cost: { input: 3, output: 4 } }],
    ]);
    const lookup = createPriceLookup((provider) => (provider === 'own' ? { input: 9, output: 9 } : undefined), catalog);
    expect(lookup('own', 'gpt-5')?.input).toBe(9);
    expect(lookup('github-copilot', 'gpt-5')).toEqual({ input: 1.25, output: 10, cacheRead: 0, cacheWrite: 0 });
    expect(lookup('somewhere', 'split')).toBeNull();
  });

  test('does not fall back to hosted catalog prices for local providers', () => {
    const catalog = new Map([
      ['openrouter/qwen/qwen3.5-4b', { cost: { input: 0.5, output: 1.5 } }],
      ['openai/gpt-5', { cost: { input: 1.25, output: 10 } }],
    ]);
    const lookup = createPriceLookup(() => ({ input: 0, output: 0 }), catalog);
    expect(lookup('lmstudio', 'qwen/qwen3.5-4b')).toBeNull();
    expect(lookup('ollama', 'gpt-5')).toBeNull();
    expect(lookup('LM-Studio', 'qwen/qwen3.5-4b')).toBeNull();
    expect(lookup('llama.cpp', 'qwen/qwen3.5-4b')).toBeNull();
    expect(createPriceLookup(() => ({ input: 2, output: 3 }), catalog)('ollama', 'gpt-5')?.input).toBe(2);
    expect(lookup('github-copilot', 'gpt-5')).toEqual({ input: 1.25, output: 10, cacheRead: 0, cacheWrite: 0 });

    const days = [day('2026-12-22', 'p1', [model('lmstudio', 'qwen/qwen3.5-4b', 0, 1_000_000, 0)])];
    expect(groupHistory(days, 'provider', lookup).map((g) => [g.key, g.cost, g.estimate, g.unpriced])).toEqual([
      ['lmstudio', 0, 0, 1_000_000],
    ]);
  });
});
