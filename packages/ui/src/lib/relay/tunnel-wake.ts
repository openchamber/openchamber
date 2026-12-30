import { isNativeAppActive, subscribeAppActivity } from '../appActivity';
import { isOffline, isOfflineOrHidden } from './offline-or-hidden';

type TunnelWakeActions = {
  isClosed: () => boolean;
  resetFailures: () => void;
  wake: () => void;
};

export const createTunnelWake = ({ isClosed, resetFailures, wake }: TunnelWakeActions) => {
  let installed = false;
  let lastNativeActive: boolean | null = null;
  let unsubscribeActivity: (() => void) | null = null;

  const wakeIfAvailable = (ignoreHidden = false): void => {
    if (isClosed() || (ignoreHidden ? isOffline() : isOfflineOrHidden())) return;
    wake();
  };

  const onWake = (): void => wakeIfAvailable();

  const onForegroundWake = (ignoreHidden = false): void => {
    if (isNativeAppActive() === false) return;
    resetFailures();
    wakeIfAvailable(ignoreHidden);
  };

  const onVisibilityWake = (): void => {
    if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
    onForegroundWake();
  };

  const onActivityChange = (): void => {
    const active = isNativeAppActive();
    const changed = active !== lastNativeActive;
    lastNativeActive = active;
    if (changed) {
      if (active === true) onForegroundWake(true);
      return;
    }
    onVisibilityWake();
  };

  const onSystemResume = (): void => onForegroundWake(true);

  const addWakeListeners = (): void => {
    if (installed || typeof window === 'undefined') return;
    installed = true;
    lastNativeActive = isNativeAppActive();
    unsubscribeActivity = subscribeAppActivity(onActivityChange);
    window.addEventListener('online', onWake);
    window.addEventListener('openchamber:system-resume', onSystemResume);
  };

  const removeWakeListeners = (): void => {
    if (!installed || typeof window === 'undefined') return;
    installed = false;
    unsubscribeActivity?.();
    unsubscribeActivity = null;
    window.removeEventListener('online', onWake);
    window.removeEventListener('openchamber:system-resume', onSystemResume);
  };

  return { onWake, addWakeListeners, removeWakeListeners };
};
