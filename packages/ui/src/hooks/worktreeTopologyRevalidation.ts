import type { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';

export type WorktreeTopologyRevalidationDeps = {
  subscribeEvents: typeof subscribeOpenchamberEvents;
  getRuntimeKey: () => string;
  now: () => number;
};

const RETURN_REFRESH_THROTTLE_MS = 2_000;
const RETURN_SIGNALS = ['focus', 'pageshow', 'online', 'openchamber:system-resume'] as const;

export const subscribeWorktreeTopologyRevalidation = (
  requestDiscovery: (force?: boolean) => void,
  runtimeKey: string,
  deps: WorktreeTopologyRevalidationDeps,
): (() => void) => {
  let lastRefreshAt = deps.now();
  let missedReconnect = false;
  let away = false;
  const isOtherRuntime = () => runtimeKey !== deps.getRuntimeKey();
  const isHidden = () => document.visibilityState === 'hidden';
  const refresh = () => {
    lastRefreshAt = deps.now();
    missedReconnect = false;
    away = false;
    requestDiscovery(true);
  };

  const unsubscribe = deps.subscribeEvents((event) => {
    if (event.type !== 'event-stream-ready' || isOtherRuntime()) return;
    if (isHidden()) {
      missedReconnect = true;
      return;
    }
    refresh();
  });

  const onReturn = (event: Event) => {
    if (isOtherRuntime()) return;
    if (isHidden()) {
      away = true;
      return;
    }
    if (event.type === 'online' || missedReconnect || away) {
      refresh();
      return;
    }
    const isReturn = event.type === 'visibilitychange' || event.type === 'openchamber:system-resume';
    if (!isReturn || deps.now() - lastRefreshAt < RETURN_REFRESH_THROTTLE_MS) return;
    refresh();
  };

  document.addEventListener('visibilitychange', onReturn);
  for (const signal of RETURN_SIGNALS) window.addEventListener(signal, onReturn);

  return () => {
    unsubscribe();
    document.removeEventListener('visibilitychange', onReturn);
    for (const signal of RETURN_SIGNALS) window.removeEventListener(signal, onReturn);
  };
};
