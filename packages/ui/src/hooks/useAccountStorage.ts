import React from 'react';

import { storageApi, StorageRequestError, type AccountKeys, type SyncStatus } from '@/lib/account/storage';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';

export type AccountStorageView = {
  keys: AccountKeys[] | null;
  sync: SyncStatus | null;
  loadFailed: boolean;
  reload: () => Promise<void>;
  apply: (keys: AccountKeys[]) => void;
};

export const useAccountStorage = (enabled: boolean): AccountStorageView => {
  const [keys, setKeys] = React.useState<AccountKeys[] | null>(null);
  const [sync, setSync] = React.useState<SyncStatus | null>(null);
  const [loadFailed, setLoadFailed] = React.useState(false);
  const seq = React.useRef(0);

  const reload = React.useCallback(async () => {
    const current = ++seq.current;
    try {
      const [nextKeys, nextSync] = await Promise.all([storageApi.keys(), storageApi.syncStatus()]);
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
    void reload();
    void storageApi.refreshKeys().then((answer) => setKeys(answer.accounts)).catch(() => undefined);
    const unsubscribe = subscribeOpenchamberEvents((event) => {
      if (event.type === 'account-keys-changed') {
        seq.current += 1;
        setKeys(event.accounts);
        void storageApi.syncStatus().then(setSync).catch(() => undefined);
      } else if (event.type === 'account-sync-changed') {
        setSync((previous) => (previous ? { ...previous, configured: true, status: event.status } : previous));
      } else if (event.type === 'event-stream-ready') {
        void reload();
      }
    });
    const unsubscribeRuntime = subscribeRuntimeEndpointChanged(() => {
      setKeys(null);
      setSync(null);
      void reload();
    });
    return () => {
      unsubscribe();
      unsubscribeRuntime();
    };
  }, [enabled, reload]);

  return { keys, sync, loadFailed, reload, apply: setKeys };
};

export const useAccountStorageDraft = (keys: AccountKeys | null) => {
  const [kit, setKit] = React.useState<string | null>(null);
  const draft = keys?.draft ?? null;
  const accountId = keys?.accountId ?? null;
  React.useEffect(() => {
    if (!draft || !accountId) {
      setKit(null);
      return undefined;
    }
    let cancelled = false;
    void storageApi.draft(accountId).then((answer) => { if (!cancelled) setKit(answer.kit); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [draft, accountId]);
  return [kit, setKit] as const;
};
