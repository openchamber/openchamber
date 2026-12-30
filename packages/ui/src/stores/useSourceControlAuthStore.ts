import React from 'react';
import { create } from 'zustand';
import type { SourceControlAPI, SourceControlAuthStatus, SourceControlIdentity, SourceControlReadContext } from '@/lib/api/types';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { accountUsableByIdentity, isTransientSourceControlAuthStatus } from '@/lib/source-control/identity';
import { useSourceControlProviderRegistry } from '@/lib/source-control/providers/registry';
import { nodeIdOfLocation } from '@/lib/locations/location';

type ScopedIdentity = SourceControlIdentity & { directory?: string };

export const getSourceControlAuthKey = (identity: { provider: string; instance: string; directory?: string }): string => {
  const node = nodeIdOfLocation(identity.directory);
  return JSON.stringify(node ? [getRuntimeKey(), identity.provider, identity.instance, node] : [getRuntimeKey(), identity.provider, identity.instance]);
};

type SourceControlAuthEntry = {
  status: SourceControlAuthStatus | null;
  isLoading: boolean;
  hasChecked: boolean;
};

export const hasConnectedSourceControlAccount = (entries: Record<string, SourceControlAuthEntry>, directory?: string) =>
  Object.entries(entries).some(([key, { status }]) => status?.connected && key === getSourceControlAuthKey({ ...status, directory }));

type SourceControlReadContextAuthState = {
  authChecked: boolean;
  connected: boolean;
};

export const getSourceControlReadContextAuthState = (
  entry: SourceControlAuthEntry | undefined,
  context: SourceControlReadContext,
): SourceControlReadContextAuthState => ({
  authChecked: entry?.hasChecked ?? false,
  connected: entry?.hasChecked === true
    && !isTransientSourceControlAuthStatus(entry.status)
    && entry.status?.accounts?.some((account) => account.id === context.accountId && account.status === 'valid') === true,
});

type SourceControlAuthStore = {
  identities: SourceControlIdentity[];
  identitiesLoaded: boolean;
  identitiesError: string | null;
  entries: Record<string, SourceControlAuthEntry>;
  refreshInstances: (sourceControl: Pick<SourceControlAPI, 'authInstances'>, options?: { force?: boolean }) => Promise<SourceControlIdentity[]>;
  refreshAll: (sourceControl: Pick<SourceControlAPI, 'authInstances' | 'authStatus'>, options?: { force?: boolean }) => Promise<void>;
  refreshIdentityAccounts: (
    sourceControl: Pick<SourceControlAPI, 'authStatus'>,
    identities: Array<SourceControlIdentity | null | undefined>,
  ) => Promise<void>;
  setStatus: (identity: SourceControlIdentity, status: SourceControlAuthStatus | null, activatedAccountId?: string) => void;
  refreshStatus: (
    sourceControl: Pick<SourceControlAPI, 'authStatus'>,
    identity: ScopedIdentity,
    options?: { force?: boolean; recheckAfterPending?: boolean },
  ) => Promise<SourceControlAuthStatus | null>;
  resetForRuntimeSwitch: () => void;
};

export const isSourceControlKnownDisconnected = (
  { identities, identitiesLoaded, entries }: Pick<SourceControlAuthStore, 'identities' | 'identitiesLoaded' | 'entries'>,
  directory: string,
): boolean => identitiesLoaded
  && identities.every((identity) => entries[getSourceControlAuthKey({ ...identity, directory })]?.hasChecked)
  && !hasConnectedSourceControlAccount(entries, directory);

const inFlight = new Map<string, Promise<SourceControlAuthStatus | null>>();
const queuedRechecks = new WeakSet<Promise<SourceControlAuthStatus | null>>();
const inFlightTokens = new Map<string, symbol>();
const inFlightForced = new Set<string>();
const versions = new Map<string, number>();
const bumpVersion = (key: string): number => {
  const next = (versions.get(key) ?? 0) + 1;
  versions.set(key, next);
  return next;
};
let instancesInFlight: Promise<SourceControlIdentity[]> | null = null;
let instancesInFlightForced = false;
let instancesVersion = 0;
let generation = 0;

