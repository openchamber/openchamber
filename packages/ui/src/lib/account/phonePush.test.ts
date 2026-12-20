import { beforeEach, describe, expect, test } from 'bun:test';

import { createPhonePush } from './phonePush';

const calls: string[] = [];
let notificationsOn = true;

const push = createPhonePush({
  notificationsEnabled: () => notificationsOn,
  apiUrl: async () => 'https://account.test',
  devices: async () => [{ deviceId: 'dev-a', token: 'oc_app_a' }, { deviceId: 'dev-b', token: 'oc_app_b' }],
  sealPublicJwk: async () => ({ kty: 'EC', crv: 'P-256', x: 'x'.repeat(43), y: 'y'.repeat(43) }),
  writeSealDeviceIds: async () => undefined,
  call: async (_apiUrl, method, token) => {
    calls.push(`${method} ${token}`);
    return 200;
  },
});

beforeEach(() => {
  calls.length = 0;
  notificationsOn = true;
});

describe('phone account push registration', () => {
  test('registers the phone with every signed-in account while notifications are on', async () => {
    expect(await push.register({ token: 'push-token', platform: 'ios' })).toBe(2);
    expect(calls).toEqual(['PUT oc_app_a', 'PUT oc_app_b']);
  });

  test('registers nothing while notifications are off', async () => {
    notificationsOn = false;
    await push.register({ token: 'push-token', platform: 'ios' });
    expect(calls).toEqual([]);
  });

  test('removes the push registration from every signed-in account', async () => {
    await push.unregister();
    expect([...calls].sort()).toEqual(['DELETE oc_app_a', 'DELETE oc_app_b']);
  });

  test('a late registration cannot land after the phone turned notifications off', async () => {
    const order: string[] = [];
    let releasePut: () => void = () => undefined;
    let putStarted: () => void = () => undefined;
    const started = new Promise<void>((resolve) => { putStarted = resolve; });
    const slow = createPhonePush({
      notificationsEnabled: () => notificationsOn,
      apiUrl: async () => 'https://account.test',
      devices: async () => [{ deviceId: 'dev-a', token: 'oc_app_a' }],
      sealPublicJwk: async () => ({ kty: 'EC', crv: 'P-256', x: 'x'.repeat(43), y: 'y'.repeat(43) }),
      writeSealDeviceIds: async () => undefined,
      call: async (_apiUrl, method) => {
        if (method === 'PUT') await new Promise<void>((resolve) => { releasePut = resolve; putStarted(); });
        order.push(method);
        return 200;
      },
    });
    const registering = slow.register({ token: 'push-token', platform: 'ios' });
    const removing = slow.unregister();
    await started;
    releasePut();
    await Promise.all([registering, removing]);
    expect(order).toEqual(['PUT', 'DELETE']);
  });
});
