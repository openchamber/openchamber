import { promptAccountKeys } from '@/lib/account/accountKeysPrompt';
import { reloadAccountMachine, runMachineConnect } from '@/lib/account/machineConnectFlow';
import { hasActiveDirtyGuestPage, requestGuestPageLeave } from '@/lib/guests/page-dirty';
import { openExternalUrl } from '@/lib/url';
import { accountActions, useOpenChamberAccountStore } from '@/stores/useOpenChamberAccountStore';

import type { InstanceTarget } from './deepLinkNavigation';
import { connectAccountMachineWithGrant, findActiveConnection, pushServerIdOf, switchToSavedAccountInstance, switchToSavedInstance, type SavedInstanceSwitchOutcome } from './mobileConnections';

const connectThroughAccount = async (instanceId: string): Promise<SavedInstanceSwitchOutcome> => {
  if (!useOpenChamberAccountStore.getState().status) await accountActions.load();
  const status = useOpenChamberAccountStore.getState().status;
  const accounts = status?.available ? status.accounts : [];
  for (const account of accounts) {
    const machines = await accountActions.machines(account.id);
    const machine = machines.ok ? machines.value.find((entry) => entry.instanceId === instanceId) : undefined;
    if (!machine) continue;
    const result = await runMachineConnect(account.id, machine, {
      grant: accountActions.connectGrant,
      connector: connectAccountMachineWithGrant,
      requestKeys: promptAccountKeys,
      reload: (id, target) => reloadAccountMachine(accountActions.machines, id, target),
      openApproval: (url) => void openExternalUrl(url),
    });
    return result === 'connected' ? 'switched' : 'unavailable';
  }
  return 'unavailable';
};

export const activeServerTarget = (): InstanceTarget | null => {
  const active = findActiveConnection();
  return active ? { serverId: pushServerIdOf(active) ?? undefined, instanceId: active.instanceId ?? undefined } : null;
};

export const activeServerIsNot = ({ serverId, instanceId }: InstanceTarget): boolean => {
  const active = findActiveConnection();
  if (!active || (instanceId && active.instanceId === instanceId)) return false;
  const activeServerId = pushServerIdOf(active);
  if (serverId && activeServerId) return activeServerId !== serverId;
  return Boolean(instanceId && active.instanceId && active.instanceId !== instanceId);
};

const isActiveServer = ({ serverId, instanceId }: InstanceTarget): boolean => {
  const active = findActiveConnection();
  if (!active) return false;
  return Boolean(serverId && pushServerIdOf(active) === serverId) || Boolean(instanceId && active.instanceId === instanceId);
};

export const switchToNotifiedInstance = async (target: InstanceTarget): Promise<SavedInstanceSwitchOutcome> => {
  if (hasActiveDirtyGuestPage() && !isActiveServer(target)) {
    const leaveDecision = await requestGuestPageLeave();
    if (!leaveDecision.allowed) return 'unavailable';
  }
  const { serverId, instanceId } = target;
  if (serverId) {
    const outcome = await switchToSavedInstance(serverId);
    if (outcome !== 'unavailable') return outcome;
  }
  if (!instanceId) return 'unavailable';
  const saved = await switchToSavedAccountInstance(instanceId);
  if (saved !== 'unavailable') return saved;
  return connectThroughAccount(instanceId);
};
