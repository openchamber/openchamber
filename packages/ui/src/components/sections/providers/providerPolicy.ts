import React from 'react';
import { fetchDisabledProviderState, setProviderDisabled } from '@/lib/disabledProviders';
import { opencodeClient } from '@/lib/opencode/client';
import type { IntegrationCatalog } from '@/lib/opencode/integration-catalog';
import type { Provider } from '@/lib/opencode/model';
import { findIntegrationPolicy, type ProviderPolicyConfig } from '@/lib/opencode/projection';
import { withZenName } from '@/lib/opencode/providerDisplayName';
import { isWebSearchIntegration } from '@/lib/opencode/websearch';
import { isVSCodeRuntime } from '@/lib/desktop';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { subscribeToConfigCatalogInvalidation } from '@/sync/sync-refs';

export type DisabledProviderStatus = 'pending' | 'ready' | 'failed' | 'unsupported';

export interface DisabledProviderList {
  ids: readonly string[];
  status: DisabledProviderStatus;
  enabling?: readonly string[];
  enterpriseMode?: boolean;
}

const PENDING_DISABLED_PROVIDERS: DisabledProviderList = { ids: [], status: 'pending' };
const UNSUPPORTED_DISABLED_PROVIDERS: DisabledProviderList = { ids: [], status: 'unsupported' };

export const readDisabledProviderList = (
  fetchState: typeof fetchDisabledProviderState = fetchDisabledProviderState,
): Promise<DisabledProviderList> => fetchState()
  .then((state): DisabledProviderList => state === null ? UNSUPPORTED_DISABLED_PROVIDERS
    : { ids: state.providers, status: 'ready', enterpriseMode: state.enterpriseMode === true })
  .catch((error) => {
    console.warn('[providers] could not read disabled providers:', error);
    return { ids: [], status: 'failed' };
  });

export function useDisabledProviders(directory: string | null, runtimeKey: string) {
  const supported = !isVSCodeRuntime();
  const [read, setRead] = React.useState<(DisabledProviderList & { runtimeKey: string }) | null>(null);
  const disabledProviders = !supported
    ? UNSUPPORTED_DISABLED_PROVIDERS
    : read?.runtimeKey === runtimeKey ? read : PENDING_DISABLED_PROVIDERS;
  const readRevision = React.useRef(0);

  React.useEffect(() => {
    if (!supported) return undefined;
    const isCurrentRuntime = captureRuntimeInstance();
    const refresh = () => {
      const requested = ++readRevision.current;
      setRead((previous) => previous?.runtimeKey === runtimeKey && previous.status === 'ready'
        ? { ...previous, status: 'pending' }
        : previous);
      void readDisabledProviderList(() => fetchDisabledProviderState(directory)).then((list) => {
        if (requested !== readRevision.current || !isCurrentRuntime()) return;
        setRead((previous) => ({
          runtimeKey,
          ...list,
          ids: list.status === 'failed' && previous?.runtimeKey === runtimeKey ? previous.ids : list.ids,
          enterpriseMode: list.status === 'failed' && previous?.runtimeKey === runtimeKey ? previous.enterpriseMode : list.enterpriseMode,
        }));
      });
    };
    refresh();
    const unsubscribe = subscribeToConfigCatalogInvalidation(directory ?? opencodeClient.getDirectory(), refresh);
    return () => { readRevision.current += 1; unsubscribe(); };
  }, [runtimeKey, directory, supported]);

  const updateDisabledProvider = React.useCallback(async (providerId: string, disabled: boolean) => {
    const isCurrentRuntime = captureRuntimeInstance();
    const revision = readRevision.current;
    const ids = await setProviderDisabled(providerId, disabled, directory);
    if (!isCurrentRuntime() || revision !== readRevision.current) return false;
    readRevision.current += 1;
    setRead((previous) => ({
      runtimeKey,
      ids,
      status: 'ready',
      enabling: disabled ? [] : [...(previous?.runtimeKey === runtimeKey ? previous.enabling ?? [] : []), providerId],
    }));
    return true;
  }, [runtimeKey, directory]);

  return { disabledProviders, updateDisabledProvider };
}