const sameIdentities = (held: readonly SourceControlIdentity[], next: readonly SourceControlIdentity[]): boolean => (
  held.length === next.length
  && held.every((identity, index) => {
    const other = next[index];
    return other !== undefined && getSourceControlAuthKey(identity) === getSourceControlAuthKey(other)
      && (identity.instanceSshUrl ?? '') === (other.instanceSshUrl ?? '')
      && (identity.instanceAliases ?? []).join('\n') === (other.instanceAliases ?? []).join('\n');
  })
);

const keepLastKnownAccounts = (
  status: SourceControlAuthStatus,
  held: SourceControlAuthStatus | null | undefined,
  activatedAccountId?: string,
): SourceControlAuthStatus => {
  if (status.connected || !isTransientSourceControlAuthStatus(status)) return status;
  const accounts = status.accounts?.length ? status.accounts : held?.accounts;
  return {
    ...status,
    accounts: activatedAccountId && accounts?.some(({ id }) => id === activatedAccountId)
      ? accounts.map((account) => ({ ...account, current: account.id === activatedAccountId }))
      : accounts,
    cli: status.cli ?? held?.cli,
  };
};

const createEntry = (): SourceControlAuthEntry => ({ status: null, isLoading: false, hasChecked: false });

export const useSourceControlAuthStore = create<SourceControlAuthStore>((set, get) => ({
  identities: [],
  identitiesLoaded: false,
  identitiesError: null,
  entries: {},
  refreshInstances: async (sourceControl, options) => {
    const current = get();
    const force = Boolean(options?.force);
    if (instancesInFlight && (!force || instancesInFlightForced)) return instancesInFlight;
    if (current.identitiesLoaded && !current.identitiesError && !options?.force) return current.identities;
    const requestGeneration = generation;
    const requestVersion = instancesVersion + 1;
    instancesVersion = requestVersion;
    set({ identitiesError: null });
    const request = (async () => {
      try {
        const answered = await sourceControl.authInstances();
        if (requestGeneration !== generation || requestVersion !== instancesVersion) return [];
        const held = get().identities;
        const identities = sameIdentities(held, answered) ? held : answered;
        set({ identities, identitiesLoaded: true, identitiesError: null });
        return identities;
      } catch (error) {
        if (requestGeneration !== generation || requestVersion !== instancesVersion) return [];
        const message = error instanceof Error ? error.message : String(error);
        set({ identitiesError: message });
        return get().identities;
      } finally {
        if (requestGeneration === generation && requestVersion === instancesVersion) {
          instancesInFlight = null;
          instancesInFlightForced = false;
        }
      }
    })();
    instancesInFlight = request;
    instancesInFlightForced = force;
    return request;
  },
  refreshAll: async (sourceControl, options) => {
    const requestGeneration = generation;
    const runtimeKey = getRuntimeKey();
    const identities = await get().refreshInstances(sourceControl, options);
    if (requestGeneration !== generation || runtimeKey !== getRuntimeKey()) return;
    await Promise.all(identities.map((identity) => get().refreshStatus(sourceControl, identity, options)));
  },
  refreshIdentityAccounts: async (sourceControl, identities) => {
    const seen = new Set<string>();
    const targets: SourceControlIdentity[] = [];
    for (const entry of identities) {
      if (!entry) continue;
      const identity = entry;
      const key = getSourceControlAuthKey(identity);
      if (seen.has(key)) continue;
      seen.add(key);
      targets.push(identity);
    }
    await Promise.all(targets.map((identity) => get().refreshStatus(sourceControl, identity, { force: true })));
  },
  setStatus: (identity, status, activatedAccountId) => {
    const key = getSourceControlAuthKey(identity);
    bumpVersion(key);
    inFlight.delete(key);
    inFlightTokens.delete(key);
    inFlightForced.delete(key);
    set((state) => ({
      entries: {
        ...state.entries,
        [key]: {
          status: status && keepLastKnownAccounts(status, state.entries[key]?.status, activatedAccountId),
          isLoading: false,
          hasChecked: true,
        },
      },
    }));
  },
  refreshStatus: async (sourceControl, identity, options) => {
    const key = getSourceControlAuthKey(identity);
    const current = get().entries[key];
    const pending = inFlight.get(key);
    if (pending && options?.recheckAfterPending) {
      if (!queuedRechecks.has(pending)) {
        queuedRechecks.add(pending);
        const requestGeneration = generation;
        const requestVersion = versions.get(key);
        void pending.then((status) => {
          if (status?.status !== 'disconnected' || requestGeneration !== generation
            || requestVersion !== versions.get(key) || key !== getSourceControlAuthKey(identity)) return;
          if (!get().identities.some((registered) => getSourceControlAuthKey(registered) === key)
            || !useSourceControlProviderRegistry.getState().byId.get(identity.provider)?.auth.login) return;
          void get().refreshStatus(sourceControl, identity, { force: true });
        });
      }
      return pending;
    }
    if (pending && (!options?.force || inFlightForced.has(key))) return pending;
    if (!pending && current?.hasChecked && !isTransientSourceControlAuthStatus(current.status) && !options?.force) return current.status;

    const requestGeneration = generation;
    const requestVersion = bumpVersion(key);
    const requestToken = Symbol(key);
    const isCurrent = () => requestGeneration === generation
      && versions.get(key) === requestVersion
      && key === getSourceControlAuthKey(identity);
    const superseded = () => inFlight.get(key) ?? (requestGeneration === generation ? get().entries[key]?.status ?? null : null);
    const request = (async () => {
      try {
        const answered = nodeIdOfLocation(identity.directory)
          ? await sourceControl.authStatus(identity, identity.directory)
          : await sourceControl.authStatus(identity);
        if (!isCurrent()) return superseded();
        const status = keepLastKnownAccounts(answered, get().entries[key]?.status);
        set((state) => ({
          entries: {
            ...state.entries,
            [key]: { status, isLoading: false, hasChecked: true },
          },
        }));
        return status;
      } catch (error) {
        if (!isCurrent()) return superseded();
        const message = error instanceof Error ? error.message : String(error);
        const status = keepLastKnownAccounts(
          { ...identity, status: 'unreachable', connected: false, message },
          get().entries[key]?.status,
        );
        set((state) => ({
          entries: {
            ...state.entries,
            [key]: { status, isLoading: false, hasChecked: true },
          },
        }));
        return null;
      } finally {
        if (inFlightTokens.get(key) === requestToken) {
          inFlightTokens.delete(key);
          inFlight.delete(key);
          inFlightForced.delete(key);
        }
      }
    })();
    inFlightTokens.set(key, requestToken);
    inFlight.set(key, request);
    if (options?.force) inFlightForced.add(key);
    else inFlightForced.delete(key);
    set((state) => ({
      entries: {
        ...state.entries,
        [key]: { ...(state.entries[key] ?? createEntry()), isLoading: true },
      },
    }));
    return request;
  },
  resetForRuntimeSwitch: () => {
    generation += 1;
    inFlight.clear();
    inFlightTokens.clear();
    versions.clear();
    inFlightForced.clear();
    instancesInFlight = null;
    instancesInFlightForced = false;
    set({ identities: [], identitiesLoaded: false, identitiesError: null, entries: {} });
  },
}));

export const useSourceControlAuthEntry = (identity: SourceControlIdentity): SourceControlAuthEntry | undefined => {
  const key = getSourceControlAuthKey(identity);
  return useSourceControlAuthStore((state) => state.entries[key]);
};

export const useConnectedAccountIds = (): ((identity: SourceControlIdentity) => string[] | null) => {
  const entries = useSourceControlAuthStore((state) => state.entries);
  const providers = useSourceControlProviderRegistry((state) => state.byId);
  return React.useCallback((identity: SourceControlIdentity) => {
    const accounts = entries[getSourceControlAuthKey(identity)]?.status?.accounts;
    const cliTransport = providers.get(identity.provider)?.auth.cliTransport ?? false;
    return accounts
      ? accounts.filter((account) => accountUsableByIdentity(account, cliTransport)).map((account) => account.id)
      : null;
  }, [entries, providers]);
};
