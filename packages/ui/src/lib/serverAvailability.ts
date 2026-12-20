import { create } from 'zustand';
import { z } from 'zod';
import { opencodeClient } from '@/lib/opencode/client';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { getRuntimeApiBaseUrl, getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { isDesktopLocalOriginActive, isVSCodeRuntime } from '@/lib/desktop';
import { isCapacitorMobileApp } from '@/apps/mobileNativeChrome';
import { getRuntimeUrlResolver } from '@/lib/runtime-url';
import { afterDelay } from '@/lib/timing/afterDelay';
import { withAbortDeadline } from '@/lib/timing/withAbortDeadline';
import { useConfigStore } from '@/stores/useConfigStore';
import { warnWhenOpenCodeCannotUseProxy } from '@/lib/openCodeProxyNotice';
import { isMiniChatWindow } from '@/lib/miniChatWindow';

export type ServerUnavailability = 'server' | 'opencode';

type ServerAvailabilityState = {
  unavailable: ServerUnavailability | null;
  checking: boolean;
};

export const useServerAvailabilityStore = create<ServerAvailabilityState>()(() => ({ unavailable: null, checking: false }));

const GRACE_MS = 6_000;
const RECHECK_MS = 5_000;
const HEALTH_TIMEOUT_MS = 4_000;

const healthFields = z.object({
  isOpenCodeReady: z.boolean(),
  lastOpenCodeError: z.string().nullish().catch(null),
});

type HealthVerdict = 'healthy' | 'starting' | ServerUnavailability;

let serverAnswered = globalThis.window?.__OPENCHAMBER_LOCAL_SERVER_STARTED__ === true;

export const unansweredHealthVerdict = (localServerStarting: boolean): HealthVerdict => (localServerStarting ? 'starting' : 'server');

const readOpenChamberHealth = async (url: string): Promise<HealthVerdict> => {
  let response: Response;
  try {
    response = await withAbortDeadline(HEALTH_TIMEOUT_MS, (signal) => runtimeFetch(url, { signal }));
  } catch {
    return unansweredHealthVerdict(!serverAnswered && isDesktopLocalOriginActive());
  }
  serverAnswered = true;
  const parsed = healthFields.safeParse(await response.json().catch(() => null));
  if (!response.ok || !parsed.success) return 'opencode';
  if (parsed.data.isOpenCodeReady) return 'healthy';
  return parsed.data.lastOpenCodeError ? 'opencode' : 'starting';
};

const readHealth = async (): Promise<HealthVerdict> => {
  const url = isVSCodeRuntime() ? null : getRuntimeUrlResolver().health();
  if (url) return readOpenChamberHealth(url);
  return (await opencodeClient.probeHealth()) === 'healthy' ? 'healthy' : 'opencode';
};

let cancelPending: (() => void) | null = null;
let verdictGeneration = 0;
let inFlight: Promise<void> | null = null;

const isWindowHidden = (): boolean => globalThis.document?.visibilityState === 'hidden';

const scheduleCheck = (delayMs: number): void => {
  cancelPending?.();
  cancelPending = afterDelay(delayMs, () => {
    cancelPending = null;
    void checkServerAvailability();
  });
};

const scheduleNextCheck = (): void => scheduleCheck(useServerAvailabilityStore.getState().unavailable ? 0 : GRACE_MS);

const settleConnected = (): void => {
  cancelPending?.();
  cancelPending = null;
  useServerAvailabilityStore.setState({ unavailable: null });
};

export const checkServerAvailability = (): Promise<void> => {
  if (inFlight) return inFlight;
  if (useConfigStore.getState().isConnected) {
    settleConnected();
    return Promise.resolve();
  }
  if (isWindowHidden()) return Promise.resolve();
  if (isCapacitorMobileApp() && !getRuntimeApiBaseUrl()) {
    settleConnected();
    return Promise.resolve();
  }
  const runtimeKey = getRuntimeKey();
  const generation = verdictGeneration;
  useServerAvailabilityStore.setState({ checking: true });
  inFlight = readHealth().then((verdict) => {
    if (runtimeKey !== getRuntimeKey() || generation !== verdictGeneration) return;
    if (useConfigStore.getState().isConnected) {
      settleConnected();
      return;
    }
    const unavailable = verdict === 'server' || verdict === 'opencode' ? verdict : null;
    useServerAvailabilityStore.setState({ unavailable });
    scheduleCheck(unavailable ? RECHECK_MS : GRACE_MS);
  }).finally(() => {
    inFlight = null;
    useServerAvailabilityStore.setState({ checking: false });
    if (runtimeKey !== getRuntimeKey() || generation !== verdictGeneration) followConnection(useConfigStore.getState().isConnected);
  });
  return inFlight;
};

function followConnection(connected: boolean): void {
  if (connected && isDesktopLocalOriginActive()) serverAnswered = true;
  if (connected && !isMiniChatWindow()) void warnWhenOpenCodeCannotUseProxy();
  if (connected) settleConnected();
  else if (!cancelPending && !inFlight) scheduleNextCheck();
}

export const startServerAvailabilityWatch = (): (() => void) => {
  followConnection(useConfigStore.getState().isConnected);
  const stopConnection = useConfigStore.subscribe((state, previous) => {
    if (state.isConnected !== previous.isConnected) followConnection(state.isConnected);
  });
  const stopRuntime = subscribeRuntimeEndpointChanged(() => {
    verdictGeneration += 1;
    settleConnected();
    followConnection(useConfigStore.getState().isConnected);
  });
  const onVisibilityChange = () => {
    verdictGeneration += 1;
    if (isWindowHidden() || useConfigStore.getState().isConnected) return;
    scheduleNextCheck();
  };
  globalThis.document?.addEventListener('visibilitychange', onVisibilityChange);
  return () => {
    stopConnection();
    stopRuntime();
    globalThis.document?.removeEventListener('visibilitychange', onVisibilityChange);
    settleConnected();
  };
};
