import { afterEach, describe, expect, it, vi } from 'vitest';

import { createPushFanout } from './push-fanout.js';
import { createPushTags } from './push-tags.js';
import { createPushRuntime } from './push-runtime.js';

const createRuntime = ({ fsPromises, sendNotification = vi.fn(async () => {}) } = {}) => createPushRuntime({
  fsPromises: fsPromises ?? {
    mkdir: vi.fn(async () => {}),
    readFile: vi.fn(async () => JSON.stringify({ version: 1, subscriptionsBySession: {} })),
    writeFile: vi.fn(async () => {}),
  },
  path: { dirname: () => '/tmp' },
  loadWebPush: async () => ({
    generateVAPIDKeys: vi.fn(() => ({ publicKey: 'public', privateKey: 'private' })),
    sendNotification,
    setVapidDetails: vi.fn(),
  }),
  PUSH_SUBSCRIPTIONS_FILE_PATH: '/tmp/push-subscriptions.json',
  readSettingsFromDiskMigrated: vi.fn(async () => ({})),
  updateSettingsFromDisk: vi.fn(async (mutate) => mutate({})),
});

afterEach(() => {
  vi.useRealTimers();
});

describe('push runtime visibility tracking', () => {
  it('keeps visible UI state when another client reports hidden', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const runtime = createRuntime();

    runtime.updateUiVisibility('visible-client', true);
    runtime.updateUiVisibility('hidden-client', false);

    expect(runtime.isAnyUiVisible()).toBe(true);
    expect(runtime.isUiVisible('visible-client')).toBe(true);
    expect(runtime.isUiVisible('hidden-client')).toBe(false);

    vi.advanceTimersByTime(30_001);

    expect(runtime.isAnyUiVisible()).toBe(false);
    expect(runtime.isUiVisible('visible-client')).toBe(false);
  });

  it('treats only mobile platforms as non-interactive for isAnyInteractiveClientVisible', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const runtime = createRuntime();

    // Only the phone (foreground) is connected → no interactive client to absorb the notification.
    runtime.updateUiVisibility('phone', true, 'ios');
    expect(runtime.isAnyUiVisible()).toBe(true);
    expect(runtime.isAnyInteractiveClientVisible()).toBe(false);

    // A visible desktop counts as interactive → suppress mobile push.
    runtime.updateUiVisibility('desktop', true, 'desktop');
    expect(runtime.isAnyInteractiveClientVisible()).toBe(true);

    // Desktop hidden again → back to mobile-only, push should flow to the phone.
    runtime.updateUiVisibility('desktop', false, 'desktop');
    expect(runtime.isAnyInteractiveClientVisible()).toBe(false);

    // A client that never reported a platform is treated as interactive (conservative).
    runtime.updateUiVisibility('legacy', true);
    expect(runtime.isAnyInteractiveClientVisible()).toBe(true);
  });

  it('remembers the last platform when a heartbeat omits it', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const runtime = createRuntime();
    runtime.updateUiVisibility('phone', true, 'android');
    runtime.updateUiVisibility('phone', true); // heartbeat without platform
    expect(runtime.isAnyInteractiveClientVisible()).toBe(false);
  });

  it('keeps a shared token visible while any of its windows is focused', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const runtime = createRuntime();
    runtime.updateUiVisibility('shared', true, 'desktop', 'window-a');
    runtime.updateUiVisibility('shared', true, 'desktop', 'window-b');
    runtime.updateUiVisibility('shared', false, 'desktop', 'window-a');

    expect(runtime.isAnyUiVisible()).toBe(true);
    expect(runtime.isAnyInteractiveClientVisible()).toBe(true);
    expect(runtime.isUiVisible('shared')).toBe(true);

    runtime.updateUiVisibility('shared', false, 'desktop', 'window-b');
    expect(runtime.isAnyUiVisible()).toBe(false);
    expect(runtime.isAnyInteractiveClientVisible()).toBe(false);
    expect(runtime.isUiVisible('shared')).toBe(false);
  });

  it('tracks mixed platforms per window under one token', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const runtime = createRuntime();
    runtime.updateUiVisibility('shared', true, 'ios', 'phone');
    runtime.updateUiVisibility('shared', true, 'desktop', 'desktop');
    expect(runtime.isAnyInteractiveClientVisible()).toBe(true);

    runtime.updateUiVisibility('shared', false, 'desktop', 'desktop');
    expect(runtime.isAnyInteractiveClientVisible()).toBe(false);
    expect(runtime.isAnyUiVisible()).toBe(true);
    expect(runtime.isUiVisible('shared')).toBe(true);

    runtime.updateUiVisibility('shared', false, 'ios', 'phone');
    expect(runtime.isAnyUiVisible()).toBe(false);
    expect(runtime.isUiVisible('shared')).toBe(false);
  });

  it('prunes expired windows and their token', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const runtime = createRuntime();
    runtime.updateUiVisibility('token', true, 'desktop', 'window-a');
    runtime.updateUiVisibility('token', false, 'desktop', 'window-b');

    vi.advanceTimersByTime(30_001);

    expect(runtime.isAnyUiVisible()).toBe(false);
    expect(runtime.isUiVisible('token')).toBe(false);

    runtime.updateUiVisibility('token', true, 'desktop', 'window-c');
    expect(runtime.isUiVisible('token')).toBe(true);
  });

  it('evicts the oldest window when a token exceeds its client cap', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const runtime = createRuntime();
    runtime.updateUiVisibility('busy', true, 'desktop', 'oldest');
    for (let index = 0; index < 32; index += 1) {
      runtime.updateUiVisibility('busy', false, 'desktop', `window-${index}`);
    }

    expect(runtime.isUiVisible('busy')).toBe(false);

    runtime.updateUiVisibility('busy', true, 'desktop', 'window-0');
    expect(runtime.isUiVisible('busy')).toBe(true);
  });

  it('keeps legacy callers without a client id in their own slot', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const runtime = createRuntime();
    runtime.updateUiVisibility('shared', true, 'desktop', 'window-a');
    runtime.updateUiVisibility('shared', true, 'android');
    runtime.updateUiVisibility('shared', false);

    expect(runtime.isAnyUiVisible()).toBe(true);
    expect(runtime.isAnyInteractiveClientVisible()).toBe(true);

    runtime.updateUiVisibility('shared', false, 'desktop', 'window-a');
    expect(runtime.isAnyUiVisible()).toBe(false);
  });

  it('treats an unfocused but active desktop as interactive without marking the UI visible', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const runtime = createRuntime();
    runtime.updateUiVisibility('desktop', false, 'desktop', 'window-a', true);

    expect(runtime.isAnyUiVisible()).toBe(false);
    expect(runtime.isUiVisible('desktop')).toBe(false);
    expect(runtime.isAnyInteractiveClientVisible()).toBe(false);
    expect(runtime.isAnyInteractiveClientVisible(true)).toBe(true);

    runtime.updateUiVisibility('desktop', false, 'desktop', 'window-a', false);
    expect(runtime.isAnyInteractiveClientVisible(true)).toBe(false);
  });

  it('expires an unfocused active desktop like any other visibility heartbeat', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const runtime = createRuntime();
    runtime.updateUiVisibility('desktop', false, 'desktop', 'window-a', true);
    expect(runtime.isAnyInteractiveClientVisible(true)).toBe(true);

    vi.advanceTimersByTime(30_001);

    expect(runtime.isAnyUiVisible()).toBe(false);
    expect(runtime.isAnyInteractiveClientVisible(true)).toBe(false);
  });

  it('never counts a phone as interactive, even when it reports an active desktop', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const runtime = createRuntime();
    runtime.updateUiVisibility('phone', false, 'ios', 'phone', true);
    runtime.updateUiVisibility('browser', false, 'web', 'tab', true);

    expect(runtime.isAnyInteractiveClientVisible(true)).toBe(false);
  });
});

