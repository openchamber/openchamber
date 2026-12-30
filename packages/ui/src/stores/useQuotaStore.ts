import React from 'react';
import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import type { ProviderResult, QuotaProviderId } from '@/types';
import type { QuotaProviderMeta } from '@/lib/quota';
import { fetchExtensionQuotaProviders, quotaProviderIds, quotaProviderList, sameExtensionQuotaProviders, type ExtensionQuotaProvider } from '@/lib/quota/extensionProviders';
import { getDesktopWindowVisibility, isDesktopShell, type DesktopSettings } from '@/lib/desktop';
import { isCapacitorApp } from '@/lib/platform';
import { getDefaultModels } from '@/lib/quota/model-families';
import { loadDesktopSettings, updateDesktopSettings } from '@/lib/persistence';
import { fetchConfiguredQuotaProviders, fetchQuota, type ConfiguredQuotaProviders, type QuotaMachineUnavailable } from '@/lib/quota/fetchQuota';
import { getRuntimeKey, isTransientRuntimeKey } from '@/lib/runtime-switch';
import { useConfigStore } from '@/stores/useConfigStore';
import { runBackgroundNetworkTask } from '@/lib/background-network';

const QUOTA_REFRESH_INTERVAL_MS = 3 * 60 * 1000;
const QUOTA_OPEN_FRESHNESS_MS = 15 * 1000;

export type QuotaMachine = string | null;

export interface QuotaScope {
  results: ProviderResult[];
  extensionProviders: ExtensionQuotaProvider[];
  loadedRuntimeKey: string | null;
  isLoading: boolean;
  isFetchingProvider: Record<string, boolean>;
  lastUpdated: number | null;
  error: string | null;
  refreshErrors: Partial<Record<QuotaProviderId, string>>;
  unavailable: QuotaMachineUnavailable | null;
}

const EMPTY_SCOPE: QuotaScope = Object.freeze({
  results: [],
  extensionProviders: [],
  loadedRuntimeKey: null,
  isLoading: false,
  isFetchingProvider: {},
  lastUpdated: null,
  error: null,
  refreshErrors: {},
  unavailable: null,
});

export const quotaScopeKey = (machine: QuotaMachine, runtimeKey = getRuntimeKey()) => `${runtimeKey}\u0000${machine ?? ''}`;

type ProviderRequest = { controller: AbortController; promise: Promise<boolean> };

let quotaGeneration = 0;
const providerRequests = new Map<string, Map<QuotaProviderId, ProviderRequest>>();
const configuredRequests = new Map<string, Promise<ConfiguredQuotaProviders>>();
const runtimeLoads = new Map<string, Promise<void>>();
const extensionLoads = new Map<string, Promise<void>>();
const extensionLoadAgain = new Set<string>();
const visibleRefreshes = new Map<string, { at: number; includedAll: boolean }>();
let claudeSelectionRevision = 0;
const quotaAutoRefreshConsumers = new Map<symbol, { allProviders: boolean; machine: QuotaMachine }>();
let quotaAutoRefreshInterval: number | null = null;
let nativeQuotaWindowVisible = false;

const requestsOf = (key: string) => {
  let requests = providerRequests.get(key);
  if (!requests) {
    requests = new Map();
    providerRequests.set(key, requests);
  }
  return requests;
};

const pendingIn = (key: string) => (providerRequests.get(key)?.size ?? 0) > 0;

interface QuotaSettingsState {
  displayMode: 'usage' | 'remaining';
  resetDisplay: 'absolute' | 'relative';
  savedDropdownProviderIds: string[] | null;
  selectedModels: Record<string, string[]>;
  expandedFamilies: Record<string, string[]>;
}

interface QuotaStore extends QuotaSettingsState {
  scopes: Readonly<Record<string, QuotaScope>>;
  selectedProviderId: QuotaProviderId | null;

