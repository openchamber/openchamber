import React from 'react';
import { isDesktopShell, isWebRuntime } from '@/lib/desktop';
import { getDesktopSystemIdleState } from '@/lib/desktopSystemIdle';
import { getClientPlatform, isCapacitorApp } from '@/lib/platform';
import { getRegisteredRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import { useUIStore } from '@/stores/useUIStore';

const HEARTBEAT_MS = 20000;

const createClientId = () => {
  const randomUUID = globalThis.crypto?.randomUUID;
  if (randomUUID) {
    return randomUUID.call(globalThis.crypto);
  }
  return `window-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
};

let visibilityClientId: string | null = null;
const getClientId = () => {
  if (visibilityClientId === null) {
    visibilityClientId = createClientId();
  }
  return visibilityClientId;
};

const resolveVisibilityState = (): 'visible' | 'hidden' => {
  if (typeof document === 'undefined') return 'visible';
  return document.visibilityState === 'visible' && document.hasFocus() ? 'visible' : 'hidden';
};

const sendVisibility = (visible: boolean, desktopActive?: boolean) => {
  if (!isWebRuntime() && !isCapacitorApp()) {
    return;
  }

  const apis = getRegisteredRuntimeAPIs();
  if (!apis?.push?.setVisibility) {
    return;
  }

  const payload = { visible, platform: getClientPlatform(), clientId: getClientId() };
  void apis.push.setVisibility(desktopActive === undefined ? payload : { ...payload, desktopActive });
};

export const usePushVisibilityBeacon = (options?: { enabled?: boolean }) => {
  const enabled = options?.enabled ?? true;
  const trackDesktopActivity = useUIStore((state) => state.suppressMobilePushWhileDesktopActive) && isDesktopShell();
  React.useEffect(() => {
    if (!enabled || (!isWebRuntime() && !isCapacitorApp()) || typeof window === 'undefined') {
      return;
    }

    let interval: number | null = null;
    const renewVisible = isCapacitorApp()
      ? () => sendVisibility(true)
      : () => { if (resolveVisibilityState() === 'visible') sendVisibility(true); };
    const setBeating = (beating: boolean, beat: () => void = renewVisible) => {
      if (beating && interval === null) interval = window.setInterval(beat, HEARTBEAT_MS);
      if (!beating && interval !== null) {
        window.clearInterval(interval);
        interval = null;
      }
    };

    if (isCapacitorApp()) {
      let disposed = false;
      let removeListener: (() => void) | null = null;
      const reportActive = (active: boolean) => {
        setBeating(active);
        sendVisibility(active);
      };

      setBeating(true);
      void import('@capacitor/app')
        .then(async ({ App }) => {
          if (disposed) return;
          const state = await App.getState().catch(() => null);
          if (disposed) return;
          reportActive(state ? state.isActive === true : true);
          const handle = await App.addListener('appStateChange', ({ isActive }) => {
            reportActive(isActive === true);
          });
          if (disposed) {
            void handle.remove();
            return;
          }
          removeListener = () => void handle.remove();
        })
        .catch(() => undefined);

      return () => {
        disposed = true;
        setBeating(false);
        removeListener?.();
      };
    }

    if (typeof document === 'undefined') {
      return;
    }

    if (trackDesktopActivity) {
      let reportSeq = 0;
      let lastDesktopActive: boolean | null = null;
      let systemInactive = false;

      const post = (visible: boolean, desktopActive: boolean) => {
        lastDesktopActive = desktopActive;
        sendVisibility(visible, desktopActive);
      };

      const report = () => {
        const visible = resolveVisibilityState() === 'visible';
        const seq = ++reportSeq;
        setBeating(true, report);
        if (visible) {
          if (!systemInactive) post(true, true);
          return;
        }

        void getDesktopSystemIdleState().then((state) => {
          if (seq !== reportSeq) return;
          if (state?.active === true) {
            post(false, true);
          } else if (lastDesktopActive !== false) {
            post(false, false);
          }
        });
      };

      const reportWindowState = () => {
        if (resolveVisibilityState() === 'visible') systemInactive = false;
        report();
      };

      const handleSystemIdleState = (event: Event) => {
        // SAFETY: preload dispatches this DOM event with a CustomEvent detail.
        const detail = (event as CustomEvent<{ active?: boolean; reason?: string }>).detail;
        if (detail?.reason === 'resume' || detail?.active === true) {
          systemInactive = false;
          report();
          return;
        }
        if (detail?.active === false) {
          systemInactive = true;
          reportSeq += 1;
          if (lastDesktopActive !== false) post(false, false);
        }
      };

      const reportPageHidden = () => {
        reportSeq += 1;
        setBeating(false);
        post(false, false);
      };

      report();

      document.addEventListener('visibilitychange', reportWindowState);
      window.addEventListener('pagehide', reportPageHidden);
      window.addEventListener('pageshow', reportWindowState);
      window.addEventListener('focus', reportWindowState);
      window.addEventListener('blur', reportWindowState);
      window.addEventListener('openchamber:system-idle-state', handleSystemIdleState);

      return () => {
        reportSeq += 1;
        setBeating(false);
        document.removeEventListener('visibilitychange', reportWindowState);
        window.removeEventListener('pagehide', reportPageHidden);
        window.removeEventListener('pageshow', reportWindowState);
        window.removeEventListener('focus', reportWindowState);
        window.removeEventListener('blur', reportWindowState);
        window.removeEventListener('openchamber:system-idle-state', handleSystemIdleState);
      };
    }

    const report = () => {
      const visible = resolveVisibilityState() === 'visible';
      setBeating(visible);
      sendVisibility(visible);
    };

    const reportPageHidden = () => {
      setBeating(false);
      sendVisibility(false);
    };

    report();

    document.addEventListener('visibilitychange', report);
    window.addEventListener('pagehide', reportPageHidden);
    window.addEventListener('pageshow', report);
    window.addEventListener('focus', report);
    window.addEventListener('blur', report);

    return () => {
      setBeating(false);
      document.removeEventListener('visibilitychange', report);
      window.removeEventListener('pagehide', reportPageHidden);
      window.removeEventListener('pageshow', report);
      window.removeEventListener('focus', report);
      window.removeEventListener('blur', report);
    };
  }, [enabled, trackDesktopActivity]);
};
