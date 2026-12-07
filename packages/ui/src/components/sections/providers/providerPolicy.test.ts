import { describe, expect, test } from 'bun:test';
import type { Integration } from '@/lib/opencode/model';
import { readProviderPolicyConfig } from '@/lib/opencode/projection';
import { canDisableProviders, listBlockedProviders, readDisabledProviderList, type DisabledProviderStatus } from './providerPolicy';

const integration = (id: string, options: { connected?: boolean; name?: string; metadata?: Integration['metadata'] } = {}): Integration => ({
  id,
  name: options.name ?? (id === 'studio' ? 'Studio Plugin' : id),
  methods: [],
  connections: options.connected === false ? [] : [{ type: 'env', name: 'FIXTURE_KEY' }],
  metadata: options.metadata,
});

const ready = (ids: string[] = []) => ({ ids, status: 'ready' as const });

describe('blocked providers in Settings', () => {
  test('shows configured and connected providers hidden by the deciding rule', () => {
    const path = '/project/opencode.jsonc';
    const config = readProviderPolicyConfig([{
      type: 'document',
      path,
      info: {
        providers: { gateway: { name: 'Team Gateway' }, hidden: {} },
        policies: [
          { action: 'provider.use', resource: '*', effect: 'deny' },
          { action: 'provider.use', resource: 'allowed', effect: 'allow' },
        ],
      },
    }]);
    const catalog = {
      integrations: [
        integration('gateway'), integration('studio'), integration('allowed'), integration('listed'), integration('hidden'),
        integration('unconnected', { connected: false }), integration('mcp_docs'), integration('https://example.test'),
        integration('search'), integration('metadata-search', { metadata: { websearch: true } }),
      ],
      webSearchIds: new Set(['search']),
    };
    const policy = { resource: '*', effect: 'deny', path };
    const disabled = ready(['hidden']);

    expect(listBlockedProviders(config, catalog, [{ id: 'listed' }], disabled)).toEqual([
      { id: 'studio', name: 'Studio Plugin', policy },
      { id: 'gateway', name: 'Team Gateway', policy },
    ]);
    expect(listBlockedProviders(config, null, [], disabled)).toEqual([
      { id: 'gateway', name: 'Team Gateway', policy },
    ]);
  });

  test('keeps a denied Zen and Claude Agent while their web search stays, and leaves search-only integrations out', () => {
    const path = '/project/opencode.jsonc';
    const config = readProviderPolicyConfig([{
      type: 'document',
      path,
      info: { policies: [{ action: 'provider.use', resource: '*', effect: 'deny' }] },
    }]);
    const catalog = {
      integrations: [
        integration('opencode', { name: 'OpenCode' }),
        integration('claude-agent', { name: 'Claude Agent' }),
        integration('exa', { name: 'Exa' }),
      ],
      webSearchIds: new Set(['opencode', 'claude-agent', 'exa']),
    };
    const policy = { resource: '*', effect: 'deny', path };

    expect(listBlockedProviders(config, catalog, [], ready())).toEqual([
      { id: 'claude-agent', name: 'Claude Agent', policy },
      { id: 'opencode', name: 'OpenCode Zen', policy },
    ]);
  });

  test('shows a denied Zen while signed out, and keeps built-in search out when the search list misses it', () => {
    const path = '/project/opencode.jsonc';
    const config = readProviderPolicyConfig([{
      type: 'document',
      path,
      info: { policies: [{ action: 'provider.use', resource: '*', effect: 'deny' }] },
    }]);
    const integrations = [
      integration('opencode', { name: 'OpenCode', connected: false }),
      integration('exa', { name: 'Exa' }),
      integration('anthropic', { connected: false }),
    ];
    const zen = [{ id: 'opencode', name: 'OpenCode Zen', policy: { resource: '*', effect: 'deny', path } }];

    expect(listBlockedProviders(config, { integrations, webSearchIds: null }, [], ready())).toEqual(zen);
    expect(listBlockedProviders(config, { integrations, webSearchIds: new Set() }, [], ready())).toEqual(zen);
  });

  test('an exact deny of a provider just enabled here waits for OpenCode to reload', () => {
    const path = '/home/user/.config/opencode/opencode.jsonc';
    const config = readProviderPolicyConfig([{
      type: 'document',
      path,
      info: {
        providers: { gateway: {} },
        policies: [{ action: 'provider.use', resource: 'gateway', effect: 'deny' }],
      },
    }]);

    expect(listBlockedProviders(config, null, [], { ids: [], status: 'ready', enabling: ['gateway'] })).toEqual([]);
    expect(listBlockedProviders(config, null, [], ready()).map(({ id }) => id)).toEqual(['gateway']);
  });

  test('shows a deny from the Console workspace document, which has no file path', () => {
    const config = readProviderPolicyConfig([{
      type: 'document',
      info: { policies: [{ action: 'provider.use', resource: 'opencode', effect: 'deny' }] },
    }]);
    const catalog = { integrations: [integration('opencode')], webSearchIds: new Set(['opencode']) };

    expect(listBlockedProviders(config, catalog, [], ready())).toEqual([
      { id: 'opencode', name: 'OpenCode Zen', policy: { resource: 'opencode', effect: 'deny', path: null } },
    ]);
  });

  test('an exact deny waits for the list of user-disabled providers', () => {
    const path = '/project/opencode.jsonc';
    const config = readProviderPolicyConfig([{
      type: 'document',
      path,
      info: {
        providers: { exact: {}, 'team-gateway': {} },
        policies: [
          { action: 'provider.use', resource: 'exact', effect: 'deny' },
          { action: 'provider.use', resource: 'team-*', effect: 'deny' },
        ],
      },
    }]);
    const ids = (status: DisabledProviderStatus) => listBlockedProviders(config, null, [], { ids: [], status }).map(({ id }) => id);
    expect(ids('pending')).toEqual(['team-gateway']);
    expect(ids('failed')).toEqual(['team-gateway']);
    expect(ids('ready')).toEqual(['exact', 'team-gateway']);
    expect(ids('unsupported')).toEqual(['exact', 'team-gateway']);
  });

  test('Disable is offered only after a successful read from a runtime with the route', async () => {
    const empty = await readDisabledProviderList(async () => ({ providers: [], enterpriseMode: true }));
    const failed = await readDisabledProviderList(async () => { throw new Error('Could not read disabled providers (503)'); });
    const unsupported = await readDisabledProviderList(async () => null);

    expect(empty).toEqual({ ids: [], status: 'ready', enterpriseMode: true });
    expect(failed).toEqual({ ids: [], status: 'failed' });
    expect(unsupported).toEqual({ ids: [], status: 'unsupported' });
    expect([empty, failed, unsupported].map(canDisableProviders)).toEqual([true, false, false]);
    expect(canDisableProviders({ ids: [], status: 'pending' })).toBe(false);
  });
});
