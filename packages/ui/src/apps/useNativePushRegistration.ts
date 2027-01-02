import React from 'react';
import { registerPlugin } from '@capacitor/core';

import { getRegisteredRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import { phoneAccountApiUrl } from '@/lib/account/phoneAccountSwitch';
import { getClientPlatform } from '@/lib/platform';
import type { ApnsTokenPayload } from '@/lib/api/push';
import { isApplyingServerSettings, type SettingsSyncedDetail } from '@/lib/persistence';
import { useUIStore } from '@/stores/useUIStore';
import { accountActions, useOpenChamberAccountStore } from '@/stores/useOpenChamberAccountStore';

import { findActiveConnection, MOBILE_CONNECTIONS_CHANGED_EVENT } from './mobileConnections';
import {
  forgetPushTokenForConnection,
  isPushSignOffPending,
  loadStoredPushToken,
  markPushSignOffPending,
  nativePushHasTarget,
  syncPushTokenToSavedConnections,
} from './mobilePushTokens';

const getApnsEnvironment = (): 'sandbox' | 'production' | undefined => {
  if (typeof window === 'undefined') return undefined;
  const env = (window as typeof window & { __OPENCHAMBER_APNS_ENV__?: string }).__OPENCHAMBER_APNS_ENV__;
  if (env === 'development') return 'sandbox';
  if (env === 'production') return 'production';
  return undefined;
};

const PUSH_KEY_PATTERN = /^[A-Za-z0-9+/]{43}=$/;

declare global {
  interface Window {
    __OPENCHAMBER_PUSH_KEY__?: string;
  }
}

interface PushKeyPlugin {
  get(): Promise<{ key: string }>;
}

const PushKey = registerPlugin<PushKeyPlugin>('PushKey');

const getPushKey = async (): Promise<string | undefined> => {
  const injected = window.__OPENCHAMBER_PUSH_KEY__;
  if (injected && PUSH_KEY_PATTERN.test(injected)) return injected;
  const key = await PushKey.get().then((result) => result.key).catch(() => undefined);
  return key && PUSH_KEY_PATTERN.test(key) ? key : undefined;
};

const isNativePushPlatform = (): boolean => {
  if (typeof window === 'undefined') return false;
  const capacitor = (window as typeof window & { Capacitor?: { getPlatform?: () => string } }).Capacitor;
  const platform = capacitor?.getPlatform?.();
  return platform === 'ios' || platform === 'android';
};

export const useNativePushRegistration = (options: { enabled: boolean }): void => {
  const signedIn = useOpenChamberAccountStore((state) => state.status?.available === true && state.status.accounts.length > 0);
  const enabled = options.enabled || signedIn;
  const nativeNotificationsEnabled = useUIStore((state) => state.nativeNotificationsEnabled);
  const lastTokenRef = React.useRef<string | null>(null);
  const tokenPayloadRef = React.useRef<ApnsTokenPayload | null>(null);
  const syncQueueRef = React.useRef<Promise<void>>(Promise.resolve());
  const serverPushRef = React.useRef(true);

  const enqueue = React.useCallback((job: () => Promise<void>): void => {
    syncQueueRef.current = syncQueueRef.current.then(job).catch(() => undefined);
  }, []);

  const sendToken = React.useCallback(async (tokenPayload: ApnsTokenPayload, action: 'register' | 'unregister'): Promise<void> => {
    if (action === 'register' && !useUIStore.getState().nativeNotificationsEnabled) return;
    const payload = { ...tokenPayload };
    const accounts = phoneAccountApiUrl() !== null;
    if (accounts && action === 'register' && (payload.platform === 'ios' || payload.platform === 'android')) {
      await accountActions.registerPush({ token: payload.token, platform: payload.platform, apnsEnv: payload.environment });
      const accountDeviceIds = await accountActions.deviceIds();
      if (accountDeviceIds.length > 0) payload.accountDeviceIds = accountDeviceIds;
    }
    if (accounts && action === 'unregister') await accountActions.unregisterPush();
    if (action === 'register' && (!serverPushRef.current || !useUIStore.getState().nativeNotificationsEnabled)) return;
    if (action === 'unregister' && !isPushSignOffPending()) return;
    const activeCovered = await syncPushTokenToSavedConnections(payload, action).catch(() => false);
    if (activeCovered) return;
    const apis = getRegisteredRuntimeAPIs();
    if (action === 'register') await apis?.push?.registerApnsToken?.(payload);
    else await apis?.push?.unregisterApnsToken?.(payload);
  }, []);

  const registerToken = React.useCallback((payload: ApnsTokenPayload): void => {
    enqueue(() => sendToken(payload, 'register'));
  }, [enqueue, sendToken]);

  React.useEffect(() => {
    if (!enabled || !nativeNotificationsEnabled || !isNativePushPlatform()) {
      return;
    }

    let disposed = false;
    const cleanup: Array<() => void> = [];

    void import('@capacitor/push-notifications')
      .then(async ({ PushNotifications }) => {
        if (disposed) return;

        const delivery = await Promise.resolve(getRegisteredRuntimeAPIs()?.push?.getDeliveryStatus?.()).catch(() => null);
        if (disposed) return;
        serverPushRef.current = options.enabled && nativePushHasTarget(delivery);
        if (!serverPushRef.current && !signedIn) return;

        let permission = await PushNotifications.checkPermissions().catch(() => null);
        if (permission?.receive !== 'granted') {
          permission = await PushNotifications.requestPermissions().catch(() => null);
        }
        if (permission?.receive !== 'granted') {
          return;
        }

        if (tokenPayloadRef.current) {
          registerToken(tokenPayloadRef.current);
        } else {
          void loadStoredPushToken().then((stored) => {
            if (disposed || !stored || tokenPayloadRef.current) return;
            tokenPayloadRef.current = stored;
            registerToken(stored);
          });
        }

        const handleConnectionsChanged = () => {
          const payload = tokenPayloadRef.current;
          if (payload && useUIStore.getState().nativeNotificationsEnabled) registerToken(payload);
        };
        window.addEventListener(MOBILE_CONNECTIONS_CHANGED_EVENT, handleConnectionsChanged);
        cleanup.push(() => window.removeEventListener(MOBILE_CONNECTIONS_CHANGED_EVENT, handleConnectionsChanged));

        const registrationHandle = await PushNotifications.addListener('registration', (token) => {
          lastTokenRef.current = token.value;
          void getPushKey().then((pushKey) => {
            if (disposed || !useUIStore.getState().nativeNotificationsEnabled) return;
            const payload: ApnsTokenPayload = {
              token: token.value,
              platform: getClientPlatform(),
              environment: getApnsEnvironment(),
            };
            if (pushKey) payload.pushKey = pushKey;
            tokenPayloadRef.current = payload;
            registerToken(payload);
          });
        });

        const registrationErrorHandle = await PushNotifications.addListener('registrationError', (error) => {
          console.warn('[Push] APNs registration error:', error);
        });


        await PushNotifications.register().catch(() => undefined);

        if (disposed) {
          void registrationHandle.remove();
          void registrationErrorHandle.remove();
          return;
        }
        cleanup.push(
          () => void registrationHandle.remove(),
          () => void registrationErrorHandle.remove(),
        );
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      cleanup.forEach((remove) => remove());
    };
  }, [enabled, nativeNotificationsEnabled, options.enabled, signedIn, registerToken]);

  React.useEffect(() => {
    if (!isNativePushPlatform()) return;
    const signOffEverywhere = async () => {
      const token = lastTokenRef.current;
      const payload: ApnsTokenPayload | null = tokenPayloadRef.current ?? (token ? { token } : await loadStoredPushToken());
      if (!payload || !isPushSignOffPending() || useUIStore.getState().nativeNotificationsEnabled) return;
      lastTokenRef.current = null;
      tokenPayloadRef.current = null;
      await sendToken(payload, 'unregister');
    };

    const unsubscribe = useUIStore.subscribe((state, previous) => {
      const on = state.nativeNotificationsEnabled;
      if (on === previous.nativeNotificationsEnabled || isApplyingServerSettings()) return;
      markPushSignOffPending(!on);
      if (!on) enqueue(signOffEverywhere);
    });

    const handleSettingsSynced = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      const detail: SettingsSyncedDetail = event.detail;
      const server = detail.settings.nativeNotificationsEnabled === false ? findActiveConnection() : null;
      enqueue(async () => {
        if (isPushSignOffPending()) await signOffEverywhere();
        else if (server) await forgetPushTokenForConnection(server);
      });
    };
    window.addEventListener('openchamber:settings-synced', handleSettingsSynced);

    return () => {
      unsubscribe();
      window.removeEventListener('openchamber:settings-synced', handleSettingsSynced);
    };
  }, [enqueue, sendToken]);
};
