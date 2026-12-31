import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { createRoot } from 'react-dom/client';
import type { SettingsSearchAvailabilityContext } from '@/lib/settings/search';

const nativeCalls: string[] = [];
let failOpen = false;
const originalCapacitor = Object.getOwnPropertyDescriptor(globalThis, 'Capacitor');
Object.defineProperty(globalThis, 'Capacitor', {
  configurable: true,
  writable: true,
  value: {
    PluginHeaders: [{ name: 'PushSettings', methods: [{ name: 'open', rtype: 'promise' }] }],
    nativePromise: async (plugin: string, method: string) => {
      nativeCalls.push(`${plugin}.${method}`);
      if (failOpen) throw new Error('No activity found');
    },
    isNativePlatform: () => true,
    getPlatform: () => 'android',
  },
});

const { I18nProvider } = await import('@/lib/i18n');
const { toast } = await import('@/components/ui');
const { NOTIFICATION_SEARCH_ITEMS } = await import('@/lib/settings/search-notifications');
const { SETTINGS_ANCHOR_PAGES } = await import('@/lib/settings/search');
const { resetNewSettingsBadgeCacheForTests } = await import('@/lib/settings/newSettings');
const { SettingsAvailabilityProvider } = await import('@/components/sections/shared/SettingsSection');
const { NotificationSettings } = await import('./NotificationSettings');

const ANDROID: SettingsSearchAvailabilityContext = {
  isVSCode: false,
  isWeb: true,
  isDesktop: false,
  isMobile: true,
  isDesktopLocalOrigin: false,
  isMac: false,
  isWindows: false,
  isLinux: false,
  routingAvailable: true,
  enterpriseMode: false,
  jevBlockedByEnterprise: false,
  accountsAvailable: true,
};

describe('Android notification settings button', () => {
  let dom: Window;
  let root: Root;
  let globals: Map<string, PropertyDescriptor | undefined>;

  const render = async (platform: 'android' | 'ios' | 'web') => {
    if (platform === 'web') Reflect.deleteProperty(dom, 'Capacitor');
    else Reflect.set(dom, 'Capacitor', { isNativePlatform: () => true, getPlatform: () => platform });
    await act(async () => {
      root.render(
        <I18nProvider>
          <SettingsAvailabilityProvider value={ANDROID}><NotificationSettings key={platform} /></SettingsAvailabilityProvider>
        </I18nProvider>,
      );
    });
  };
  const button = () => document.querySelector<HTMLButtonElement>('[data-settings-item="notifications.androidSettings"] button');
  const searchable = () => {
    const item = NOTIFICATION_SEARCH_ITEMS.find(({ id }) => id === 'notifications.androidSettings');
    return item?.isAvailable?.(ANDROID);
  };

  beforeEach(() => {
    nativeCalls.length = 0;
    failOpen = false;
    dom = new Window({ url: 'http://localhost/' });
    globals = new Map();
    for (const [name, value] of Object.entries({
      window: dom,
      document: dom.document,
      localStorage: dom.localStorage,
      HTMLElement: dom.HTMLElement,
      Element: dom.Element,
      Event: dom.Event,
      CustomEvent: dom.CustomEvent,
      IS_REACT_ACT_ENVIRONMENT: true,
    })) {
      globals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
      Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    resetNewSettingsBadgeCacheForTests();
    root = createRoot(document.body);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    for (const [name, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    dom.close();
    resetNewSettingsBadgeCacheForTests();
  });

  afterAll(() => {
    if (originalCapacitor) Object.defineProperty(globalThis, 'Capacitor', originalCapacitor);
    else Reflect.deleteProperty(globalThis, 'Capacitor');
  });

  test('opens the system settings on Android', async () => {
    await render('android');
    expect(searchable()).toBe(true);
    await act(async () => button()?.click());
    expect(nativeCalls).toEqual(['PushSettings.open']);
  });

  test('carries the new badge after an update', async () => {
    const known = [...SETTINGS_ANCHOR_PAGES.keys()].filter((id) => id !== 'notifications.androidSettings');
    localStorage.setItem('openchamber.settings.newBadgeSeen.v1', JSON.stringify(known));
    await render('android');
    expect(button()?.nextElementSibling?.textContent).toBe('new');
  });

  test('says so when Android cannot open them', async () => {
    failOpen = true;
    const error = spyOn(toast, 'error').mockImplementation(() => '');
    const log = spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await render('android');
      await act(async () => button()?.click());
      expect(error).toHaveBeenCalledTimes(1);
    } finally {
      error.mockRestore();
      log.mockRestore();
    }
  });

  test('stays hidden on iOS and in the browser', async () => {
    for (const platform of ['ios', 'web'] as const) {
      await render(platform);
      expect(button()).toBeNull();
      expect(searchable()).toBe(false);
    }
  });
});