describe('mobile push delivery while the desktop is active', () => {
  it('applies the server setting to native and mobile web push, and leaves desktop web push alone', async () => {
    const mobileEndpoint = 'https://push.test/mobile';
    const desktopEndpoint = 'https://push.test/desktop';
    const subscriptionsBySession = {
      phone: [{ endpoint: mobileEndpoint, p256dh: 'p', auth: 'a', platform: 'android' }],
      browser: [{ endpoint: desktopEndpoint, p256dh: 'p', auth: 'a', platform: 'web' }],
    };
    const sendNotification = vi.fn(async () => {});
    const runtime = createRuntime({
      fsPromises: {
        readFile: async () => JSON.stringify({ version: 1, subscriptionsBySession }),
        mkdir: async () => {},
        writeFile: async () => {},
      },
      sendNotification,
    });
    runtime.setPushInitialized(true);
    runtime.updateUiVisibility('desktop', false, 'desktop', 'window-a', true);

    let setting;
    const sendApnsToAllUiSessions = vi.fn(async () => true);
    const fanout = createPushFanout({
      pushTags: createPushTags(null, null),
      isAnyInteractiveClientVisible: runtime.isAnyInteractiveClientVisible,
      readSettings: async () => ({ suppressMobilePushWhileDesktopActive: setting }),
      sendPushToAllUiSessions: runtime.sendPushToAllUiSessions,
      sendApnsToAllUiSessions,
    });
    const payload = { title: 'Ready', body: 'Done', phoneBody: 'Done', tag: 'ready-ses_1', data: { url: '/', type: 'ready' } };
    for (const enabled of [undefined, true, false]) {
      setting = enabled;
      sendNotification.mockClear();
      sendApnsToAllUiSessions.mockClear();
      await fanout(payload, { requireNoSse: true });
      expect(sendNotification.mock.calls.map(([subscription]) => subscription.endpoint)).toEqual(enabled ? [desktopEndpoint] : [mobileEndpoint, desktopEndpoint]);
      expect(sendApnsToAllUiSessions).toHaveBeenCalledTimes(enabled ? 0 : 1);
    }
  });
});

