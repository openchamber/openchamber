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
