import { create } from 'zustand';
import type { TrackerAPI, TrackerAuthStatus, TrackerProviderId } from '@/lib/api/types';
import { useTrackerRegistry } from '@/lib/trackers/registry';

type TrackerAuthStatusWithError = TrackerAuthStatus & { error?: string };

type TrackerAuthEntry = {
  status: TrackerAuthStatusWithError | null;
  isLoading: boolean;
  hasChecked: boolean;
};

type TrackerAuthStore = {
  entries: Readonly<Record<TrackerProviderId, TrackerAuthEntry>>;
  setStatus: (provider: TrackerProviderId, status: TrackerAuthStatusWithError | null) => void;
  refreshStatus: (
    trackers: TrackerAPI | undefined,
    provider: TrackerProviderId,
    options?: { force?: boolean },
  ) => Promise<TrackerAuthStatusWithError | null>;
  refreshAll: (
    trackers: TrackerAPI | undefined,
    providers: readonly TrackerProviderId[],
    options?: { force?: boolean },
  ) => Promise<void>;
  resetForRuntimeSwitch: () => void;
};

const EMPTY_ENTRY: TrackerAuthEntry = { status: null, isLoading: false, hasChecked: false };

const inFlight = new Map<TrackerProviderId, Promise<TrackerAuthStatusWithError | null>>();
const followUp = new Set<TrackerProviderId>();
let authGeneration = 0;

export const useTrackerAuthStore = create<TrackerAuthStore>((set, get) => {
  const patch = (provider: TrackerProviderId, next: Partial<TrackerAuthEntry>) => set((state) => ({
    entries: { ...state.entries, [provider]: { ...(state.entries[provider] ?? EMPTY_ENTRY), ...next } },
  }));

  return {
    entries: {},
    setStatus: (provider, status) => patch(provider, { status, hasChecked: true }),
    refreshStatus: async (trackers, provider, options) => {
      const current = get().entries[provider] ?? EMPTY_ENTRY;
      if (!trackers) return current.status;
      if (current.hasChecked && !options?.force) return current.status;
      const pending = inFlight.get(provider);
      if (pending) {
        if (options?.force) followUp.add(provider);
        return pending;
      }

      const generation = authGeneration;
      patch(provider, { isLoading: true });
      const request = (async () => {
        try {
          const status = await trackers.authStatus(provider);
          if (generation !== authGeneration) return null;
          patch(provider, { status, isLoading: false, hasChecked: true });
          return status;
        } catch (error) {
          if (generation !== authGeneration) return null;
          const message = error instanceof Error ? error.message : String(error);
          const previous = get().entries[provider]?.status ?? null;
          patch(provider, {
            status: previous ? { ...previous, error: message } : { connected: false, error: message },
            isLoading: false,
          });
          return null;
        }
      })().then(async (status) => {
        if (inFlight.get(provider) === request) inFlight.delete(provider);
        if (generation === authGeneration && followUp.delete(provider)) {
          return get().refreshStatus(trackers, provider, { force: true });
        }
        return status;
      });
      inFlight.set(provider, request);
      return request;
    },
    refreshAll: async (trackers, providers, options) => {
      const { refreshStatus } = get();
      await Promise.all(providers.map((provider) => refreshStatus(trackers, provider, options)));
    },
    resetForRuntimeSwitch: () => {
      authGeneration += 1;
      inFlight.clear();
      followUp.clear();
      set({ entries: {} });
    },
  };
});

export const useTrackerAuthEntry = (provider: TrackerProviderId | null | undefined): TrackerAuthEntry => (
  useTrackerAuthStore((state) => (provider ? state.entries[provider] : undefined) ?? EMPTY_ENTRY)
);

export const isTrackerConnected = (entry: TrackerAuthEntry | undefined): boolean => entry?.status?.connected === true;

export const currentTrackerAccountId = (entry: TrackerAuthEntry | undefined): string => {
  const status = entry?.status;
  return status?.connected ? status.account?.id ?? '' : '';
};

const hasSiteScopedAccounts = (status: TrackerAuthStatus | null | undefined): boolean => (
  Boolean(status?.connected && status.account?.instance) || Boolean(status?.accounts?.some((account) => Boolean(account.instance)))
);

