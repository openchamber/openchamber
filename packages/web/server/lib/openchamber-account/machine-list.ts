import type { AccountDevice, AccountInstance, PublicJwk } from './api-client.js';

const ONLINE_WINDOW_SEC = 15 * 60;

export type MachineRoute =
  | { kind: 'direct'; label: 'lan'; url: string; sig: string | null }
  | { kind: 'relay'; relayUrl: string; serverId: string; hostEncPubJwk: PublicJwk; sig: string | null };

export type AccountMachine = {
  source: 'account';
  id: string;
  instanceId: string | null;
  serverId: string | null;
  name: string;
  surface: 'desktop' | 'server' | 'mobile' | 'browser';
  platform: string | null;
  version: string | null;
  online: boolean;
  lastSeenAt: number | null;
  relay: 'connected' | 'claimed' | 'none';
  current: boolean;
  routes: MachineRoute[];
};

const surfaceOf = (kind: string): AccountMachine['surface'] => {
  if (kind === 'desktop' || kind === 'mobile' || kind === 'browser') return kind;
  return 'server';
};

const routesOf = (instance: AccountInstance): MachineRoute[] => {
  const routes: MachineRoute[] = [];
  if (instance.endpoints.lanUrl) routes.push({ kind: 'direct', label: 'lan', url: instance.endpoints.lanUrl, sig: instance.endpoints.lanSig ?? null });
  const relay = instance.endpoints.relayRoute;
  if (relay && instance.relayServerId) routes.push({ kind: 'relay', relayUrl: relay.relayUrl, serverId: instance.relayServerId, hostEncPubJwk: relay.hostEncPubJwk, sig: relay.sig });
  return routes;
};

export const toMachineList = (instances: AccountInstance[], devices: AccountDevice[], selfDeviceId: string): AccountMachine[] => {
  const nowSec = Math.floor(Date.now() / 1000);
  const byDevice = new Map(instances.map((instance) => [instance.deviceId, instance]));
  const machines = devices.map((device): AccountMachine => {
    const instance = byDevice.get(device.id) ?? null;
    byDevice.delete(device.id);
    const lastSeenAt = instance?.lastSeenAt ?? device.lastSeenAt;
    return {
      source: 'account',
      id: device.id,
      instanceId: instance?.id ?? null,
      serverId: instance?.relayServerId ?? null,
      name: instance?.name ?? device.name ?? device.model ?? device.platform ?? device.kind,
      surface: surfaceOf(device.kind),
      platform: instance?.platform ?? device.platform,
      version: instance?.version ?? device.appVersion,
      online: instance ? instance.online : lastSeenAt !== null && nowSec - lastSeenAt < ONLINE_WINDOW_SEC,
      lastSeenAt,
      relay: instance?.endpoints.relay ? 'connected' : instance?.relayServerId ? 'claimed' : 'none',
      current: device.id === selfDeviceId,
      routes: instance ? routesOf(instance) : [],
    };
  });
  return machines.sort((a, b) => Number(b.instanceId !== null) - Number(a.instanceId !== null) || Number(b.online) - Number(a.online) || (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0));
};