  loadSettings: () => Promise<void>;
  loadExtensionProviders: (machine?: QuotaMachine) => Promise<void>;
  fetchAllQuotas: (machine?: QuotaMachine) => Promise<void>;
  fetchQuotas: (providerIds: QuotaProviderId[], options?: { invalidate?: boolean; machine?: QuotaMachine }) => Promise<boolean>;
  fetchProviderQuota: (providerId: QuotaProviderId, invalidate?: boolean, machine?: QuotaMachine) => Promise<boolean>;
  setSelectedProvider: (providerId: QuotaProviderId | null) => void;
  setDisplayMode: (mode: 'usage' | 'remaining') => void;
  setResetDisplay: (display: 'absolute' | 'relative') => void;
  setProviderInDropdown: (providerId: QuotaProviderId, shown: boolean) => string[];
  orderDropdownProviders: (orderedIds: readonly string[]) => string[];
  setSelectedModels: (providerId: string, modelNames: string[]) => void;
  setExpandedFamilies: (providerId: string, familyIds: string[]) => void;
  toggleFamilyExpanded: (providerId: string, familyId: string) => void;
  applyDefaultSelections: (providerId: string, availableModels: string[]) => void;
  ensureLoadedForRuntime: (options?: { refresh?: boolean; allProviders?: boolean; visibleOnly?: boolean; machine?: QuotaMachine }) => Promise<void>;
  resetForRuntimeSwitch: () => void;
  refreshAfterCredentialChange: () => Promise<void>;
  reconcileClaudeSelection: (options: { changed: boolean }) => Promise<void>;
}

const savedOrDefaultDropdownProviderIds = (state: Pick<QuotaStore, 'savedDropdownProviderIds' | 'scopes'>): readonly string[] => (
  state.savedDropdownProviderIds
    ?? [...new Set([...quotaProviderIds([]), ...Object.values(state.scopes).flatMap((scope) => quotaProviderIds(scope.extensionProviders))])]
);

const resolveDropdownProviderIds = (saved: readonly string[] | null, known: readonly QuotaProviderId[]): QuotaProviderId[] => (
  saved === null
    ? [...known]
    : saved.filter((entry): entry is QuotaProviderId => known.some((id) => id === entry))
);

const parseSettings = (data: DesktopSettings): QuotaSettingsState => ({
  displayMode: data.usageDisplayMode === 'remaining' ? 'remaining' : 'usage',
  resetDisplay: data.usageResetDisplay === 'relative' ? 'relative' : 'absolute',
  savedDropdownProviderIds: data.usageDropdownProviders ?? null,
  selectedModels: data.usageSelectedModels ?? {},
  expandedFamilies: data.usageExpandedFamilies ?? {},
});

const defaultQuotaSettings = (): QuotaSettingsState => ({
  displayMode: 'usage',
  resetDisplay: 'absolute',
  savedDropdownProviderIds: null,
  selectedModels: {},
  expandedFamilies: {},
});

export const quotaScopeOf = (state: Pick<QuotaStore, 'scopes'>, machine: QuotaMachine = null): QuotaScope => state.scopes[quotaScopeKey(machine)] ?? EMPTY_SCOPE;

export const quotaDropdownProviderIds = (state: Pick<QuotaStore, 'scopes' | 'savedDropdownProviderIds'>, machine: QuotaMachine = null) => (
  resolveDropdownProviderIds(state.savedDropdownProviderIds, quotaProviderIds(quotaScopeOf(state, machine).extensionProviders))
);

const updateScope = (key: string, update: (scope: QuotaScope) => Partial<QuotaScope>) => {
  useQuotaStore.setState((state) => {
    const current = state.scopes[key] ?? EMPTY_SCOPE;
    return { scopes: { ...state.scopes, [key]: { ...current, ...update(current) } } };
  });
};

const scopeAt = (key: string) => useQuotaStore.getState().scopes[key] ?? EMPTY_SCOPE;

