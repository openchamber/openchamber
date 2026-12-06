import React from 'react';

import type { AccountMachine } from '@/lib/account/machines';
import { accountActions } from '@/stores/useOpenChamberAccountStore';

export type AccountMachinesState =
  | { status: 'loading' }
  | { status: 'ready'; machines: AccountMachine[] }
  | { status: 'failed' };

export type AccountMachinesLoad = { state: AccountMachinesState; reload: () => void };

export function useAccountMachines(accountId: string | null): AccountMachinesLoad {
  const [state, setState] = React.useState<AccountMachinesState>({ status: 'loading' });
  const [revision, setRevision] = React.useState(0);

  React.useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    void accountActions.machines(accountId).then((result) => {
      if (cancelled) return;
      setState(result.ok ? { status: 'ready', machines: result.value } : { status: 'failed' });
    });
    return () => {
      cancelled = true;
    };
  }, [accountId, revision]);

  const reload = React.useCallback(() => setRevision((value) => value + 1), []);
  return { state, reload };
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
