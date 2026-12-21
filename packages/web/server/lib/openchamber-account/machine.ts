import type { AccountApiClient, DeviceInfo, HeartbeatBody, PublicJwk } from './api-client.js';
import type { AccountStore, MachineState, SignedInAccount } from './store.js';

export const LEASE_MS = 7 * 24 * 60 * 60_000;
const FIRST_BEAT_DELAY_MS = 10_000;
const RETRY_BEAT_MS = 60_000;
const CONFLICT_RETRY_MS = 5 * 60_000;
const INSTALL_ID = /^.{8,128}$/;

export type HostEndpoints = HeartbeatBody['endpoints'];

export type RelayIdentity = { serverId: string; publicJwk: PublicJwk; sign: (message: string) => string };

export type AccountReconcile = { accountId: string; liveDeviceIds: string[]; accessEpoch: number };

export type AccountLease = { accountId: string; deviceId: string; instanceId: string | null; accessEpoch: number; liveDeviceIds: string[]; expiresAt: number };

type ActiveApi = { apiUrl: string; client: AccountApiClient };

export const ownerOf = (entries: SignedInAccount[], apiUrl: string): SignedInAccount | null =>
  entries
    .filter((entry) => entry.apiUrl === apiUrl)
    .reduce<SignedInAccount | null>((first, entry) => (!first || entry.signedInAt < first.signedInAt ? entry : first), null);

export const createMachineRuntime = ({ store, now, device, activeApi, getRelayIdentity, onReconcile, onOwnerRevoked, onChange, onSettled }: {
  store: AccountStore;
  now: () => number;
  device: Omit<DeviceInfo, 'installId'>;
  activeApi: () => ActiveApi | null;
  getRelayIdentity: () => Promise<RelayIdentity | null>;
  onReconcile: (reconcile: AccountReconcile) => void;
  onOwnerRevoked: (owner: SignedInAccount) => void;
  onChange: () => void;
  onSettled: () => void;
}) => {
  let hostEndpoints: () => Promise<HostEndpoints> = async () => ({});
  let timer: ReturnType<typeof setTimeout> | null = null;
  let beating: Promise<void> | null = null;
  let beatAgain = false;
  let stopped = true;
  let lastClaim: { token: string; at: number } | null = null;

  const owner = () => {
    const api = activeApi();
    return api ? ownerOf(store.read().accounts, api.apiUrl) : null;
  };

  const updateMachine = (token: string, change: (machine: MachineState) => MachineState) => {
    store.update((file) => ({
      ...file,
      accounts: file.accounts.map((entry) => (entry.token === token ? { ...entry, machine: change(entry.machine) } : entry)),
    }));
  };

  const schedule = (delayMs: number) => {
    if (stopped) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { void beat(); }, delayMs);
    timer.unref?.();
  };

  const claimRelay = async (api: ActiveApi, entry: SignedInAccount) => {
    const identity = await getRelayIdentity().catch(() => null);
    if (!identity) return;
    const sameServer = entry.machine.relayServerId === identity.serverId;
    if (sameServer && entry.machine.relayClaim === 'claimed') return;
    if (sameServer && entry.machine.relayClaim === 'conflict' && lastClaim?.token === entry.token && now() - lastClaim.at < CONFLICT_RETRY_MS) return;
    if (activeApi()?.apiUrl !== api.apiUrl) return;
    const ts = now();
    lastClaim = { token: entry.token, at: ts };
    const result = await api.client.relayClaim(entry.token, {
      publicKeyJwk: identity.publicJwk,
      ts,
      sig: identity.sign(`${ts}.claim.${identity.serverId}.${entry.deviceId}`),
    });
    if (result.status === 'ok') updateMachine(entry.token, (machine) => ({ ...machine, relayServerId: result.relayServerId, relayClaim: 'claimed' }));
    else if (result.status === 'claimed_by_other') updateMachine(entry.token, (machine) => ({ ...machine, relayServerId: identity.serverId, relayClaim: 'conflict' }));
    else return;
    onChange();
  };

  const beatOnce = async () => {
    const api = activeApi();
    const entry = owner();
    if (!api || !entry) return;
    const body: HeartbeatBody = {
      name: device.deviceName,
      endpoints: await hostEndpoints().catch(() => ({})),
      version: device.appVersion,
      platform: device.platform,
    };
    if (entry.installId && INSTALL_ID.test(entry.installId)) body.installId = entry.installId;
    if (activeApi()?.apiUrl !== api.apiUrl) return;
    const result = await api.client.heartbeat(entry.token, body);
    if (result.status === 'revoked') {
      onOwnerRevoked(entry);
      schedule(FIRST_BEAT_DELAY_MS);
      return;
    }
    if (owner()?.token !== entry.token) {
      beatAgain = true;
      return;
    }
    if (result.status !== 'ok') {
      schedule(RETRY_BEAT_MS);
      return;
    }
    const { answer } = result;
    const changedInstance = entry.machine.instanceId !== answer.instance.id;
    updateMachine(entry.token, (machine) => ({
      ...machine,
      instanceId: answer.instance.id,
      lastHeartbeatAt: now(),
      accessEpoch: answer.owner.accessEpoch,
      liveDeviceIds: answer.liveDeviceIds,
      pushDevicesVersion: answer.pushDevicesVersion,
    }));
    onReconcile({ accountId: entry.accountId, liveDeviceIds: answer.liveDeviceIds, accessEpoch: answer.owner.accessEpoch });
    if (changedInstance) {
      onChange();
      beatAgain = true;
    }
    const latest = store.read().accounts.find((item) => item.token === entry.token);
    if (latest) await claimRelay(api, latest);
    schedule(answer.nextHeartbeatSec * 1000);
  };

  const beatUntilSettled = async () => {
    do {
      beatAgain = false;
      await beatOnce().catch((error) => {
        console.warn('[openchamber-account] heartbeat failed:', error instanceof Error ? error.message : error);
        schedule(RETRY_BEAT_MS);
      });
    } while (beatAgain);
    onSettled();
  };

  const beat = () => {
    if (beating) beatAgain = true;
    beating ??= beatUntilSettled().finally(() => { beating = null; });
    return beating;
  };

  return {
    beat,
    owner,
    setHostEndpoints(provider: () => Promise<HostEndpoints>) {
      hostEndpoints = provider;
      schedule(0);
    },
    lease(): AccountLease | null {
      const entry = owner();
      if (!entry || entry.machine.lastHeartbeatAt === null || entry.machine.accessEpoch === null) return null;
      if (now() - entry.machine.lastHeartbeatAt > LEASE_MS) return null;
      return {
        accountId: entry.accountId,
        deviceId: entry.deviceId,
        instanceId: entry.machine.instanceId,
        accessEpoch: entry.machine.accessEpoch,
        liveDeviceIds: entry.machine.liveDeviceIds,
        expiresAt: entry.machine.lastHeartbeatAt + LEASE_MS,
      };
    },
    start() {
      stopped = false;
      schedule(FIRST_BEAT_DELAY_MS);
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
};

export type MachineRuntime = ReturnType<typeof createMachineRuntime>;