const applyExtensionProviders = (key: string, machine: QuotaMachine, next: ExtensionQuotaProvider[]): void => {
  const scope = scopeAt(key);
  if (sameExtensionQuotaProviders(scope.extensionProviders, next)) return;
  const gone = scope.extensionProviders.map((previous) => previous.id).filter((id) => !next.some((entry) => entry.id === id));
  const replaced = scope.extensionProviders
    .filter((previous) => next.some((entry) => entry.id === previous.id && !sameExtensionQuotaProviders([previous], [entry])))
    .map((previous) => previous.id);
  const isGone = (id: string): boolean => gone.some((goneId) => goneId === id);
  const stale = [...gone, ...replaced];
  const isStale = (id: string): boolean => stale.some((staleId) => staleId === id);
  const requests = requestsOf(key);
  for (const id of stale) {
    requests.get(id)?.controller.abort();
    requests.delete(id);
  }
  updateScope(key, (current) => {
    const refreshErrors = { ...current.refreshErrors };
    for (const id of stale) delete refreshErrors[id];
    return {
      extensionProviders: next,
      results: stale.length > 0 ? current.results.filter((result) => !isStale(result.providerId)) : current.results,
      refreshErrors,
      isFetchingProvider: Object.fromEntries(Object.entries(current.isFetchingProvider).filter(([id]) => !isStale(id))),
      isLoading: pendingIn(key),
    };
  });
  if (machine === null) {
    useQuotaStore.setState((state) => (state.selectedProviderId !== null && isGone(state.selectedProviderId) ? { selectedProviderId: null } : {}));
  }
  const { results, loadedRuntimeKey } = scopeAt(key);
  const arrived = next.map((entry) => entry.id).filter((id) => !results.some((result) => result.providerId === id) && !requests.has(id));
  if (arrived.length > 0 && (loadedRuntimeKey !== null || results.length > 0)) void useQuotaStore.getState().fetchQuotas(arrived, { machine });
};

const readConfiguredProviders = (key: string, machine: QuotaMachine) => {
  const existing = configuredRequests.get(key);
  if (existing) return existing;
  const request = fetchConfiguredQuotaProviders(machine).finally(() => {
    if (configuredRequests.get(key) === request) configuredRequests.delete(key);
  });
  configuredRequests.set(key, request);
  return request;
};

const recordNotConfigured = (key: string, providerIds: QuotaProviderId[]) => {
  const absent = new Set<QuotaProviderId>(providerIds);
  const fetchedAt = Date.now();
  updateScope(key, (scope) => {
    const refreshErrors = { ...scope.refreshErrors };
    for (const providerId of absent) delete refreshErrors[providerId];
    return {
      results: [
        ...scope.results.filter((entry) => !absent.has(entry.providerId)),
        ...quotaProviderList(scope.extensionProviders).filter((provider) => absent.has(provider.id)).map((provider) => ({
          providerId: provider.id, providerName: provider.name, ok: false, configured: false, error: 'Not configured', usage: null, fetchedAt,
        })),
      ],
      refreshErrors,
      error: Object.values(refreshErrors)[0] ?? null,
      lastUpdated: fetchedAt,
    };
  });
};

const forgetScopedWork = () => {
  for (const requests of providerRequests.values()) for (const request of requests.values()) request.controller.abort();
  providerRequests.clear();
  configuredRequests.clear();
  runtimeLoads.clear();
  extensionLoads.clear();
  extensionLoadAgain.clear();
  visibleRefreshes.clear();
};

