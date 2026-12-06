import { useAccountMachineConnect, type MachineConnectState } from '@/hooks/useAccountMachineConnect';
import type { AccountMachineLists } from '@/hooks/useAccountMachines';
import type { MachineConnector } from '@/lib/account/machineConnectFlow';
import { isConnectable, type AccountMachine } from '@/lib/account/machines';

export interface AccountWindowAction {
  open: () => void;
  disabled: boolean;
  state: MachineConnectState;
}

export function useAccountWindows(lists: AccountMachineLists['lists'], reload: () => void, connector: MachineConnector | null): (serverId: string | null | undefined) => AccountWindowAction | null {
  const { connectState, connect } = useAccountMachineConnect(connector, reload);
  const targets = new Map<string, { accountId: string; machine: AccountMachine }>();
  for (const { accountId, state } of lists) {
    if (state.status !== 'ready') continue;
    for (const machine of state.machines) {
      if (machine.serverId && isConnectable(machine) && !targets.has(machine.serverId)) targets.set(machine.serverId, { accountId, machine });
    }
  }
  return (serverId) => {
    const target = serverId ? targets.get(serverId) : undefined;
    if (!target || !connector) return null;
    return {
      open: () => connect(target.accountId, target.machine),
      disabled: connectState?.phase === 'connecting',
      state: connectState?.machineId === target.machine.id ? connectState : null,
    };
  };
}
