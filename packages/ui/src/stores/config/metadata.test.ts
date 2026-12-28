import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { selectClientModels } from '../../../../web/server/lib/opencode/models-metadata';
import type { ModelMetadata } from '@/types';
import type { ProviderModel, ProviderWithModelList } from './types';

await import('../useConfigStore');
const { ensureModelsMetadataFetch, resetModelsMetadataRequest, resolveModelMetadata } = await import('./metadata');

const catalog = {
  anthropic: { id: 'anthropic', models: {
    'claude-opus': { id: 'claude-opus', name: 'Claude Opus', cost: { input: 5, output: 25 }, knowledge: '2026-01', release_date: '2026-02-01' },
    'claude-haiku': { id: 'claude-haiku', name: 'Claude Haiku', release_date: '2026-03-01' },
  } },
  openai: { id: 'openai', models: { 'gpt-5': { id: 'gpt-5', name: 'GPT-5', knowledge: '2025-10' } } },
  gateway: { id: 'gateway', models: {
    'claude-opus': { id: 'claude-opus', name: 'Opus by gateway', knowledge: '2025-12' },
    'only-here': { id: 'only-here', name: 'Only here', knowledge: '2024-01', last_updated: '2024-02-02' },
  } },
};

// SAFETY: the catalogue code reads only the fields set here.
const model = (providerID: string, id: string, modelID = id) => ({
  id, providerID, modelID, type: 'chat', name: id, status: 'active', enabled: true, cost: [], variants: [],
  capabilities: { tools: true, input: ['text'], output: ['text'] }, limit: { context: 0, output: 0 }, time: { released: 0 },
} as ProviderModel);
const provider = (id: string, models: ProviderModel[], canonical?: string) => {
  // SAFETY: the catalogue code reads only the id, the models and the canonical provider.
  const entry = { id, name: id, models } as ProviderWithModelList;
  if (canonical) entry.canonical = canonical;
  return entry;
};

const originalFetch = globalThis.fetch;
let requests: string[] = [];
let answer: (url: URL) => Response;

const partialServer = (url: URL): Response => {
  const selection = { providers: url.searchParams.getAll('provider'), models: url.searchParams.getAll('model') };
  return Response.json(selection.providers.length + selection.models.length > 0 ? selectClientModels(catalog, selection) : catalog);
};

const load = async (providers: ProviderWithModelList[]) => {
  let current = new Map<string, ModelMetadata>();
  const ensure = () => ensureModelsMetadataFetch(() => current, () => providers, (next) => { current = next; });
  ensure();
  return { current: () => current, ensure };
};

const settled = async () => {
  for (let quiet = 0, seen = -1; quiet < 20;) {
    await new Promise<void>((resolve) => { setImmediate(resolve); });
    quiet = seen === requests.length ? quiet + 1 : 0;
    seen = requests.length;
  }
};

beforeEach(() => {
  requests = [];
  answer = partialServer;
  // SAFETY: the code under test calls fetch and never its static members.
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    requests.push(`${url.pathname}${url.search}`);
    return answer(url);
  }) as typeof fetch;
  resetModelsMetadataRequest();
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  resetModelsMetadataRequest();
});

const configured = [
  provider('anthropic', [model('anthropic', 'claude-opus'), model('anthropic', 'claude-new')]),
  provider('claude-agent', [model('claude-agent', 'opus', 'claude-opus'), model('claude-agent', 'solo', 'only-here')]),
  provider('hosted', [model('hosted', 'x', 'claude-opus')], 'gateway'),
];
const lookups: [string, string][] = [
  ['anthropic', 'claude-opus'], ['Anthropic', 'claude-haiku'], ['anthropic', 'claude-new'], ['anthropic', 'gone'],
  ['claude-agent', 'opus'], ['claude-agent', 'solo'], ['hosted', 'x'],
];

