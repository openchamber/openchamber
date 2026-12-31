import { binding } from '../../native.js';
import type { createMachineRuntime as Machine, ownerOf as Owner, HostEndpoints, AccountLease } from '../../../contracts/lib/openchamber-account/machine.js';
import type { SignedInAccount, MachineState } from '../../../contracts/lib/openchamber-account/store.js';
import type { HeartbeatBody } from '../../../contracts/lib/openchamber-account/api-client.js';

export const LEASE_MS = 604800000;
export const ownerOf = binding<typeof Owner>('core.owner');
type Options = Parameters<typeof Machine>[0];
type Active = NonNullable<ReturnType<Options['activeApi']>>;
const lease = binding<(account: SignedInAccount | null, clock: () => number) => AccountLease | null>('core.lease');
const afterBeat = binding<(result: Awaited<ReturnType<Active['client']['heartbeat']>>, account: SignedInAccount, owner: () => SignedInAccount | null) =>
  'revoke' | 'again' | 'retry' | 'renew' | 'changed'>('core.afterBeat');
type Claim = { token: string; at: number };
const shouldClaim = binding<(account: SignedInAccount, server: string, last: Claim | undefined, clock: () => number) => boolean>('core.shouldClaim');

export const createMachineRuntime: typeof Machine = ({
  store, now, device, activeApi, getRelayIdentity, onReconcile, onOwnerRevoked, onChange, onSettled,
}) => {
  let endpoints: () => Promise<HostEndpoints> = async () => ({});
  let scheduled: NodeJS.Timeout | undefined;
  let enabled = false;
  let inflight: Promise<void> | undefined;
  let repeat = false;
  let last: Claim | undefined;

  function owner() {
    const api = activeApi();
    return api && ownerOf(store.read().accounts, api.apiUrl);
  }
  function schedule(ms: number) {
    if (!enabled) return;
    clearTimeout(scheduled);
    scheduled = setTimeout(() => { void beat(); }, ms);
    scheduled.unref?.();
  }
  function update(token: string, fields: Partial<MachineState>) {
    store.update(file => ({
      ...file,
      accounts: file.accounts.map(row => row.token === token ? { ...row, machine: { ...row.machine, ...fields } } : row),
    }));
  }
  async function claim(api: Active, account: SignedInAccount) {
    const identity = await getRelayIdentity().catch(() => null);
    if (!identity || !shouldClaim(account, identity.serverId, last, now) || activeApi()?.apiUrl !== api.apiUrl) return;
    const ts = now();
    last = { token: account.token, at: ts };
    const reply = await api.client.relayClaim(account.token, {
      publicKeyJwk: identity.publicJwk, ts, sig: identity.sign(`${ts}.claim.${identity.serverId}.${account.deviceId}`),
    });
    if (reply.status === 'ok') update(account.token, { relayServerId: reply.relayServerId, relayClaim: 'claimed' });
    else if (reply.status === 'claimed_by_other') update(account.token, { relayServerId: identity.serverId, relayClaim: 'conflict' });
    else return;
    onChange();
  }
  async function heartbeat() {
    const api = activeApi();
    const account = owner();
    if (!api || !account) return;
    const body: HeartbeatBody = {
      name: device.deviceName, endpoints: await endpoints().catch(() => ({})),
      version: device.appVersion, platform: device.platform,
    };
    if (account.installId && /^.{8,128}$/.test(account.installId)) body.installId = account.installId;
    if (activeApi()?.apiUrl !== api.apiUrl) return;
    const result = await api.client.heartbeat(account.token, body);
    const action = afterBeat(result, account, owner);
    if (action === 'revoke') {
      onOwnerRevoked(account);
      return schedule(10000);
    }
    if (action === 'again') {
      repeat = true;
      return;
    }
    if (result.status !== 'ok') return schedule(60000);
    const { instance, liveDeviceIds, owner: { accessEpoch }, pushDevicesVersion, nextHeartbeatSec } = result.answer;
    update(account.token, { instanceId: instance.id, lastHeartbeatAt: now(), accessEpoch, liveDeviceIds, pushDevicesVersion });
    onReconcile({ accountId: account.accountId, liveDeviceIds, accessEpoch });
    if (action === 'changed') {
      onChange();
      repeat = true;
    }
    const latest = store.read().accounts.find(row => row.token === account.token);
    if (latest) await claim(api, latest);
    schedule(nextHeartbeatSec * 1000);
  }
  async function settle() {
    do {
      repeat = false;
      await heartbeat().catch(error => {
        console.warn('[openchamber-account] heartbeat failed:', error instanceof Error ? error.message : error);
        schedule(60000);
      });
    } while (repeat);
    onSettled();
  }
  function beat() {
    if (inflight) repeat = true;
    inflight ??= settle().finally(() => { inflight = undefined; });
    return inflight;
  }
  return {
    beat, owner,
    lease: () => lease(owner(), now),
    setHostEndpoints(provider) { endpoints = provider; schedule(0); },
    start() { enabled = true; schedule(10000); },
    stop() { enabled = false; clearTimeout(scheduled); },
  };
};
