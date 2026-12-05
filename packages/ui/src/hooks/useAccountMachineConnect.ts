import React from 'react';

import type { AccountMachine, MachineConnectOutcome } from '@/lib/account/machines';
import { openExternalUrl } from '@/lib/url';
import { accountActions } from '@/stores/useOpenChamberAccountStore';

export type MachineConnector = (machine: AccountMachine, grant: string) => Promise<MachineConnectOutcome>;

export type MachineConnectState = { machineId: string; phase: 'connecting' | 'approval' | 'failed' } | null;

export type AccountMachineConnect = { connectState: MachineConnectState; connect: (machine: AccountMachine) => void };

export function useAccountMachineConnect(accountId: string, connector: MachineConnector | null, onStale: () => void): AccountMachineConnect {
  const [connectState, setConnectState] = React.useState<MachineConnectState>(null);

  const connect = React.useCallback((machine: AccountMachine) => {
    const instanceId = machine.instanceId;
    if (!connector || !instanceId) return;
    const fail = () => setConnectState({ machineId: machine.id, phase: 'failed' });
    setConnectState({ machineId: machine.id, phase: 'connecting' });
    void (async () => {
      const granted = await accountActions.connectGrant(accountId, instanceId);
      if (!granted.ok || granted.value.status === 'not_signed_in') return fail();
      if (granted.value.status === 'rejected') {
        if (!granted.value.approvalUrl) {
          fail();
          onStale();
          return;
        }
        void openExternalUrl(granted.value.approvalUrl);
        setConnectState({ machineId: machine.id, phase: 'approval' });
        return;
      }
      const outcome = await connector(machine, granted.value.grant).catch((): MachineConnectOutcome => 'unreachable');
      if (outcome === 'connected') setConnectState(null);
      else fail();
    })();
  }, [accountId, connector, onStale]);

  return { connectState, connect };
}
