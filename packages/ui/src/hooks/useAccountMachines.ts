import React from 'react';

import type { AccountMachine } from '@/lib/account/machines';
import { accountActions } from '@/stores/useOpenChamberAccountStore';

export type AccountMachinesState =
  | { status: 'loading' }
  | { status: 'ready'; machines: AccountMachine[] }
  | { status: 'failed' };

export function useAccountMachines(accountId: string) {
  const { lists, reload } = useAccountMachineLists([accountId]);
  return { state: lists[0]?.state ?? { status: 'loading' as const }, reload };
}

export type AccountMachineLists = { lists: ReadonlyArray<{ accountId: string; state: AccountMachinesState }>; reload: () => void };

export function useAccountMachineLists(accountIds: readonly string[]): AccountMachineLists {
  const key = accountIds.join('\n');
  const [states, setStates] = React.useState<ReadonlyMap<string, AccountMachinesState>>(new Map());
  const [revision, setRevision] = React.useState(0);

  React.useEffect(() => {
    const ids = key ? key.split('\n') : [];
    let cancelled = false;
    for (const id of ids) {
      void accountActions.machines(id).then((result) => {
        if (cancelled) return;
        setStates((current) => new Map(current).set(id, result.ok ? { status: 'ready', machines: result.value } : { status: 'failed' }));
      });
    }
    return () => {
      cancelled = true;
    };
  }, [key, revision]);

  const reload = React.useCallback(() => setRevision((value) => value + 1), []);
  const lists = accountIds.map((accountId) => ({ accountId, state: states.get(accountId) ?? { status: 'loading' as const } }));
  return { lists, reload };
}