export const useQuotaStore = create<QuotaStore>()(
  devtools(
    (set, get) => ({
      scopes: {},
      selectedProviderId: null,
      ...defaultQuotaSettings(),

      loadSettings: async () => {
        const generation = quotaGeneration;
        try {
          const settings = await loadDesktopSettings();
          if (generation !== quotaGeneration) return;
          set(settings ? parseSettings(settings) : defaultQuotaSettings());
        } catch (error) {
          console.warn('Failed to load usage settings:', error);
        }
      },

      loadExtensionProviders: async (machine = null) => {
        const key = quotaScopeKey(machine);
        const running = extensionLoads.get(key);
        if (running) {
          extensionLoadAgain.add(key);
          return running;
        }
        const generation = quotaGeneration;
        const load = (async () => {
          try {
            const next = await fetchExtensionQuotaProviders({ machine });
            if (generation !== quotaGeneration) return;
            applyExtensionProviders(key, machine, next);
          } catch (error) {
            if (generation === quotaGeneration) console.warn('Failed to load extension usage providers:', error);
          }
        })().finally(() => {
          if (generation !== quotaGeneration) return;
          extensionLoads.delete(key);
          if (extensionLoadAgain.delete(key)) void get().loadExtensionProviders(machine);
        });
        extensionLoads.set(key, load);
        return load;
      },

      fetchQuotas: async (providerIds, { invalidate = false, machine = null } = {}) => {
        const key = quotaScopeKey(machine);
        const generation = quotaGeneration;
        const claudeRevision = claudeSelectionRevision;
        try {
          if (!invalidate) updateScope(key, () => ({ isLoading: true }));
          const configured = invalidate ? null : await readConfiguredProviders(key, machine);
          if (generation !== quotaGeneration) return false;
          if (configured?.kind === 'unavailable') {
            updateScope(key, () => ({ unavailable: configured.reason, isLoading: pendingIn(key) }));
            return false;
          }
          if (configured?.kind === 'listed') updateScope(key, () => ({ unavailable: null }));
          const listed = configured?.kind === 'listed' ? configured.providers : null;
          const current = providerIds.filter((providerId) => providerId !== 'claude' || claudeRevision === claudeSelectionRevision);
          const absent = listed ? current.filter((providerId) => !listed.has(providerId)) : [];
          const targets = current.filter((providerId) => !absent.includes(providerId));
          if (absent.length > 0) recordNotConfigured(key, absent);
          if (targets.length === 0) updateScope(key, () => ({ isLoading: pendingIn(key) }));
          const answered = await Promise.all(targets.map((providerId) => get().fetchProviderQuota(providerId, invalidate, machine)));
          if (generation !== quotaGeneration) return false;
          return absent.length > 0 || answered.some(Boolean);
        } catch (error) {
          if (generation !== quotaGeneration) return false;
          const message = error instanceof Error ? error.message : 'Failed to fetch quotas';
          updateScope(key, () => ({ error: message }));
          return false;
        }
      },

      fetchAllQuotas: async (machine = null) => {
        await get().fetchQuotas(quotaProviderIds(quotaScopeOf(get(), machine).extensionProviders), { machine });
      },

      fetchProviderQuota: async (providerId, invalidate = false, machine = null) => {
        const key = quotaScopeKey(machine);
        const requests = requestsOf(key);
        const existing = requests.get(providerId);
        if (existing && !invalidate) return existing.promise;
        if (existing) {
          existing.controller.abort();
          requests.delete(providerId);
        }
        const generation = quotaGeneration;
        const controller = new AbortController();
        const promise = Promise.resolve().then(async () => {
          try {
            const result = await fetchQuota(providerId, { signal: controller.signal, machine });
            if (generation !== quotaGeneration) return false;
            if (!result.ok && result.configured) {
              const message = result.error || 'Failed to fetch quota';
              updateScope(key, (scope) => {
                const previous = scope.results.find(entry => entry.providerId === providerId);
                const keepPrevious = previous?.configured && !invalidate && previous.selection === result.selection;
                const results = keepPrevious
                  ? withLoginVerdict(scope.results, providerId, result.loginExpired)
                  : [...scope.results.filter(entry => entry.providerId !== providerId), result];
                return { results, refreshErrors: { ...scope.refreshErrors, [providerId]: message }, error: message };
              });
              return true;
            }
            updateScope(key, (scope) => {
              const refreshErrors = { ...scope.refreshErrors };
              delete refreshErrors[providerId];
              const results = scope.results.filter(entry => entry.providerId !== providerId);
              results.push(result);
              return { results, refreshErrors, error: Object.values(refreshErrors)[0] ?? null, lastUpdated: Date.now(), unavailable: null };
            });
            return true;
          } catch (error) {
            if (generation !== quotaGeneration) return false;
            if (controller.signal.aborted) return false;
            const message = error instanceof Error ? error.message : 'Failed to fetch quota';
            updateScope(key, (scope) => ({ refreshErrors: { ...scope.refreshErrors, [providerId]: message }, error: message }));
            return false;
          } finally {
            if (requests.get(providerId)?.controller === controller) requests.delete(providerId);
            if (generation === quotaGeneration) {
              updateScope(key, (scope) => ({
                isFetchingProvider: { ...scope.isFetchingProvider, [providerId]: requests.has(providerId) },
                isLoading: pendingIn(key),
              }));
            }
          }
        });
        requests.set(providerId, { controller, promise });
        updateScope(key, (scope) => ({ isLoading: true, isFetchingProvider: { ...scope.isFetchingProvider, [providerId]: true } }));
        return promise;
      },

      ensureLoadedForRuntime: async ({ refresh = false, allProviders = false, visibleOnly = false, machine = null } = {}) => {
        const runtimeKey = getRuntimeKey();
        if (isTransientRuntimeKey(runtimeKey)) return;
        if (!useConfigStore.getState().isInitialized) return;
        if (visibleOnly && !hasVisibleQuotaReadout(machine)) return;
        const key = quotaScopeKey(machine, runtimeKey);
        if (!refresh && scopeAt(key).loadedRuntimeKey === runtimeKey) return;
        const generation = quotaGeneration;
        let missingProvidersOnly = false;
        const running = runtimeLoads.get(key);
        if (running) {
          await running;
          if (generation !== quotaGeneration) return;
          if (!allProviders) return;
          missingProvidersOnly = true;
        }

        const load = (async () => {
          if (scopeAt(key).loadedRuntimeKey !== runtimeKey) await Promise.all([get().loadSettings(), get().loadExtensionProviders(machine)]);
          else if (machine !== null) await get().loadExtensionProviders(machine);
          if (generation !== quotaGeneration) return;
          if (visibleOnly && !hasVisibleQuotaReadout(machine)) {
            visibleRefreshes.delete(key);
            return;
          }
          if (!useConfigStore.getState().isInitialized) return;
          const requestedIds = allProviders ? quotaProviderIds(scopeAt(key).extensionProviders) : quotaDropdownProviderIds(get(), machine);
          const providerIds = missingProvidersOnly
            ? requestedIds.filter(providerId => !scopeAt(key).results.some(result => result.providerId === providerId))
            : requestedIds;
          if (providerIds.length === 0) {
            // Nothing is selected, for example only providers this build no longer has:
            // that is a complete answer, so readers such as the Android widget drop old numbers.
            if (!missingProvidersOnly) updateScope(key, () => ({ loadedRuntimeKey: runtimeKey, lastUpdated: Date.now() }));
            return;
          }
          const answered = await get().fetchQuotas(providerIds, { machine });
          if (answered && generation === quotaGeneration) updateScope(key, () => ({ loadedRuntimeKey: runtimeKey }));
        })().finally(() => { if (generation === quotaGeneration && runtimeLoads.get(key) === load) runtimeLoads.delete(key); });
        runtimeLoads.set(key, load);
        return load;
      },

      resetForRuntimeSwitch: () => {
        quotaGeneration += 1;
        forgetScopedWork();
        set({ ...defaultQuotaSettings(), scopes: {}, selectedProviderId: null });
      },

      refreshAfterCredentialChange: async () => {
        quotaGeneration += 1;
        forgetScopedWork();
        set((state) => ({
          scopes: Object.fromEntries(Object.entries(state.scopes).map(([key, scope]) => [key, {
            ...scope, results: [], loadedRuntimeKey: null, isLoading: false, isFetchingProvider: {}, lastUpdated: null, refreshErrors: {}, error: null,
          }])),
        }));
        await Promise.all(visibleMachines().map(({ machine, allProviders }) => (
          get().ensureLoadedForRuntime({ refresh: true, allProviders, visibleOnly: true, machine })
        )));
      },

      reconcileClaudeSelection: async ({ changed }) => {
        const key = quotaScopeKey(null);
        visibleRefreshes.delete(key);
        if (changed) {
          claudeSelectionRevision += 1;
          configuredRequests.delete(key);
          const requests = requestsOf(key);
          requests.get('claude')?.controller.abort();
          requests.delete('claude');
          updateScope(key, (scope) => {
            const refreshErrors = { ...scope.refreshErrors };
            delete refreshErrors.claude;
            return {
              results: scope.results.filter((entry) => entry.providerId !== 'claude'),
              refreshErrors,
              error: Object.values(refreshErrors)[0] ?? null,
              isFetchingProvider: { ...scope.isFetchingProvider, claude: false },
              isLoading: pendingIn(key),
            };
          });
        } else if (!scopeAt(key).results.some((entry) => entry.providerId === 'claude')) {
          return;
        }
        if (!hasVisibleQuotaReadout(null) || !useConfigStore.getState().isInitialized) {
          if (changed) updateScope(key, () => ({ loadedRuntimeKey: null }));
          return;
        }
        await get().fetchProviderQuota('claude', changed);
      },

      setSelectedProvider: (providerId) => set({ selectedProviderId: providerId }),
      setDisplayMode: (mode) => set({ displayMode: mode }),
      setResetDisplay: (display) => set({ resetDisplay: display }),
      setProviderInDropdown: (providerId, shown) => {
        const base = savedOrDefaultDropdownProviderIds(get());
        const next = shown ? [...new Set([...base, providerId])] : base.filter((id) => id !== providerId);
        set({ savedDropdownProviderIds: next });
        return next;
      },

      orderDropdownProviders: (orderedIds) => {
        const base = savedOrDefaultDropdownProviderIds(get());
        const moved = new Set(orderedIds);
        const queue = orderedIds.filter((id) => base.includes(id));
        const next = base.map((id) => (moved.has(id) ? queue.shift() ?? id : id));
        set({ savedDropdownProviderIds: next });
        return next;
      },

      setSelectedModels: (providerId, modelNames) => {
        set((state) => ({
          selectedModels: { ...state.selectedModels, [providerId]: modelNames }
        }));
      },

      setExpandedFamilies: (providerId, familyIds) => {
        set((state) => ({
          expandedFamilies: { ...state.expandedFamilies, [providerId]: familyIds }
        }));
        void updateDesktopSettings({ usageExpandedFamilies: get().expandedFamilies });
      },

      toggleFamilyExpanded: (providerId, familyId) => {
        set((state) => {
          const currentExpanded = state.expandedFamilies[providerId] ?? [];
          const isExpanded = currentExpanded.includes(familyId);
          const nextExpanded = isExpanded
            ? currentExpanded.filter((id) => id !== familyId)
            : [...currentExpanded, familyId];
          return {
            expandedFamilies: { ...state.expandedFamilies, [providerId]: nextExpanded }
          };
        });
        void updateDesktopSettings({ usageExpandedFamilies: get().expandedFamilies });
      },

      applyDefaultSelections: (providerId, availableModels) => {
        const state = get();
        if ((state.selectedModels[providerId]?.length ?? 0) > 0) return;

        const defaults = getDefaultModels(providerId as QuotaProviderId, availableModels);
        if (defaults.length === 0) return;

        set((s) => ({
          selectedModels: { ...s.selectedModels, [providerId]: defaults },
        }));
        void updateDesktopSettings({ usageSelectedModels: get().selectedModels });
      },
    }),
    { name: 'quota-store' }
  )
);

