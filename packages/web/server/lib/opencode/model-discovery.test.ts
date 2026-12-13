import { describe, expect, it } from 'vitest';

import { modelDiscoveryInternals } from './model-discovery.js';

const { normalizeProviderResponse } = modelDiscoveryInternals;

describe('provider model discovery: gateway limit fields', () => {
  it('reads OpenAI-compatible context_length and max_completion_tokens', () => {
    const [model] = normalizeProviderResponse({
      data: [{
        id: 'Ollasurf-vision',
        context_length: 1_000_000,
        max_completion_tokens: 131_072,
      }],
    });

    expect(model?.limit?.context).toBe(1_000_000);
    expect(model?.limit?.output).toBe(131_072);
  });

  it('keeps existing field names working', () => {
    const [model] = normalizeProviderResponse({ data: [{ id: 'm', limit: { context: 200_000, output: 32_000 } }] });
    expect(model?.limit).toEqual({ context: 200_000, output: 32_000 });
  });
});

describe('provider model discovery: display names', () => {
  const namesOf = (...models: unknown[]) => Object.fromEntries(
    normalizeProviderResponse({ data: models }).map((model) => [model.id, model.name]),
  );

  it('prefers name, then display_name or displayName, then the id', () => {
    expect(namesOf(
      { id: 'both', name: 'Name', display_name: 'Display name' },
      { id: 'anthropic', display_name: 'Gemini 4 Hydrogen', type: 'model' },
      { id: 'camel', displayName: 'Camel name' },
      { id: 'blank', name: ' ', display_name: ' ' },
      { id: 'number', display_name: 7 },
      { id: 'blank-name', name: '  ', display_name: 'From display_name' },
      { id: 'number-name', name: 42, display_name: 'Numeric name ignored' },
      { id: 'both-display', display_name: 'Snake', displayName: 'Camel' },
      { id: 'blank-snake', display_name: ' ', displayName: 'Camel fallback' },
    )).toEqual({
      both: 'Name',
      anthropic: 'Gemini 4 Hydrogen',
      camel: 'Camel name',
      blank: 'blank',
      number: 'number',
      'blank-name': 'From display_name',
      'number-name': 'Numeric name ignored',
      'both-display': 'Snake',
      'blank-snake': 'Camel fallback',
    });
  });
});

// A gateway that bills its own models publishes prices on `/models` in USD per
// million tokens. Input and output alone are a usable price; the cache spellings
// a gateway may choose all land in the same two fields.
describe('provider model discovery: gateway prices', () => {
  const costsOf = (...models: unknown[]) => Object.fromEntries(
    normalizeProviderResponse({ data: models }).map((model) => [model.id, model.cost]),
  );

  it('reads a declared price in either cache spelling', () => {
    expect(costsOf(
      { id: 'camel', cost: { input: 0.15, output: 0.47, cacheRead: 0.016, cacheWrite: 0.2 } },
      { id: 'snake', cost: { input: 1, output: 2, cache_read: 0.1, cache_write: 0.3 } },
      { id: 'nested', cost: { input: 1, output: 2, cache: { read: 0.1, write: 0.3 } } },
    )).toEqual({
      camel: { input: 0.15, output: 0.47, cache: { read: 0.016, write: 0.2 } },
      snake: { input: 1, output: 2, cache: { read: 0.1, write: 0.3 } },
      nested: { input: 1, output: 2, cache: { read: 0.1, write: 0.3 } },
    });
  });

  it('keeps input and output without a cache price the gateway never declared', () => {
    expect(costsOf(
      { id: 'free', cost: { input: 0, output: 0 } },
      { id: 'one-cache-price', cost: { input: 3, output: 15, cache: { read: 0.3 } } },
    )).toEqual({
      free: { input: 0, output: 0 },
      'one-cache-price': { input: 3, output: 15, cache: { read: 0.3 } },
    });
  });

  it('drops only a price OpenCode cannot read, never the model', () => {
    expect(costsOf(
      { id: 'string-price', cost: { input: '0.15', output: 0.47 } },
      { id: 'null-input', cost: { input: null, output: 0.47 } },
      { id: 'missing-output', cost: { input: 1 } },
      { id: 'negative-output', cost: { input: 1, output: -2 } },
      { id: 'tiered-list', cost: [{ input: 1, output: 2 }] },
      { id: 'tier-entry', cost: { input: 1, output: 2, tier: { type: 'context', size: 200_000 } } },
    )).toEqual({
      'string-price': undefined,
      'null-input': undefined,
      'missing-output': undefined,
      'negative-output': undefined,
      'tiered-list': undefined,
      'tier-entry': undefined,
    });
    // A cache price the gateway sent but got wrong makes the whole price unusable.
    expect(costsOf(
      { id: 'unusable-cache', cost: { input: 1, output: 2, cacheWrite: -1 } },
      { id: 'unusable-nested-cache', cost: { input: 1, output: 2, cache: { read: -1, write: 0.3 } } },
    )).toEqual({ 'unusable-cache': undefined, 'unusable-nested-cache': undefined });
  });

  it('leaves a model that declares no price untouched', () => {
    const models = normalizeProviderResponse({ data: [{ id: 'plain' }, { id: 'null-cost', cost: null }] });
    expect(models.map((model) => 'cost' in model)).toEqual([false, false]);
  });
});
