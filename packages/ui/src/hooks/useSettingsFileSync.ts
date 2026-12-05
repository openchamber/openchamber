import { useEffect } from 'react';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { invalidateSettingsCache, syncDesktopSettings } from '@/lib/persistence';
import { settingsClientId } from '@/lib/settings/surface';

export const useSettingsFileSync = (): void => {
  useEffect(() => {
    let active = true;
    let running = false;
    let pending = false;
    const refresh = async () => {
      invalidateSettingsCache();
      pending = true;
      if (running) return;
      running = true;
      try {
        while (active && pending) {
          pending = false;
          await syncDesktopSettings({ bootstrap: false, adoptTheme: true });
        }
      } finally {
        running = false;
      }
    };
    const unsubscribe = subscribeOpenchamberEvents((event) => {
      if (event.type === 'settings-changed' && event.client === settingsClientId) return;
      if (event.type === 'settings-changed' || event.type === 'event-stream-ready') void refresh();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
};