const isQuotaWindowVisible = () => globalThis.document !== undefined && document.visibilityState !== 'hidden'
  && ((!isDesktopShell() && !isCapacitorApp()) || nativeQuotaWindowVisible);

const hasVisibleQuotaReadout = (machine: QuotaMachine) => isQuotaWindowVisible()
  && [...quotaAutoRefreshConsumers.values()].some((consumer) => consumer.machine === machine);

const visibleMachines = () => {
  if (!isQuotaWindowVisible()) return [];
  const machines = new Map<QuotaMachine, boolean>();
  for (const consumer of quotaAutoRefreshConsumers.values()) {
    machines.set(consumer.machine, (machines.get(consumer.machine) ?? false) || consumer.allProviders);
  }
  return [...machines].map(([machine, allProviders]) => ({ machine, allProviders }));
};

const refreshQuotasOf = (machine: QuotaMachine, allProviders: boolean, tray: boolean) => {
  const key = quotaScopeKey(machine);
  const now = Date.now();
  const last = visibleRefreshes.get(key);
  if (last && now - last.at < QUOTA_OPEN_FRESHNESS_MS && (!allProviders || last.includedAll)) return;
  const stamp = { at: now, includedAll: allProviders };
  visibleRefreshes.set(key, stamp);
  void runBackgroundNetworkTask(async () => {
    if (!tray && !hasVisibleQuotaReadout(machine)) {
      if (visibleRefreshes.get(key) === stamp) visibleRefreshes.delete(key);
      return;
    }
    await useQuotaStore.getState().ensureLoadedForRuntime({ refresh: true, allProviders, visibleOnly: !tray, machine });
  }, 'active-session');
};

