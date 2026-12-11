import { describe, expect, it, vi } from 'vitest';

import { registerNotificationRoutes } from './routes.js';

const createVisibilityRoute = () => {
  const routes = new Map();
  const updateUiVisibility = vi.fn();
  registerNotificationRoutes({
    get: () => {},
    post: (route, handler) => routes.set(route, handler),
    delete: () => {},
  }, {
    ensurePushInitialized: async () => {},
    getUiSessionTokenFromRequest: () => 'ui-token',
    updateSettingsFromDisk: vi.fn(),
    updateUiVisibility,
  });

  const post = async (body) => {
    const res = {
      status: vi.fn(function status() { return this; }),
      json: vi.fn(function json() { return this; }),
    };
    await routes.get('/api/push/visibility')({ headers: {}, body }, res);
    return res;
  };

  return { updateUiVisibility, post };
};

describe('push visibility route', () => {
  it('forwards a trimmed client id', async () => {
    const { updateUiVisibility, post } = createVisibilityRoute();

    await post({ visible: true, platform: 'desktop', clientId: '  window-a  ' });

    expect(updateUiVisibility).toHaveBeenCalledWith('ui-token', true, 'desktop', 'window-a', undefined);
  });

  it('drops unusable client ids without failing the request', async () => {
    for (const clientId of ['', '   ', 42, {}, 'x'.repeat(129)]) {
      const { updateUiVisibility, post } = createVisibilityRoute();

      const res = await post({ visible: false, clientId });

      expect(updateUiVisibility).toHaveBeenCalledWith('ui-token', false, undefined, undefined, undefined);
      expect(res.json).toHaveBeenCalledWith({ ok: true });
    }
  });

  it('accepts a client id at the length limit', async () => {
    const { updateUiVisibility, post } = createVisibilityRoute();
    const clientId = 'x'.repeat(128);

    await post({ visible: true, clientId });

    expect(updateUiVisibility).toHaveBeenCalledWith('ui-token', true, undefined, clientId, undefined);
  });

  it('forwards a boolean desktop activity and drops anything else', async () => {
    const active = createVisibilityRoute();
    await active.post({ visible: false, desktopActive: true });
    expect(active.updateUiVisibility).toHaveBeenCalledWith('ui-token', false, undefined, undefined, true);

    for (const desktopActive of [1, 'true', null, {}, []]) {
      const ignored = createVisibilityRoute();
      await ignored.post({ visible: false, desktopActive });
      expect(ignored.updateUiVisibility).toHaveBeenCalledWith('ui-token', false, undefined, undefined, undefined);
    }
  });
});