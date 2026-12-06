import React from 'react';

import { create } from 'zustand';

import { isCapacitorApp } from '@/lib/platform';
import { useOpenChamberAccountStore } from '@/stores/useOpenChamberAccountStore';
import { useUIStore } from '@/stores/useUIStore';

const DECLINED_KEY = 'openchamber.phoneNotificationsAsk.declined';

export type PhoneNotificationsState = 'on' | 'off' | 'blocked' | 'error';

type Permission = 'granted' | 'denied' | 'prompt' | 'unknown';

const pushPlugin = () => import('@capacitor/push-notifications').then((module) => ({ plugin: module.PushNotifications }));

const readPermission = async (): Promise<Permission> => {
  const plugin = (await pushPlugin().catch(() => null))?.plugin;
  const answer = plugin ? await plugin.checkPermissions().catch(() => null) : null;
  if (!answer) return 'unknown';
  if (answer.receive === 'granted') return 'granted';
  return answer.receive === 'denied' ? 'denied' : 'prompt';
};

const stateOf = (enabled: boolean, permission: Permission): PhoneNotificationsState => {
  if (permission === 'denied') return 'blocked';
  return enabled && permission === 'granted' ? 'on' : 'off';
};

export const readPhoneNotifications = async (): Promise<PhoneNotificationsState> =>
  stateOf(useUIStore.getState().nativeNotificationsEnabled, await readPermission());

export const turnOnPhoneNotifications = async (): Promise<PhoneNotificationsState> => {
  const plugin = (await pushPlugin().catch(() => null))?.plugin;
  if (!plugin) return 'error';
  let answer = await plugin.checkPermissions().catch(() => null);
  if (answer && answer.receive !== 'granted' && answer.receive !== 'denied') answer = await plugin.requestPermissions().catch(() => null);
  if (!answer) return 'error';
  if (answer.receive !== 'granted') return 'blocked';
  useUIStore.getState().setNativeNotificationsEnabled(true);
  return 'on';
};

export const phoneNotificationsAskDeclined = () => {
  try {
    return window.localStorage.getItem(DECLINED_KEY) === '1';
  } catch {
    return false;
  }
};

export const declinePhoneNotificationsAsk = () => {
  try {
    window.localStorage.setItem(DECLINED_KEY, '1');
  } catch {
    return;
  }
};

export const usePhoneNotifications = (active: boolean) => {
  const enabled = useUIStore((state) => state.nativeNotificationsEnabled);
  const [state, setState] = React.useState<PhoneNotificationsState | null>(null);

  React.useEffect(() => {
    if (!active) return;
    let current = true;
    const refresh = () => {
      void readPermission().then((permission) => {
        if (current) setState(stateOf(useUIStore.getState().nativeNotificationsEnabled, permission));
      });
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      current = false;
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [active, enabled]);

  const turnOn = React.useCallback(async () => {
    const next = await turnOnPhoneNotifications();
    setState(next);
    return next;
  }, []);

  return { state, turnOn };
};

const signedInCount = (status: ReturnType<typeof useOpenChamberAccountStore.getState>['status']) =>
  status?.available ? status.accounts.length : null;

type AskState = { ask: { blocked: boolean } | null };
const useAskStore = create<AskState>(() => ({ ask: null }));

export const setNotificationsAsk = (ask: AskState['ask']) => useAskStore.setState({ ask });

useOpenChamberAccountStore.subscribe((state, previous) => {
  const before = signedInCount(previous.status);
  const after = signedInCount(state.status);
  if (!isCapacitorApp() || before !== 0 || after === null || after === 0 || phoneNotificationsAskDeclined()) return;
  void readPhoneNotifications().then((next) => {
    if (next !== 'on') setNotificationsAsk({ blocked: next === 'blocked' });
  });
});

export const useNotificationsAsk = () => useAskStore((state) => state.ask);
