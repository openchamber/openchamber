import { describe, expect, test } from 'bun:test';
import { parseClassifierTestResult, routingStateSchema } from './routingApi';

const base = {
  available: true,
  autoReady: false,
  jevAvailable: true,
  tokenPresent: false,
  jevSource: 'zen-free',
  config: null,
  builtins: [],
};

const legacySources = [
  { id: 'zen-promo', usable: true },
  { id: 'zen-key', usable: false },
  { id: 'typesafe', usable: false },
];

describe('routingStateSchema', () => {
  test('prefers the full classification over the legacy classifier view', () => {
    const state = routingStateSchema.parse({
      ...base,
      classifier: null,
      classification: {
        selected: 'openrouter',
        effective: 'openrouter',
        sources: [...legacySources, { id: 'openrouter', usable: true }, { id: 'vercel', usable: false }],
      },
    });
    expect(state.classifier?.effective).toBe('openrouter');
    expect(state.classifier?.sources.map((source) => source.id)).toEqual(['zen-promo', 'zen-key', 'typesafe', 'openrouter', 'vercel']);
  });

  test('lists the Gemini source with its saved-key flag, which older servers leave out', () => {
    const state = routingStateSchema.parse({
      ...base,
      geminiKeyPresent: true,
      classification: { selected: 'gemini', effective: 'gemini', sources: [...legacySources, { id: 'gemini', usable: true }] },
    });
    expect(state.classifier?.effective).toBe('gemini');
    expect(state.classifier?.sources.map((source) => source.id)).toContain('gemini');
    expect(state.geminiKeyPresent).toBe(true);
    expect(routingStateSchema.parse(base).geminiKeyPresent).toBe(false);
    expect(parseClassifierTestResult({ ok: true, source: 'gemini', model: 'gemini-decision-1', ms: 160 })).toMatchObject({ source: 'gemini' });
  });

  test('preserves the explicit OpenAI choice and separates credential status from the effective provider', () => {
    const classification = {
      selected: 'openai-decisions',
      effective: 'typesafe',
      sources: [...legacySources, { id: 'openai-decisions', usable: false }],
    };
    const state = routingStateSchema.parse({
      ...base, classification, autoReady: true, safetyNetAvailable: false, openaiDecisionsStatus: 'credential_unavailable',
    });
    expect(state.classifier).toEqual(classification);
    expect(state).toMatchObject({ autoReady: true, jevAvailable: true, safetyNetAvailable: false });
    expect(state.openaiDecisionsStatus).toBe('credential_unavailable');
    for (const status of ['api_key_required', 'ready']) {
      expect(routingStateSchema.parse({ ...base, classification, openaiDecisionsStatus: status }).openaiDecisionsStatus).toBe(status);
    }
    expect(routingStateSchema.parse({ ...base, classification }).openaiDecisionsStatus).toBeUndefined();
    expect(routingStateSchema.parse({ ...base, classification }).safetyNetAvailable).toBe(false);
    expect(routingStateSchema.parse({ ...base, classification, openaiDecisionsStatus: 'future' }).classifier).toEqual(classification);
  });

  test('reads a v2.0.2 server, which sends only the classifier view', () => {
    const state = routingStateSchema.parse({ ...base, classifier: { selected: 'zen-promo', effective: 'zen-promo', sources: legacySources } });
    expect(state.classifier?.selected).toBe('zen-promo');
    expect(state.classifier?.sources).toHaveLength(3);
    expect(state.safetyNetAvailable).toBe(true);
  });

  test('a source this build does not know neither fails the state nor shows up', () => {
    const state = routingStateSchema.parse({
      ...base,
      classification: {
        selected: 'cloudflare',
        effective: 'zen-promo',
        sources: [...legacySources, { id: 'cloudflare', usable: true }],
      },
    });
    expect(state.classifier?.selected).toBeNull();
    expect(state.classifier?.effective).toBe('zen-promo');
    expect(state.classifier?.sources.map((source) => source.id)).toEqual(['zen-promo', 'zen-key', 'typesafe']);
  });

  test('reads Off and enterprise mode, and a server that sends no enterprise flag as not enterprise', () => {
    const off = { selected: 'off', effective: null, sources: [{ id: 'off', usable: true }, ...legacySources] };
    const locked = routingStateSchema.parse({ ...base, jevAvailable: false, enterpriseMode: true, classification: off });
    expect(locked.enterpriseMode).toBe(true);
    expect(locked.classifier?.selected).toBe('off');
    expect(routingStateSchema.parse({ ...base, classification: off }).enterpriseMode).toBe(false);
  });

  test('reads a custom endpoint pick and its description, and a server without one as none', () => {
    const state = routingStateSchema.parse({
      ...base,
      customEndpoint: { url: 'https://jev.example.com/v1/systemone', model: 'jev-latest', keyPresent: true },
      classification: { selected: 'custom', effective: 'custom', sources: [...legacySources, { id: 'custom', usable: true }] },
    });
    expect(state.classifier?.effective).toBe('custom');
    expect(state.classifier?.sources.at(-1)).toEqual({ id: 'custom', usable: true });
    // A server from before the environment pin sends no `pinned`: editable.
    expect(state.customEndpoint).toEqual({ url: 'https://jev.example.com/v1/systemone', model: 'jev-latest', keyPresent: true, pinned: false });
    expect(routingStateSchema.parse(base).customEndpoint).toBeNull();
  });
});

// Every shape the server's testClassifier answers with must parse here.
describe('classifier test result', () => {
  test('parses success and each failure the server reports', () => {
    const answers = [
      { ok: true, source: 'typesafe', model: 'jev-latest', ms: 120 },
      { ok: false, reason: 'unavailable' },
      { ok: false, reason: 'http', status: 401, source: 'custom', model: 'm' },
      { ok: false, reason: 'timeout', source: 'zen-promo', model: 'm' },
      { ok: false, reason: 'unparsable', source: 'openrouter', model: 'm' },
      { ok: false, reason: 'network', message: 'ECONNREFUSED', source: 'vercel', model: 'm' },
      { ok: true, source: 'openai-decisions', model: 'example-model', ms: 100 },
      { ok: false, reason: 'http', status: 401, source: 'openai-decisions', model: 'example-model' },
    ];
    for (const answer of answers) {
      expect(parseClassifierTestResult(answer)).toEqual(answer);
    }
  });
});
