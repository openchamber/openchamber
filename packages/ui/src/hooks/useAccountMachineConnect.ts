import React from 'react';

import { promptAccountKeys } from '@/lib/account/accountKeysPrompt';
import { reloadAccountMachine, runMachineConnect, type MachineConnectProblem, type MachineConnector } from '@/lib/account/machineConnectFlow';
import type { AccountMachine } from '@/lib/account/machines';
import { openExternalUrl } from '@/lib/url';
import { accountActions } from '@/stores/useOpenChamberAccountStore';

export type MachineConnectState =
  | { machineId: string; phase: 'connecting' | 'approval' }
  | { machineId: string; phase: 'failed'; problem: MachineConnectProblem }
  | null;

export type AccountMachineConnect = { connectState: MachineConnectState; connect: (accountId: string, machine: AccountMachine) => void };

export function useAccountMachineConnect(connector: MachineConnector | null, onStale: () => void): AccountMachineConnect {
  const [connectState, setConnectState] = React.useState<MachineConnectState>(null);

  const connect = React.useCallback((accountId: string, machine: AccountMachine) => {
    if (!connector || !machine.instanceId) return;
    setConnectState({ machineId: machine.id, phase: 'connecting' });
    void runMachineConnect(accountId, machine, {
      grant: accountActions.connectGrant,
      connector,
      requestKeys: promptAccountKeys,
      reload: (id, target) => reloadAccountMachine(accountActions.machines, id, target),
      openApproval: (url) => void openExternalUrl(url),
    }).then((result) => {
      switch (result) {
        case 'connected':
        case 'cancelled':
          setConnectState(null);
          return;
        case 'approval':
          setConnectState({ machineId: machine.id, phase: 'approval' });
          return;
        case 'stale':
          setConnectState({ machineId: machine.id, phase: 'failed', problem: 'failed' });
          onStale();
          return;
        default:
          setConnectState({ machineId: machine.id, phase: 'failed', problem: result });
      }
    });
  }, [connector, onStale]);

  return { connectState, connect };
}
