import { describe, expect, test } from 'bun:test';

import type { AccountKeysNeed } from './accountKeysPrompt';
import { runMachineConnect, type MachineConnectDeps } from './machineConnectFlow';
import type { AccountMachine, ConnectGrantResult, MachineConnectOutcome, MachineTarget } from './machines';

const relayRoute = { kind: 'relay' as const, relayUrl: 'wss://relay.test/ws', serverId: 'server-1', hostEncPubJwk: { kty: 'EC' as const, crv: 'P-256' as const, x: 'x', y: 'y' }, sig: 'signed' };

const machine: AccountMachine = {
  source: 'account', id: 'machine-1', instanceId: 'instance-1', serverId: 'server-1', name: 'Studio Mac',
  surface: 'desktop', platform: 'macos', version: null, online: true, lastSeenAt: null, relay: 'none', current: false,
  routes: [{ kind: 'direct', label: 'lan', url: 'http://192.168.1.10:2606', sig: 'signed' }],
  routeCheck: 'verified',
};

const unchecked: AccountMachine = { ...machine, routes: [relayRoute], routeCheck: 'unchecked' };

const granted: ConnectGrantResult = { status: 'ok', grant: 'oc_grant_abc', expiresIn: 60, proof: { deviceId: 'dev_1', nonce: 'AAAAAAAAAAAAAAAAAAAAAA', at: 1, sig: 'A'.repeat(86) } };

const setup = (answers: ConnectGrantResult[], options: { keysReady?: boolean; outcome?: MachineConnectOutcome; reloaded?: AccountMachine | null } = {}) => {
  const asked: AccountKeysNeed[] = [];
  const connected: string[] = [];
  const approvals: string[] = [];
  const dialed: AccountMachine[] = [];
  const reloads: MachineTarget[] = [];
  let grants = 0;
  const deps: MachineConnectDeps = {
    grant: async () => ({ ok: true, value: answers[Math.min(grants++, answers.length - 1)] }),
    connector: async (target) => {
      connected.push(target.id);
      dialed.push(target);
      return options.outcome ?? 'connected';
    },
    requestKeys: async (_accountId, need) => {
      asked.push(need);
      return options.keysReady ?? true;
    },
    reload: async (_accountId, target) => {
      reloads.push(target);
      return options.reloaded === undefined ? { ...unchecked, routeCheck: 'verified' } : options.reloaded;
    },
    openApproval: (url) => approvals.push(url),
  };
  return { deps, asked, connected, approvals, reloads, grants: () => grants, dialed: () => dialed };
};

describe('connecting to an account machine', () => {
  test('a device without keys joins the account, then the same connect goes on', async () => {
    const run = setup([{ status: 'needs_enrolment' }, granted]);
    expect(await runMachineConnect('acc', unchecked, run.deps)).toBe('connected');
    expect(run.asked).toEqual(['enrolment']);
    expect(run.connected).toEqual(['machine-1']);
    expect(run.grants()).toBe(2);
    expect(run.reloads).toEqual([{ instanceId: 'instance-1', machineDeviceId: 'machine-1' }]);
    expect(run.dialed()[0]?.routes).toEqual([relayRoute]);
  });

  test('routes listed before this device had keys are checked again before any is dialled', async () => {
    const run = setup([granted]);
    expect(await runMachineConnect('acc', unchecked, run.deps)).toBe('connected');
    expect(run.reloads).toHaveLength(1);
    const gone = setup([granted], { reloaded: null });
    expect(await runMachineConnect('acc', unchecked, gone.deps)).toBe('failed');
    expect(gone.connected).toEqual([]);
    const stillUnchecked = setup([granted], { reloaded: unchecked });
    expect(await runMachineConnect('acc', unchecked, stillUnchecked.deps)).toBe('failed');
    expect(stillUnchecked.connected).toEqual([]);
  });

  test('a machine whose signed route failed the check is not dialled and says why', async () => {
    const run = setup([granted], { reloaded: { ...unchecked, routes: [], routeCheck: 'refused' } });
    expect(await runMachineConnect('acc', unchecked, run.deps)).toBe('route_refused');
    expect(run.connected).toEqual([]);
    const listedRefused = setup([granted]);
    expect(await runMachineConnect('acc', { ...machine, routes: [], routeCheck: 'refused' }, listedRefused.deps)).toBe('route_refused');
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
