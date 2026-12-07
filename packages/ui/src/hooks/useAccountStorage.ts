import React from 'react';

import { accountStorageBackend, StorageRequestError, type AccountKeys, type AccountStorageBackend, type SyncStatus } from '@/lib/account/storage';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';

export type AccountStorageView = {
  backend: AccountStorageBackend | null;
  keys: AccountKeys[] | null;
  sync: SyncStatus | null;
  loadFailed: boolean;
  reload: () => Promise<void>;
  apply: (keys: AccountKeys[]) => void;
};

export const useAccountStorage = (enabled: boolean): AccountStorageView => {
  const [backend, setBackend] = React.useState<AccountStorageBackend | null>(null);
  const [keys, setKeys] = React.useState<AccountKeys[] | null>(null);
  const [sync, setSync] = React.useState<SyncStatus | null>(null);
  const [loadFailed, setLoadFailed] = React.useState(false);
  const seq = React.useRef(0);

  const reload = React.useCallback(async () => {
    const current = ++seq.current;
    try {
      const target = await accountStorageBackend();
      setBackend(target);
      const [nextKeys, nextSync] = await Promise.all([target.keys(), target.syncStatus()]);
      if (current !== seq.current) return;
      setKeys(nextKeys.accounts);
      setSync(nextSync);
      setLoadFailed(false);
    } catch (error) {
      if (current === seq.current) setLoadFailed(!(error instanceof StorageRequestError && error.code === 'not_launched'));
    }
  }, []);

  React.useEffect(() => {
    if (!enabled) return undefined;
    let unsubscribe: (() => void) | null = null;
    let cancelled = false;
    void reload();
    void accountStorageBackend().then((target) => {
      if (cancelled) return;
      setBackend(target);
      void target.refreshKeys().then((answer) => setKeys(answer.accounts)).catch(() => undefined);
      unsubscribe = target.subscribe({
        keys: (accounts) => {
          seq.current += 1;
          setKeys(accounts);
          void target.syncStatus().then(setSync).catch(() => undefined);
        },
        sync: (status) => setSync((previous) => (previous ? { ...previous, configured: true, status } : previous)),
        stale: () => { void reload(); },
      });
    });
    const unsubscribeRuntime = subscribeRuntimeEndpointChanged(() => {
      setKeys(null);
      setSync(null);
      void reload();
    });
    return () => {
      cancelled = true;
      unsubscribe?.();
      unsubscribeRuntime();
    };
  }, [enabled, reload]);

  return { backend, keys, sync, loadFailed, reload, apply: setKeys };
};

export const useAccountStorageDraft = (backend: AccountStorageBackend | null, keys: AccountKeys | null) => {
  const [kit, setKit] = React.useState<string | null>(null);
  const draft = keys?.draft ?? null;
  const accountId = keys?.accountId ?? null;
  React.useEffect(() => {
    if (!backend || !draft || !accountId) {
      setKit(null);
      return undefined;
    }
    let cancelled = false;
    void backend.draft(accountId).then((answer) => { if (!cancelled) setKit(answer.kit); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [backend, draft, accountId]);
  return [kit, setKit] as const;
};
