import { describe, expect, it, vi } from 'vitest';

import { createAccountPush } from './push.js';

const device = { deviceId: 'dev-phone', platform: 'ios', sealPublicJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' } };

const setup = () => {
  const owner = { token: 'oc_app_1', instanceId: 'inst-1', pushDevicesVersion: 'v1' };
  const client = { pushDevices: vi.fn(async () => ({ status: 'ok', version: 'v1', devices: [device] })) };
  const push = createAccountPush(() => ({ ...owner, client }));
  return { owner, client, push };
};

describe('account push targets', () => {
  it('reuses the cached list while the heartbeat reports the same version', async () => {
    const { client, push } = setup();

    await push.targets();
    const again = await push.targets();

    expect(again).toEqual({ instanceId: 'inst-1', devices: [device] });
    expect(client.pushDevices).toHaveBeenCalledTimes(1);
  });

  it('returns no targets when the list changed and the refresh fails', async () => {
    const { owner, client, push } = setup();
    await push.targets();
    owner.pushDevicesVersion = 'v2';
    client.pushDevices.mockResolvedValueOnce({ status: 'unreachable' });

    expect(await push.targets()).toBeNull();
  });
});
