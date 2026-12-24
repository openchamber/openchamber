import React from 'react';

import { readSecretConnection, type SecretConnection } from '@/lib/secretRequestAnswer';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { afterDelay } from '@/lib/timing/afterDelay';

const RETRY_MS = 2_000;
const idleLoad = async () => undefined;

export function useSecretConnection(enabled: boolean) {
  const [connection, setConnection] = React.useState<SecretConnection | null>(null);
  const loadRef = React.useRef<() => Promise<void>>(idleLoad);
  React.useEffect(() => {
    if (!enabled) return;
    let current = true;
    let generation = 0;
    let cancelRetry: () => void = () => undefined;
    const load = async () => {
      cancelRetry();
      const mine = ++generation;
      const next = await readSecretConnection();
      if (!current || mine !== generation) return;
      setConnection(next);
      if (!next) cancelRetry = afterDelay(RETRY_MS, () => void load());
    };
    loadRef.current = load;
    void load();
    const unsubscribe = subscribeRuntimeEndpointChanged(() => {
      setConnection(null);
      void load();
    });
    return () => {
      current = false;
      loadRef.current = idleLoad;
      cancelRetry();
      unsubscribe();
    };
  }, [enabled]);
  const refreshConnection = React.useCallback(() => loadRef.current(), []);
  return { connection, refreshConnection };
}
