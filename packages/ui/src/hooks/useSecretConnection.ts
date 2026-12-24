import React from 'react';

import { readSecretConnection, type SecretConnection } from '@/lib/secretRequestAnswer';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { afterDelay } from '@/lib/timing/afterDelay';

const RETRY_MS = 2_000;
export const FIRST_READ_DEADLINE_MS = 8_000;
const LAST_READ_DEADLINE_MS = 64_000;
export const nextReadDeadline = (deadline: number, answered: boolean) => (answered ? FIRST_READ_DEADLINE_MS : Math.min(deadline * 2, LAST_READ_DEADLINE_MS));
const idleRefresh = async () => undefined;

export function useSecretConnection(enabled: boolean) {
  const [connection, setConnection] = React.useState<SecretConnection | null>(null);
  const refreshRef = React.useRef<(afterTypedValue: boolean) => Promise<void>>(idleRefresh);
  React.useEffect(() => {
    if (!enabled) return;
    let current = true;
    let generation = 0;
    let deadline = FIRST_READ_DEADLINE_MS;
    let serverJudgedRoute = false;
    let serverRefusedRoute = false;
    let reading: Promise<void> | null = null;
    let cancelRetry: () => void = () => undefined;
    const load = () => {
      cancelRetry();
      const mine = ++generation;
      reading = readSecretConnection(deadline).then((next) => {
        if (!current || mine !== generation) return;
        reading = null;
        deadline = nextReadDeadline(deadline, next !== null);
        const verdict = next && (next.judged || !serverJudgedRoute) ? next : null;
        if (verdict?.judged) {
          serverJudgedRoute = true;
          serverRefusedRoute = !verdict.canSendValues;
        }
        if (verdict || !serverRefusedRoute) setConnection(verdict);
        if (!verdict) cancelRetry = afterDelay(RETRY_MS, () => void load());
      });
      return reading;
    };
    refreshRef.current = (afterTypedValue) => {
      if (!afterTypedValue) return reading ?? load();
      setConnection(null);
      return load();
    };
    void load();
    const unsubscribe = subscribeRuntimeEndpointChanged(() => {
      setConnection(null);
      deadline = FIRST_READ_DEADLINE_MS;
      serverJudgedRoute = false;
      serverRefusedRoute = false;
      void load();
    });
    return () => {
      current = false;
      refreshRef.current = idleRefresh;
      cancelRetry();
      unsubscribe();
    };
  }, [enabled]);
  const refreshConnection = React.useCallback((afterTypedValue = false) => refreshRef.current(afterTypedValue), []);
  return { connection, refreshConnection };
}
