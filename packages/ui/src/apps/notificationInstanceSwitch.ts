import { openExternalUrl } from '@/lib/url';
import { accountActions, useOpenChamberAccountStore } from '@/stores/useOpenChamberAccountStore';

import type { InstanceTarget } from './deepLinkNavigation';
import { connectAccountMachineWithGrant, switchToSavedAccountInstance, switchToSavedInstance, type SavedInstanceSwitchOutcome } from './mobileConnections';

const connectThroughAccount = async (instanceId: string): Promise<SavedInstanceSwitchOutcome> => {
  if (!useOpenChamberAccountStore.getState().status) await accountActions.load();
  const status = useOpenChamberAccountStore.getState().status;
  const accounts = status?.available ? status.accounts : [];
  for (const account of accounts) {
    const machines = await accountActions.machines(account.id);
    const machine = machines.ok ? machines.value.find((entry) => entry.instanceId === instanceId) : undefined;
    if (!machine) continue;
    const granted = await accountActions.connectGrant(account.id, { instanceId, machineDeviceId: machine.id });
    if (!granted.ok) return 'unavailable';
    if (granted.value.status === 'rejected' && granted.value.approvalUrl) void openExternalUrl(granted.value.approvalUrl);
    if (granted.value.status !== 'ok') return 'unavailable';
    return await connectAccountMachineWithGrant(machine, granted.value) === 'connected' ? 'switched' : 'unavailable';
  }
  return 'unavailable';
};

export const switchToNotifiedInstance = async ({ serverId, instanceId }: InstanceTarget): Promise<SavedInstanceSwitchOutcome> => {
  if (serverId) {
    const outcome = await switchToSavedInstance(serverId);
    if (outcome !== 'unavailable') return outcome;
  }
  if (!instanceId) return 'unavailable';
  const saved = await switchToSavedAccountInstance(instanceId);
  if (saved !== 'unavailable') return saved;
  return connectThroughAccount(instanceId);
};
