import type { AccountActionResult } from '@/stores/useOpenChamberAccountStore';

import type { AccountKeysNeed } from './accountKeysPrompt';
import type { AccountMachine, ConnectGrantResult, MachineConnectOutcome, MachineGrant, MachineRefusal, MachineTarget } from './machines';

export type MachineConnector = (machine: AccountMachine, granted: MachineGrant) => Promise<MachineConnectOutcome>;

export type MachineConnectProblem = 'failed' | MachineRefusal;

export type MachineConnectResult = 'connected' | 'cancelled' | 'approval' | 'stale' | MachineConnectProblem;

export type MachineConnectDeps = {
  grant: (accountId: string, target: MachineTarget) => Promise<AccountActionResult<ConnectGrantResult>>;
  connector: MachineConnector;
  requestKeys: (accountId: string, need: AccountKeysNeed) => Promise<boolean>;
  openApproval: (url: string) => void;
};

const keysNeedOf = (status: ConnectGrantResult['status']): AccountKeysNeed | null => {
  if (status === 'needs_enrolment') return 'enrolment';
  if (status === 'needs_setup') return 'setup';
  return null;
};

const problemOf = (outcome: MachineConnectOutcome): MachineConnectResult => {
  if (outcome === 'connected') return 'connected';
  if (outcome === 'unreachable' || outcome === 'rejected') return 'failed';
  return outcome;
};

export const runMachineConnect = async (accountId: string, machine: AccountMachine, deps: MachineConnectDeps): Promise<MachineConnectResult> => {
  const instanceId = machine.instanceId;
  if (!instanceId) return 'failed';
  const target = { instanceId, machineDeviceId: machine.id };
  let askedForKeys = false;
  for (;;) {
    const granted = await deps.grant(accountId, target);
    if (!granted.ok) return 'failed';
    const answer = granted.value;
    if (answer.status === 'ok') return problemOf(await deps.connector(machine, answer).catch((): MachineConnectOutcome => 'unreachable'));
    if (answer.status === 'rejected') {
      if (!answer.approvalUrl) return 'stale';
      deps.openApproval(answer.approvalUrl);
      return 'approval';
    }
    const need = keysNeedOf(answer.status);
    if (!need || askedForKeys) return 'failed';
    askedForKeys = true;
    if (!await deps.requestKeys(accountId, need)) return 'cancelled';
  }
};
