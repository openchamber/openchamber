import type { AccountApiClient, AccountPushDevice, AccountPushNotification, AccountPushResults } from './api-client.js';

type OwnerApi = { client: AccountApiClient; token: string; instanceId: string | null; pushDevicesVersion: string | null };

export type AccountPushTargets = { instanceId: string; devices: AccountPushDevice[] };

export type AccountPush = {
  targets: () => Promise<AccountPushTargets | null>;
  send: (notifications: AccountPushNotification[]) => Promise<AccountPushResults | null>;
  clear: (clear: { deviceIds: string[]; tags: string[]; badge?: number }) => Promise<AccountPushResults | null>;
};

export const createAccountPush = (ownerApi: () => OwnerApi | null): AccountPush => {
  let cached: { token: string; version: string; targets: AccountPushTargets } | null = null;

  return {
    async targets() {
      const owner = ownerApi();
      if (!owner?.instanceId) return null;
      if (cached && cached.token === owner.token && cached.version === owner.pushDevicesVersion && cached.targets.instanceId === owner.instanceId) return cached.targets;
      const result = await owner.client.pushDevices(owner.token);
      if (result.status !== 'ok') return null;
      const targets = { instanceId: owner.instanceId, devices: result.devices };
      cached = { token: owner.token, version: result.version, targets };
      return targets;
    },
    async send(notifications) {
      const owner = ownerApi();
      if (!owner || notifications.length === 0) return null;
      const result = await owner.client.pushSend(owner.token, notifications);
      return result.status === 'ok' ? result.results : null;
    },
    async clear(clear) {
      const owner = ownerApi();
      if (!owner || clear.deviceIds.length === 0) return null;
      const result = await owner.client.pushClear(owner.token, clear);
      return result.status === 'ok' ? result.results : null;
    },
  };
};
