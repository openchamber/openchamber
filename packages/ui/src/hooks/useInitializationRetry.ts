import React from 'react';

import { afterDelay } from '@/lib/timing/afterDelay';
import { useConfigStore } from '@/stores/useConfigStore';

const BASE_DELAY_MS = 1_000;
const MAX_DELAY_MS = 4_000;

/** Repeats a failed app initialization while `wanted`. A new `epoch` starts the attempts over. */
export const useInitializationRetry = ({ wanted, epoch, maxAttempts = Infinity, onExhausted }: {
  wanted: boolean;
  epoch?: number;
  maxAttempts?: number;
  onExhausted?: () => void;
}): void => {
  React.useEffect(() => {
    if (!wanted) return;

    let active = true;
    let attempts = 0;
    let cancelWait = () => {};

    const retry = async () => {
      if (useConfigStore.getState().isInitialized) return;
      attempts += 1;
      await useConfigStore.getState().initializeApp();
      if (!active || useConfigStore.getState().isInitialized) return;
      if (attempts >= maxAttempts) {
        onExhausted?.();
        return;
      }
      // Each attempt already waits for OpenCode on the server (a held health
      // probe), so the gap between attempts stays short.
      cancelWait = afterDelay(Math.min(BASE_DELAY_MS * 2 ** (attempts - 1), MAX_DELAY_MS), () => void retry());
    };

    cancelWait = afterDelay(BASE_DELAY_MS, () => void retry());

    return () => {
      active = false;
      cancelWait();
    };
  }, [epoch, maxAttempts, onExhausted, wanted]);
};
