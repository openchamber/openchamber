export type NamespaceSyncState =
  | 'disabled' | 'blocked-by-policy' | 'retired' | 'needs-choice' | 'idle' | 'dirty' | 'syncing'
  | 'conflict' | 'needs-confirmation' | 'needs-update' | 'error';

export type NamespaceStatus = {
  state: NamespaceSyncState;
  lastSyncedAt: number | null;
  pending: number;
  conflicts: { key: string; title: string }[];
  deferred: { key: string; title: string; reason: string }[];
  skipped: { key: string; title: string; reason: 'too-large' | 'quota' | 'machine-bound' }[];
  rejected: { oid: string; reason: string }[];
  pendingDeletes: { token: string; keys: string[] } | null;
  error: { code: string; message: string; at: number } | null;
};

export type SyncStatusSnapshot = {
  state: 'idle' | 'syncing' | 'error' | 'paused';
  lastSyncedAt: number | null;
  namespaces: Record<string, NamespaceStatus>;
};

const STATUS_INTERVAL_MS = 1000;

const initial = (): NamespaceStatus => ({
  state: 'idle', lastSyncedAt: null, pending: 0, conflicts: [], deferred: [], skipped: [], rejected: [], pendingDeletes: null, error: null,
});

export const createStatusBoard = (namespaces: string[], now: () => number, onStatus?: (status: SyncStatusSnapshot) => void) => {
  const statuses = new Map(namespaces.map((namespace) => [namespace, initial()]));
  let lastEmit = 0;
  let scheduled: ReturnType<typeof setTimeout> | null = null;

  const snapshot = (): SyncStatusSnapshot => {
    const values = [...statuses.values()];
    const synced = values.map((status) => status.lastSyncedAt).filter((value): value is number => value !== null);
    return {
      state: values.some((status) => status.state === 'syncing') ? 'syncing' : values.some((status) => status.state === 'error') ? 'error' : 'idle',
      lastSyncedAt: synced.length > 0 ? Math.max(...synced) : null,
      namespaces: Object.fromEntries(statuses),
    };
  };

  const emit = () => {
    if (!onStatus) return;
    const wait = lastEmit + STATUS_INTERVAL_MS - now();
    if (wait <= 0) {
      lastEmit = now();
      onStatus(snapshot());
      return;
    }
    scheduled ??= setTimeout(() => {
      scheduled = null;
      lastEmit = now();
      onStatus(snapshot());
    }, wait);
  };

  return {
    set(namespace: string, update: Partial<NamespaceStatus>) {
      const current = statuses.get(namespace) ?? initial();
      const keepsDeletes = update.state === undefined || update.state === 'needs-confirmation';
      const keepsError = update.state === undefined || update.state === 'syncing';
      statuses.set(namespace, { ...current, error: keepsError ? current.error : null, pendingDeletes: keepsDeletes ? current.pendingDeletes : null, ...update });
      emit();
    },
    snapshot,
    namespacesIn: (state: NamespaceSyncState) => [...statuses].filter(([, status]) => status.state === state).map(([namespace]) => namespace),
  };
};