describe('push subscription persistence', () => {
  it('saves the next subscription after a write fails on a full disk', async () => {
    let content = JSON.stringify({ version: 1, subscriptionsBySession: {} });
    let failNextWrite = true;
    const runtime = createRuntime({
      fsPromises: {
        mkdir: vi.fn(async () => {}),
        readFile: vi.fn(async () => content),
        writeFile: vi.fn(async (_path, data) => {
          if (failNextWrite) {
            failNextWrite = false;
            const error = new Error('ENOSPC: no space left on device, write');
            error.code = 'ENOSPC';
            throw error;
          }
          content = data;
        }),
      },
    });
    const subscription = (endpoint) => ({ endpoint, p256dh: 'p256dh', auth: 'auth' });

    await expect(runtime.addOrUpdatePushSubscription('ui-token', subscription('https://push.test/a'))).rejects.toThrow('ENOSPC');
    await expect(runtime.addOrUpdatePushSubscription('ui-token', subscription('https://push.test/b'))).resolves.toBeUndefined();

    const stored = JSON.parse(content);
    expect(Object.values(stored.subscriptionsBySession).flat().map((entry) => entry.endpoint)).toEqual(['https://push.test/b']);
  });
});

describe('a push the hub must send before a deadline', () => {
  it('is not dispatched once the deadline passed while the recipients were looked up', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const sendNotification = vi.fn(async () => {});
    const store = { version: 1, subscriptionsBySession: { s1: [{ endpoint: 'https://push.test/1', p256dh: 'p', auth: 'a' }] } };
    const runtime = createPushRuntime({
      fsPromises: { mkdir: vi.fn(async () => {}), readFile: vi.fn(async () => JSON.stringify(store)), writeFile: vi.fn(async () => {}) },
      path: { dirname: () => '/tmp' },
      loadWebPush: async () => {
        vi.setSystemTime(Date.now() + 5_000);
        return { generateVAPIDKeys: vi.fn(() => ({ publicKey: 'public', privateKey: 'private' })), sendNotification, setVapidDetails: vi.fn() };
      },
      PUSH_SUBSCRIPTIONS_FILE_PATH: '/tmp/push-subscriptions.json',
      readSettingsFromDiskMigrated: vi.fn(async () => ({ vapidKeys: { publicKey: 'public', privateKey: 'private' } })),
      updateSettingsFromDisk: vi.fn(async (mutate) => mutate({})),
    });
    expect(await runtime.sendPushToAllUiSessions({ title: 't' }, { deadlineAt: Date.now() + 1_000 })).toBe(false);
    expect(sendNotification).not.toHaveBeenCalled();
    expect(await runtime.sendPushToAllUiSessions({ title: 't' }, { deadlineAt: Date.now() + 60_000 })).toBe(true);
    expect(sendNotification).toHaveBeenCalledTimes(1);
  });
});