describe('models catalogue', () => {
  test('asks for the configured part and answers every lookup as the whole catalogue does', async () => {
    const partial = await load(configured);
    await settled();
    expect(requests).toEqual([
      '/api/openchamber/models-metadata?provider=anthropic&provider=claude-agent&provider=hosted',
      '/api/openchamber/models-metadata?model=claude-new&model=claude-opus&model=only-here',
    ]);
    resetModelsMetadataRequest();
    answer = () => Response.json(catalog);
    const whole = await load(configured);
    await settled();
    expect(whole.current().size).toBe(5);
    expect(partial.current().has('openai/gpt-5')).toBe(false);
    for (const [providerId, modelId] of lookups) {
      expect(resolveModelMetadata(partial.current(), configured, providerId, modelId)).toEqual(resolveModelMetadata(whole.current(), configured, providerId, modelId));
    }
  });

  test('a provider only history knows brings the whole catalogue, once', async () => {
    const metadata = await load(configured);
    await settled();
    requests = [];
    expect(resolveModelMetadata(metadata.current(), configured, 'openai', 'gpt-5')).toBeUndefined();
    expect(resolveModelMetadata(metadata.current(), configured, 'openai', 'gpt-5')).toBeUndefined();
    await settled();
    expect(requests).toEqual(['/api/openchamber/models-metadata']);
    expect(resolveModelMetadata(metadata.current(), configured, 'openai', 'gpt-5')?.name).toBe('GPT-5');
    resolveModelMetadata(metadata.current(), configured, 'unknown', 'gpt-5');
    metadata.ensure();
    await settled();
    expect(requests).toHaveLength(1);
  });

  test('a provider added later adds only its own part', async () => {
    const providers = [...configured];
    const metadata = await load(providers);
    await settled();
    requests = [];
    providers.push(provider('openai', [model('openai', 'gpt-5')]));
    metadata.ensure();
    await settled();
    expect(requests).toEqual(['/api/openchamber/models-metadata?provider=openai']);
    expect(resolveModelMetadata(metadata.current(), providers, 'openai', 'gpt-5')?.name).toBe('GPT-5');
    expect(resolveModelMetadata(metadata.current(), providers, 'anthropic', 'claude-opus')?.name).toBe('Claude Opus');
  });

  test('an older server that sends everything is asked once', async () => {
    answer = () => Response.json(catalog);
    const metadata = await load(configured);
    await settled();
    metadata.ensure();
    await settled();
    expect(requests).toHaveLength(1);
    expect(metadata.current().size).toBe(5);
  });

  test('fills missing model limits from the catalogue while keeping live provider values', async () => {
    answer = () => Response.json({
      openai: { id: 'openai', models: { 'gpt-5': { id: 'gpt-5', name: 'GPT-5', limit: { context: 400000, output: 128000 } } } },
      gateway: { id: 'gateway', models: { 'gpt-5': { id: 'gpt-5', name: 'GPT-5 via gateway', limit: { context: 400000, output: 128000 } } } },
    });
    const codexModel = { ...model('harness:codex', 'gpt-5'), limit: { context: 272000, output: 0 } };
    const acpModel = model('harness:acp', 'gpt-5');
    const providers = [
      provider('harness:codex', [codexModel]),
      provider('harness:acp', [acpModel]),
    ];
    const metadata = await load(providers);
    await settled();
    expect(resolveModelMetadata(metadata.current(), providers, 'harness:codex', 'gpt-5')?.limit)
      .toEqual({ context: 272000, output: 128000 });
    expect(resolveModelMetadata(metadata.current(), providers, 'harness:acp', 'gpt-5')?.limit)
      .toEqual({ context: 400000, output: 128000 });
  });

  test('keeps descriptive output limits when a provider reports zero output', () => {
    const cached = new Map([['openai/gpt-5', {
      id: 'gpt-5',
      providerId: 'openai',
      limit: { context: 400000, output: 128000 },
    }]]);
    const providers = [provider('openai', [{ ...model('openai', 'gpt-5'), limit: { context: 272000, output: 0 } }])];
    expect(resolveModelMetadata(cached, providers, 'openai', 'gpt-5')?.limit)
      .toEqual({ context: 272000, output: 128000 });
  });

  test('a failed read is not repeated until the providers load again', async () => {
    answer = () => new Response('no', { status: 502 });
    const metadata = await load(configured);
    await settled();
    const attempts = requests.length;
    await settled();
    expect(requests).toHaveLength(attempts);
    answer = partialServer;
    metadata.ensure();
    await settled();
    expect(metadata.current().has('anthropic/claude-opus')).toBe(true);
  });
});