export function useProviderPolicyConfig(directory: string | null, runtimeKey: string, reloadRevision: number) {
  const [snapshot, setSnapshot] = React.useState<{
    directory: string | null;
    runtimeKey: string;
    config: ProviderPolicyConfig;
  } | null>(null);

  React.useEffect(() => {
    const isCurrentRuntime = captureRuntimeInstance();
    let revision = 0;
    const refresh = () => {
      const requested = ++revision;
      opencodeClient.getProviderPolicyConfig(directory)
        .then((config) => {
          if (requested === revision && isCurrentRuntime()) setSnapshot({ directory, runtimeKey, config });
        })
        .catch((error) => {
          if (requested === revision && isCurrentRuntime()) {
            console.warn('[providers] could not read OpenCode provider policies:', error instanceof Error ? error.message : String(error));
          }
        });
    };
    refresh();
    const unsubscribe = subscribeToConfigCatalogInvalidation(directory ?? opencodeClient.getDirectory(), refresh);
    return () => { revision += 1; unsubscribe(); };
  }, [directory, runtimeKey, reloadRevision]);

  return snapshot?.directory === directory && snapshot.runtimeKey === runtimeKey ? snapshot.config : null;
}

export const canDisableProviders = (disabled: DisabledProviderList): boolean => disabled.status === 'ready';

// external: https://github.com/anomalyco/opencode/blob/v2.4.3/packages/core/src/plugin/provider/opencode.ts and
// https://github.com/anomalyco/opencode/blob/v2.4.3/packages/core/src/plugin/provider/claude-agent/websearch.ts
// These model providers also register a web search provider under their integration ID once connected. A
// `provider.use` deny hides their models but leaves the search provider, so the search list cannot mark them search-only.
const MODEL_PROVIDERS_WITH_SEARCH: ReadonlySet<string> = new Set(['opencode', 'claude-agent']);

// external: https://github.com/anomalyco/opencode/tree/v2.4.3/packages/core/src/plugin/websearch
// Built-in search providers carry no websearch metadata, and a `websearch.use` deny or a cold location drops them
// from the search list, so they are named here.
const BUILT_IN_SEARCH_ONLY: ReadonlySet<string> = new Set(['exa', 'firecrawl', 'parallel', 'tavily', 'tinyfish']);

// external: https://github.com/anomalyco/opencode/blob/v2.4.3/packages/core/src/plugin/provider/opencode.ts
// Signed out, Zen still activates its free models with a public key, so it is a model source without a connection.
const ACTIVE_WITHOUT_CONNECTION = 'opencode';

const listConnectedModelSources = (catalog: IntegrationCatalog) => catalog.integrations
  .filter((integration) => (integration.connections.length > 0 || integration.id === ACTIVE_WITHOUT_CONNECTION)
    && !integration.id.startsWith('mcp_')
    && !integration.id.includes('://')
    && !isWebSearchIntegration(integration)
    && !BUILT_IN_SEARCH_ONLY.has(integration.id)
    && (MODEL_PROVIDERS_WITH_SEARCH.has(integration.id) || !catalog.webSearchIds?.has(integration.id)))
  .map((integration) => ({ id: integration.id, name: withZenName({ id: integration.id, name: integration.name || integration.id }).name }));

export function listBlockedProviders(
  config: ProviderPolicyConfig | null,
  catalog: IntegrationCatalog | null,
  listed: readonly Pick<Provider, 'id'>[],
  disabled: DisabledProviderList,
) {
  if (!config?.policies.some((policy) => policy.effect === 'deny')) return [];

  const names = new Map(config.configuredProviders);
  if (catalog) {
    for (const provider of listConnectedModelSources(catalog)) {
      if (!names.get(provider.id)) names.set(provider.id, provider.name);
    }
  }

  const listedIds = new Set(listed.map(({ id }) => id));
  const normalize = (id: string) => config.ignoreResourceCase ? id.toLowerCase() : id;
  const disabledIds = new Set(disabled.ids.map(normalize));
  const enablingIds = new Set((disabled.enabling ?? []).map(normalize));
  return Array.from(names).flatMap(([id, name]) => {
    const normalizedId = normalize(id);
    if (listedIds.has(id) || disabledIds.has(normalizedId)) return [];
    const policy = findIntegrationPolicy(config.policies, id, config.ignoreResourceCase);
    if (policy?.effect !== 'deny') return [];
    const ownerKnown = (disabled.status === 'ready' || disabled.status === 'unsupported') && !enablingIds.has(normalizedId);
    if (!ownerKnown && normalize(policy.resource) === normalizedId) return [];
    return [{ id, name: name || id, policy }];
  }).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}
