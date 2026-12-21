import type { DesktopSettings } from '@/lib/desktop';
import type { SettingsSyncedDetail } from '@/lib/persistence';

const listeners = new Set<() => void>();

export const subscribeToSettingsSynced = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const notifySettingsSynced = (): void => {
  for (const listener of listeners) listener();
};

export const dispatchSettingsSynced = (settings: DesktopSettings, bootstrap: boolean, adoptTheme = bootstrap): void => {
  if (typeof window === 'undefined') {
    return;
  }
  window.dispatchEvent(new CustomEvent<SettingsSyncedDetail>('openchamber:settings-synced', {
    detail: { settings, bootstrap, adoptTheme },
  }));
  notifySettingsSynced();
};
