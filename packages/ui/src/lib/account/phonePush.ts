import type { PushSealPublicJwk } from '@/apps/mobilePushSealKey';

export type PushTarget = { token: string; platform: 'ios' | 'android'; apnsEnv?: 'sandbox' | 'production' };

type PushDeviceBody = { token: string; platform: 'ios' | 'android'; sealPublicJwk: PushSealPublicJwk; apnsEnv?: 'sandbox' | 'production' };

type SignedInDevice = { deviceId: string; token: string };

export type PhonePushDeps = {
  notificationsEnabled: () => boolean;
  apiUrl: () => Promise<string | null>;
  devices: (apiUrl: string) => Promise<SignedInDevice[]>;
  sealPublicJwk: () => Promise<PushSealPublicJwk | null>;
  writeSealDeviceIds: (deviceIds: string[]) => Promise<void>;
  call: (apiUrl: string, method: 'PUT' | 'DELETE', token: string, body: PushDeviceBody | null) => Promise<number | null>;
};

export const createPhonePush = (deps: PhonePushDeps) => {
  let queue: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => undefined);
    return next;
  };
  const register = async (device: PushTarget): Promise<number | undefined> => {
    if (!deps.notificationsEnabled()) return undefined;
    const apiUrl = await deps.apiUrl();
    const sealPublicJwk = await deps.sealPublicJwk();
    if (!apiUrl || !sealPublicJwk) return undefined;
    const devices = await deps.devices(apiUrl);
    let registered = 0;
    for (const entry of devices) {
      const body: PushDeviceBody = { token: device.token, platform: device.platform, sealPublicJwk };
      if (device.apnsEnv) body.apnsEnv = device.apnsEnv;
      if (await deps.call(apiUrl, 'PUT', entry.token, body) === 200) registered += 1;
    }
    await deps.writeSealDeviceIds(devices.map((entry) => entry.deviceId)).catch(() => undefined);
    return registered;
  };
  const unregister = async (): Promise<boolean> => {
    const apiUrl = await deps.apiUrl();
    if (!apiUrl) return true;
    const devices = await deps.devices(apiUrl);
    const statuses = await Promise.all(devices.map((entry) => deps.call(apiUrl, 'DELETE', entry.token, null).catch(() => null)));
    return statuses.every((status) => status !== null && (status === 404 || (status >= 200 && status < 300)));
  };
  return {
    register: (device: PushTarget) => inOrder(() => register(device)),
    unregister: () => inOrder(unregister),
  };
};
