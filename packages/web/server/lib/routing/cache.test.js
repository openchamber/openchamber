import { describe, expect, it } from 'vitest';
import { PROMPT_CACHE_TTL_MS, cacheGateHolds, highestCategoryForModel, modelTier, warmWindowMs } from './cache.js';

describe('routing warm window', () => {
  it('accepts entries without info and keeps the last warming value', () => {
    expect(warmWindowMs([{ path: '/repo' }])).toBe(PROMPT_CACHE_TTL_MS);
    expect(warmWindowMs([{ info: { warming: true } }, { path: '/repo' }]))
      .toBe(30 * 60_000 + PROMPT_CACHE_TTL_MS);
  });

  it('treats a malformed response as a cold cache', () => {
    expect(warmWindowMs([{ info: { warming: true } }, { info: { warming: 'yes' } }]))
      .toBe(PROMPT_CACHE_TTL_MS);
  });

  it('ignores absent warming fields after the last explicit value', () => {
    expect(warmWindowMs([{ info: { warming: true } }, { info: null }, {}]))
      .toBe(30 * 60_000 + PROMPT_CACHE_TTL_MS);
  });

  it('keeps the default duration for inherited dictionary names and unknown units', () => {
    for (const duration of ['1 constructor', '1 toString', '1 unknown']) {
      expect(warmWindowMs([{ info: { warming: { duration } } }]))
        .toBe(30 * 60_000 + PROMPT_CACHE_TTL_MS);
    }
  });

  it('parses each supported duration scale', () => {
    for (const [duration, ms] of [['1 millis', 1], ['2 seconds', 2000], ['1.5 minutes', 90_000], ['2 hours', 7_200_000]]) {
      expect(warmWindowMs([{ info: { warming: { duration } } }])).toBe(ms + PROMPT_CACHE_TTL_MS);
    }
  });
});

describe('the cache gate tier ladder', () => {
  const fallback = { model: { providerID: 'anthropic', modelID: 'claude-sonnet-5' }, variant: 'medium' };
  const category = (id, model = null) => ({ id, builtin: true, enabled: true, name: id, description: id, model, variant: null, agent: null });
  const categories = [
    category('trivial'),
    category('research', { providerID: 'deepseek', modelID: 'flash' }),
    category('implement', { providerID: 'qwen', modelID: 'max' }),
    category('hard', { providerID: 'qwen', modelID: 'max' }),
  ];
  const tier = (model) => modelTier({ categories, fallback, model });

  it('ranks a model by the highest built-in category running on it', () => {
    expect(tier({ providerID: 'qwen', modelID: 'max' })).toBe(3);
    expect(tier({ providerID: 'deepseek', modelID: 'flash' })).toBe(1);
    // A category without its own model runs on the fallback model.
    expect(tier(fallback.model)).toBe(0);
    expect(tier({ providerID: 'misc', modelID: 'mystery' })).toBeNull();
  });

  it('names the highest category for the model, and none for an unknown one', () => {
    expect(highestCategoryForModel({ categories, fallback, model: { providerID: 'qwen', modelID: 'max' } })?.id).toBe('hard');
    expect(highestCategoryForModel({ categories, fallback, model: { providerID: 'misc', modelID: 'mystery' } })).toBeNull();
  });

  it('holds only a move down between known tiers', () => {
    const max = { providerID: 'qwen', modelID: 'max' };
    const flash = { providerID: 'deepseek', modelID: 'flash' };
    const mystery = { providerID: 'misc', modelID: 'mystery' };
    const gate = (selected, current) => cacheGateHolds({ categories, fallback, selected, current });
    expect(gate(flash, max)).toBe(true);
    expect(gate(max, flash)).toBe(false);
    expect(gate(max, max)).toBe(false);
    expect(gate(mystery, max)).toBe(false);
    expect(gate(flash, mystery)).toBe(false);
  });
});
