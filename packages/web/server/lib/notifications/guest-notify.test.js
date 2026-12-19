import { describe, expect, it, vi } from 'vitest';

import {
  GUEST_NOTIFY_POOL_PER_MINUTE,
  GUEST_NOTIFY_RATE_PER_MINUTE,
  GUEST_NOTIFY_WINDOW_MS,
  createGuestNotificationEmitter,
  formatGuestNotificationTitle,
  guestNotificationTag,
} from './guest-notify.js';
import { createPluginPush } from './plugin-push.js';
import { createPushFanout } from './push-fanout.js';
import { createPushTags, isPluginTag } from './push-tags.js';

const makeGuest = (overrides = {}) => ({
  id: 'codex-forecast',
  name: 'Codex Forecast',
  icon: 'window',
  packageRoot: '/ext/codex-forecast',
  enabled: true,
  notifyEnabled: true,
  capabilities: ['notify'],
  capabilityGrants: ['notify'],
  ...overrides,
});

describe('createGuestNotificationEmitter', () => {
  it('stays quiet when the per-extension toggle is off without spending rate quota', async () => {
    const emitDesktopNotification = vi.fn(() => true);
    const broadcastUiNotification = vi.fn();
    const pushPluginNotification = vi.fn(async () => {});
    let guest = makeGuest({ notifyEnabled: false });
    const emitter = createGuestNotificationEmitter({
      listGuests: async () => [guest],
      readSettingsFromDiskMigrated: async () => ({ nativeNotificationsEnabled: true, notificationMode: 'hidden-only' }),
      emitDesktopNotification,
      broadcastUiNotification,
      pushPluginNotification,
    });

    for (let i = 0; i < GUEST_NOTIFY_RATE_PER_MINUTE + 2; i += 1) {
      expect(await emitter.send('codex-forecast', { title: 'Reset soon' })).toEqual({
        ok: true,
        result: { delivered: false, reason: 'extension-disabled' },
      });
    }
    expect(emitDesktopNotification).not.toHaveBeenCalled();
    expect(broadcastUiNotification).not.toHaveBeenCalled();
    expect(pushPluginNotification).not.toHaveBeenCalled();

    guest = makeGuest({ notifyEnabled: true });
    expect(await emitter.send('codex-forecast', { title: 'Reset in 24h' })).toEqual({
      ok: true,
      result: { delivered: true },
    });
    expect(emitDesktopNotification).toHaveBeenCalledTimes(1);
    expect(broadcastUiNotification).toHaveBeenCalledTimes(1);
    expect(pushPluginNotification).toHaveBeenCalledTimes(1);
  });

  it('enforces approval, enabled state, and the notify capability', async () => {
    const scenarios = [
      { guests: [], status: 404, code: 'NOT_FOUND' },
      { guests: [makeGuest({ enabled: false })], status: 403, code: 'DISABLED' },
      { guests: [makeGuest({ capabilityGrants: [] })], status: 403, code: 'DISABLED' },
      { guests: [makeGuest({ capabilities: [], capabilityGrants: [] })], status: 403, code: 'NOT_GRANTED' },
      { guests: [makeGuest({ capabilities: [], capabilityGrants: ['notify'] })], status: 403, code: 'NOT_GRANTED' },
    ];
    for (const { guests, status, code } of scenarios) {
      const pushPluginNotification = vi.fn(async () => {});
      const emitter = createGuestNotificationEmitter({
        listGuests: async () => guests,
        readSettingsFromDiskMigrated: async () => ({ nativeNotificationsEnabled: true }),
        emitDesktopNotification: vi.fn(() => true),
        broadcastUiNotification: vi.fn(),
        pushPluginNotification,
      });
      expect(await emitter.send('codex-forecast', { title: 'Reset soon' })).toMatchObject({ ok: false, status, code });
      expect(pushPluginNotification).not.toHaveBeenCalled();
    }
  });

  it('prefixes titles with the extension name without double-prefixing and bounds length', () => {
    expect(formatGuestNotificationTitle('Codex Forecast', 'Reset in 24h')).toBe('Codex Forecast: Reset in 24h');
    expect(formatGuestNotificationTitle('Codex Forecast', 'codex forecast: Reset in 24h')).toBe('codex forecast: Reset in 24h');
    expect(formatGuestNotificationTitle('Codex Forecast', 'x'.repeat(200)).length).toBeLessThanOrEqual(120);
  });

  it('skips local desktop and UI popups when nativeNotificationsEnabled is false while still dispatching push', async () => {
    const emitDesktopNotification = vi.fn(() => true);
    const broadcastUiNotification = vi.fn();
    const pushPluginNotification = vi.fn(async () => {});
    const emitter = createGuestNotificationEmitter({
      listGuests: async () => [makeGuest()],
      readSettingsFromDiskMigrated: async () => ({ nativeNotificationsEnabled: false, notificationMode: 'hidden-only' }),
      emitDesktopNotification,
      broadcastUiNotification,
      pushPluginNotification,
    });

    expect(await emitter.send('codex-forecast', { title: 'Reset in 24h', body: '12% left', tag: 'codex-reset' })).toEqual({
      ok: true,
      result: { delivered: true },
    });
    expect(emitDesktopNotification).not.toHaveBeenCalled();
    expect(broadcastUiNotification).not.toHaveBeenCalled();
    expect(pushPluginNotification).toHaveBeenCalledWith({
      title: 'Codex Forecast: Reset in 24h',
      body: '12% left',
      pushTag: guestNotificationTag('codex-forecast', 'codex-reset'),
      webUrl: '/?extension=codex-forecast',
    });
  });

  it('isolates tags across two extensions and a plugin, replaces only same-extension tags, and drops mid-flight revocations', async () => {
    const webPushes = [];
    const apnsPushes = [];
    const desktopPayloads = [];
    let resolveThreePushes;
    const threePushesDone = new Promise((resolve) => { resolveThreePushes = resolve; });
    const pushTags = createPushTags(null, null);
    const fanoutPush = createPushFanout({
      pushTags,
      isAnyInteractiveClientVisible: () => false,
      sendPushToAllUiSessions: async (payload) => { webPushes.push(payload); return true; },
      sendApnsToAllUiSessions: async (payload) => {
        apnsPushes.push(payload);
        if (apnsPushes.length === 3) resolveThreePushes();
        return true;
      },
    });
    const pushPluginNotification = createPluginPush({
      pushTags,
      fanoutPush,
      readSettings: async () => ({}),
      isWindowFocused: () => false,
      readSessionSummary: async () => ({ found: false, name: '' }),
      phoneBodyOf: (title, body) => (body ? `${title}: ${body}` : title),
      buildSessionDeepLinkUrl: () => '/',
    });

    let extensionBGranted = true;
    let releaseSettings;
    const settingsGate = new Promise((resolve) => { releaseSettings = resolve; });
    let settingsCalls = 0;

    const guestA = makeGuest({ id: 'ext-a', name: 'Ext A' });
    const guestB = () => makeGuest({
      id: 'ext-b',
      name: 'Ext B',
      capabilityGrants: extensionBGranted ? ['notify'] : [],
    });

    const emitter = createGuestNotificationEmitter({
      listGuests: async () => [guestA, guestB()],
      readSettingsFromDiskMigrated: async () => {
        settingsCalls += 1;
        if (settingsCalls === 2) await settingsGate;
        return { nativeNotificationsEnabled: true, notificationMode: 'hidden-only' };
      },
      emitDesktopNotification: (payload) => { desktopPayloads.push(payload); return true; },
      broadcastUiNotification: vi.fn(),
      pushPluginNotification,
    });

    const sendA1 = emitter.send('ext-a', { title: '48h warning', tag: 't' });
    const sendB = emitter.send('ext-b', { title: 'Should drop', tag: 't' });
    const sendPlugin = pushPluginNotification({ title: 'Agent notice', tag: 't' });

    // Revoke Extension B while its settings read is in flight.
    extensionBGranted = false;
    releaseSettings();

    expect(await sendA1).toEqual({ ok: true, result: { delivered: true } });
    expect(await sendB).toMatchObject({ ok: false, status: 403, code: 'DISABLED' });
    await sendPlugin;

    // Extension A sends a second warning with the same tag (24h replacing 48h).
    expect(await emitter.send('ext-a', { title: '24h warning', tag: 't' })).toEqual({
      ok: true,
      result: { delivered: true },
    });
    await threePushesDone;

    // Extension B never dispatched anywhere.
    expect(desktopPayloads.map((p) => p.title)).toEqual(['Ext A: 48h warning', 'Ext A: 24h warning']);
    expect(desktopPayloads.map((p) => p.guestId)).toEqual(['ext-a', 'ext-a']);
    expect(webPushes.map((p) => p.title).sort()).toEqual(['Agent notice', 'Ext A: 24h warning', 'Ext A: 48h warning']);
    expect(apnsPushes).toHaveLength(3);

    const pushA1 = webPushes.find((p) => p.title === 'Ext A: 48h warning');
    const pushPlugin = webPushes.find((p) => p.title === 'Agent notice');
    const pushA2 = webPushes.find((p) => p.title === 'Ext A: 24h warning');
    const tagA1 = pushA1.tag;
    const tagPlugin = pushPlugin.tag;
    const tagA2 = pushA2.tag;
    expect(isPluginTag(tagA1)).toBe(true);
    expect(isPluginTag(tagPlugin)).toBe(true);
    expect(tagA1).toBe(tagA2);
    expect(tagA1).not.toBe(tagPlugin);
    expect(desktopPayloads[0].tag).toBe(tagA1);
    expect(desktopPayloads[1].tag).toBe(tagA1);
    expect(apnsPushes.filter((p) => p.tag === tagA1)).toHaveLength(2);
    expect(apnsPushes.filter((p) => p.tag === tagPlugin)).toHaveLength(1);

    // Even if a plugin passes the raw guest namespace string, it hashes to plugin-<hex> and never collides with plugin-ext-<hex>.
    expect(tagA1.startsWith('plugin-ext-')).toBe(true);
    expect(tagPlugin.startsWith('plugin-ext-')).toBe(false);
    expect(guestNotificationTag('ext-a', 't')).not.toBe(guestNotificationTag('ext-b', 't'));
  });

  it('enforces per-extension and extension-pool rate limits and recovers after the window', async () => {
    let clock = 1_000;
    const guests = Array.from({ length: 6 }, (_, index) => makeGuest({ id: `ext-${index}`, name: `Ext ${index}` }));
    const emitter = createGuestNotificationEmitter({
      listGuests: async () => guests,
      readSettingsFromDiskMigrated: async () => ({ nativeNotificationsEnabled: true }),
      emitDesktopNotification: vi.fn(() => true),
      broadcastUiNotification: vi.fn(),
      pushPluginNotification: vi.fn(async () => {}),
      now: () => clock,
    });

    for (let i = 0; i < GUEST_NOTIFY_RATE_PER_MINUTE; i += 1) {
      expect((await emitter.send('ext-0', { title: `Alert ${i}` })).ok).toBe(true);
    }
    const perGuestLimited = await emitter.send('ext-0', { title: 'One too many' });
    expect(perGuestLimited).toMatchObject({ ok: false, status: 429, code: 'TOO_MANY_NOTIFICATIONS' });

    // Other extensions can still send until the shared extension pool fills.
    for (let g = 1; g < 4; g += 1) {
      for (let i = 0; i < GUEST_NOTIFY_RATE_PER_MINUTE; i += 1) {
        expect((await emitter.send(`ext-${g}`, { title: `Alert ${i}` })).ok).toBe(true);
      }
    }
    // 4 * 5 = 20 sends = pool cap; ext-4 is now pool-limited.
    expect(GUEST_NOTIFY_POOL_PER_MINUTE).toBe(20);
    expect(await emitter.send('ext-4', { title: 'Pool full' })).toMatchObject({
      ok: false,
      status: 429,
      code: 'TOO_MANY_NOTIFICATIONS',
    });

    clock += GUEST_NOTIFY_WINDOW_MS;
    expect((await emitter.send('ext-0', { title: 'Recovered' })).ok).toBe(true);
  });

  it('refuses dispatch when a service bearer stops during the final catalog lookup', async () => {
    let alive = true;
    let reads = 0;
    const emitDesktopNotification = vi.fn(() => true);
    const broadcastUiNotification = vi.fn();
    const pushPluginNotification = vi.fn(async () => {});
    const emitter = createGuestNotificationEmitter({
      listGuests: async () => {
        reads += 1;
        if (reads === 2) alive = false;
        return [makeGuest()];
      },
      readSettingsFromDiskMigrated: async () => ({ nativeNotificationsEnabled: true }),
      emitDesktopNotification,
      broadcastUiNotification,
      pushPluginNotification,
    });

    expect(await emitter.send('codex-forecast', { title: 'Late notice' }, { verifyActive: () => alive }))
      .toMatchObject({ ok: false, status: 401, code: 'HANDLE_UNKNOWN' });
    expect(emitDesktopNotification).not.toHaveBeenCalled();
    expect(broadcastUiNotification).not.toHaveBeenCalled();
    expect(pushPluginNotification).not.toHaveBeenCalled();
  });
});