export const trackerAccountIdOn = (entry: TrackerAuthEntry | undefined, instance: string | null | undefined): string => {
  if (!instance) return currentTrackerAccountId(entry);
  const status = entry?.status;
  if (!status?.connected) return '';
  const target = instance.toLowerCase();
  const current = status.account ?? null;
  if (current && current.status !== 'invalid' && current.instance?.toLowerCase() === target) return current.id;
  const matched = status.accounts?.find((account) => account.status !== 'invalid' && account.instance?.toLowerCase() === target);
  if (matched) return matched.id;
  return hasSiteScopedAccounts(status) ? '' : currentTrackerAccountId(entry);
};

export const hasValidTrackerAccount = (entry: TrackerAuthEntry | undefined, accountId: string): boolean => {
  const status = entry?.status;
  if (!status?.connected || !accountId) return false;
  if (status.account?.id === accountId && status.account.status !== 'invalid') return true;
  return Boolean(status.accounts?.some((account) => account.id === accountId && account.status !== 'invalid'));
};

export const isTrackerInstanceConnected = (entry: TrackerAuthEntry | undefined, instance?: string | null): boolean => {
  const status = entry?.status;
  if (!status?.connected) return false;
  if (!instance) return true;
  if (trackerAccountIdOn(entry, instance) !== '') return true;
  return !hasSiteScopedAccounts(status) && currentTrackerAccountId(entry) === '';
};

export const isTrackerInstanceDisconnected = (entry: TrackerAuthEntry | undefined, instance?: string | null): boolean => (
  entry?.hasChecked === true && !isTrackerInstanceConnected(entry, instance)
);

const validSiteLessAccountIds = (entry: TrackerAuthEntry | undefined): string[] => {
  const status = entry?.status;
  if (!entry?.hasChecked || !status?.connected) return [];
  const ids = new Set<string>();
  if (status.account && !status.account.instance && status.account.status !== 'invalid') {
    ids.add(status.account.id);
  }
  for (const account of status.accounts ?? []) {
    if (!account.instance && account.status !== 'invalid') ids.add(account.id);
  }
  return [...ids];
};

export const didLoseSiteLessTrackerAccount = (
  previous: TrackerAuthEntry | undefined,
  next: TrackerAuthEntry | undefined,
): boolean => {
  if (!previous?.hasChecked || !previous.status?.connected || !next?.hasChecked) return false;
  const before = validSiteLessAccountIds(previous);
  if (before.length === 0) return false;
  const after = new Set(validSiteLessAccountIds(next));
  return before.some((id) => !after.has(id));
};

export const lostSiteLessTrackerProviders = (
  previousEntries: Readonly<Record<TrackerProviderId, TrackerAuthEntry>>,
  nextEntries: Readonly<Record<TrackerProviderId, TrackerAuthEntry>>,
): Set<TrackerProviderId> => {
  const lost = new Set<TrackerProviderId>();
  for (const provider of Object.keys(previousEntries)) {
    if (didLoseSiteLessTrackerAccount(previousEntries[provider], nextEntries[provider])) {
      lost.add(provider);
    }
  }
  return lost;
};

export const watchTrackerDisconnects = (
  reads: ReadonlyArray<{ key: string; provider: TrackerProviderId; instance?: string }>,
) => {
  const obsolete = new Set<string>();
  const stop = useTrackerAuthStore.subscribe((next, previous) => {
    if (next.entries === previous.entries) return;
    const lostSiteLess = lostSiteLessTrackerProviders(previous.entries, next.entries);
    for (const { key, provider, instance } of reads) {
      if (lostSiteLess.has(provider) || isTrackerInstanceDisconnected(next.entries[provider], instance)) obsolete.add(key);
    }
  });
  return { obsolete, stop };
};

export async function refreshTrackers(trackers: TrackerAPI | undefined): Promise<void> {
  const generation = authGeneration;
  const registry = useTrackerRegistry.getState();
  await registry.refresh(trackers);
  if (generation !== authGeneration) return;
  const registryState = useTrackerRegistry.getState();
  const providers = registryState.ordered.map((descriptor) => descriptor.id);
  if (registryState.status === 'ready') {
    const active = new Set(providers);
    const auth = useTrackerAuthStore.getState();
    for (const provider of Object.keys(auth.entries)) {
      if (!active.has(provider)) auth.setStatus(provider, { connected: false });
    }
  }
  await useTrackerAuthStore.getState().refreshAll(trackers, providers, { force: true });
}