const refreshVisibleQuotas = () => {
  if (!useConfigStore.getState().isInitialized) return;
  for (const { machine, allProviders } of visibleMachines()) refreshQuotasOf(machine, allProviders, false);
};

export const refreshTrayQuotas = (initial = false) => {
  if (!useConfigStore.getState().isInitialized) return;
  if (initial && quotaScopeOf(useQuotaStore.getState()).loadedRuntimeKey === getRuntimeKey()) return;
  refreshQuotasOf(null, false, true);
};

const updateQuotaAutoRefresh = () => {
  if (visibleMachines().length === 0) {
    if (quotaAutoRefreshInterval !== null) window.clearInterval(quotaAutoRefreshInterval);
    quotaAutoRefreshInterval = null;
    return;
  }
  refreshVisibleQuotas();
  if (quotaAutoRefreshInterval === null) quotaAutoRefreshInterval = window.setInterval(refreshVisibleQuotas, QUOTA_REFRESH_INTERVAL_MS);
};

const withLoginVerdict = (results: ProviderResult[], providerId: QuotaProviderId, loginExpired: ProviderResult['loginExpired']): ProviderResult[] => {
  if (results.every((entry) => entry.providerId !== providerId || entry.loginExpired === loginExpired)) return results;
  return results.map((entry) => {
    if (entry.providerId !== providerId) return entry;
    const { loginExpired: _previous, ...kept } = entry;
    return loginExpired ? { ...kept, loginExpired } : kept;
  });
};

