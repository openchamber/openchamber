import { describe, expect, test } from 'bun:test';

import type { AccountKeysNeed } from './accountKeysPrompt';
import { runMachineConnect, type MachineConnectDeps } from './machineConnectFlow';
import type { AccountMachine, ConnectGrantResult, MachineConnectOutcome } from './machines';

const machine: AccountMachine = {
  source: 'account', id: 'machine-1', instanceId: 'instance-1', serverId: 'server-1', name: 'Studio Mac',
  surface: 'desktop', platform: 'macos', version: null, online: true, lastSeenAt: null, relay: 'none', current: false,
  routes: [{ kind: 'direct', label: 'lan', url: 'http://192.168.1.10:2606' }],
};

const granted: ConnectGrantResult = { status: 'ok', grant: 'oc_grant_abc', expiresIn: 60, proof: { deviceId: 'dev_1', nonce: 'AAAAAAAAAAAAAAAAAAAAAA', at: 1, sig: 'A'.repeat(86) } };

const setup = (answers: ConnectGrantResult[], options: { keysReady?: boolean; outcome?: MachineConnectOutcome } = {}) => {
  const asked: AccountKeysNeed[] = [];
  const connected: string[] = [];
  const approvals: string[] = [];
  let grants = 0;
  const deps: MachineConnectDeps = {
    grant: async () => ({ ok: true, value: answers[Math.min(grants++, answers.length - 1)] }),
    connector: async (target) => {
      connected.push(target.id);
      return options.outcome ?? 'connected';
    },
    requestKeys: async (_accountId, need) => {
      asked.push(need);
      return options.keysReady ?? true;
    },
    openApproval: (url) => approvals.push(url),
  };
  return { deps, asked, connected, approvals, grants: () => grants };
};

describe('connecting to an account machine', () => {
  test('a device without keys joins the account, then the same connect goes on', async () => {
    const run = setup([{ status: 'needs_enrolment' }, granted]);
    expect(await runMachineConnect('acc', machine, run.deps)).toBe('connected');
    expect(run.asked).toEqual(['enrolment']);
    expect(run.connected).toEqual(['machine-1']);
    expect(run.grants()).toBe(2);
  });

  test('an account without storage sets it up first, then connects', async () => {
    const run = setup([{ status: 'needs_setup' }, granted]);
    expect(await runMachineConnect('acc', machine, run.deps)).toBe('connected');
    expect(run.asked).toEqual(['setup']);
  });

  test('cancelling the enrolment leaves the machine untouched', async () => {
    const run = setup([{ status: 'needs_enrolment' }, granted], { keysReady: false });
    expect(await runMachineConnect('acc', machine, run.deps)).toBe('cancelled');
    expect(run.connected).toEqual([]);
    expect(run.grants()).toBe(1);
  });

  test('keys that still are not enough after joining fail instead of asking again', async () => {
    const run = setup([{ status: 'needs_enrolment' }]);
    expect(await runMachineConnect('acc', machine, run.deps)).toBe('failed');
    expect(run.asked).toEqual(['enrolment']);
  });

  test('the machine refusing the device proof keeps its reason', async () => {
    for (const outcome of ['machine_not_enrolled', 'device_not_member', 'bad_proof'] as const) {
      expect(await runMachineConnect('acc', machine, setup([granted], { outcome }).deps)).toBe(outcome);
    }
    expect(await runMachineConnect('acc', machine, setup([granted], { outcome: 'unreachable' }).deps)).toBe('failed');
  });

  test('a connect the account must approve opens the approval page', async () => {
    const run = setup([{ status: 'rejected', code: 'approval_required', approvalUrl: 'https://openchamber.dev/approve' }]);
    expect(await runMachineConnect('acc', machine, run.deps)).toBe('approval');
    expect(run.approvals).toEqual(['https://openchamber.dev/approve']);
    expect(await runMachineConnect('acc', machine, setup([{ status: 'rejected', code: 'gone', approvalUrl: null }]).deps)).toBe('stale');
  });
});