export const useQuotaAutoRefresh = (visible = true, allProviders = false, machine: QuotaMachine = null) => {
  const isInitialized = useConfigStore(state => state.isInitialized);
  const [nativeVisible, setNativeVisible] = React.useState(() => !isDesktopShell() && !isCapacitorApp());
  React.useEffect(() => {
    let disposed = false;
    let removeListener: (() => void) | undefined;
    const reportNativeVisibility = (value: boolean) => {
      nativeQuotaWindowVisible = value;
      setNativeVisible(value);
      updateQuotaAutoRefresh();
    };
    if (isDesktopShell()) {
      let revision = 0;
      const onVisibility = (event: Event) => {
        if (!(event instanceof CustomEvent) || (event.detail !== true && event.detail !== false)) return;
        revision += 1;
        reportNativeVisibility(event.detail);
      };
      window.addEventListener('openchamber:window-visibility', onVisibility);
      void getDesktopWindowVisibility().then(value => {
        if (!disposed && revision === 0) reportNativeVisibility(value === true);
      }).catch(() => undefined);
      removeListener = () => window.removeEventListener('openchamber:window-visibility', onVisibility);
    } else if (isCapacitorApp()) {
      void import('@capacitor/app').then(async ({ App }) => {
        if (disposed) return;
        let revision = 0;
        const handle = await App.addListener('appStateChange', ({ isActive }) => {
          revision += 1;
          if (!disposed) reportNativeVisibility(isActive);
        });
        if (disposed) { void handle.remove(); return; }
        removeListener = () => { void handle.remove(); };
        const state = await App.getState();
        if (!disposed && revision === 0) reportNativeVisibility(state.isActive);
      }).catch(() => undefined);
    }
    return () => { disposed = true; removeListener?.(); };
  }, []);
  React.useEffect(() => {
    if (!visible || !isInitialized || !nativeVisible) return;
    const consumer = Symbol();
    quotaAutoRefreshConsumers.set(consumer, { allProviders, machine });
    if (quotaAutoRefreshConsumers.size === 1) document.addEventListener('visibilitychange', updateQuotaAutoRefresh);
    updateQuotaAutoRefresh();

    return () => {
      quotaAutoRefreshConsumers.delete(consumer);
      if (quotaAutoRefreshConsumers.size === 0) document.removeEventListener('visibilitychange', updateQuotaAutoRefresh);
      updateQuotaAutoRefresh();
    };
  }, [visible, allProviders, machine, isInitialized, nativeVisible]);
};

export const useQuotaScope = <Value,>(machine: QuotaMachine, select: (scope: QuotaScope) => Value): Value => (
  useQuotaStore((state) => select(quotaScopeOf(state, machine)))
);

export const useQuotaProviders = (machine: QuotaMachine = null): QuotaProviderMeta[] => {
  const extensionProviders = useQuotaScope(machine, (scope) => scope.extensionProviders);
  return React.useMemo(() => quotaProviderList(extensionProviders), [extensionProviders]);
};

export const useQuotaDropdownProviderIds = (machine: QuotaMachine = null): QuotaProviderId[] => {
  const saved = useQuotaStore((state) => state.savedDropdownProviderIds);
  const extensionProviders = useQuotaScope(machine, (scope) => scope.extensionProviders);
  return React.useMemo(() => resolveDropdownProviderIds(saved, quotaProviderIds(extensionProviders)), [saved, extensionProviders]);
};
