import { binding } from '../../native.js';
import type { createRelayWake as Wake } from '../../../contracts/lib/openchamber-account/wake.js';

export const RELAY_IDLE_RETIRE_MS = 300000;
export const WAKE_CHECK_MS = 30000;
const wakeTime = binding<(busy: number, clients: number, time: number) => number | null>('core.wakeTime');

export const createRelayWake: typeof Wake = ({ relay, onWake, logger = console }) => {
  let busy: number | null = null;
  let timer: NodeJS.Timeout | undefined;
  let checking = false;
  let disposed = false;
  function reset() {
    busy = null;
    clearInterval(timer);
    timer = undefined;
  }
  function end() {
    if (busy === null || disposed) return;
    reset();
    void relay.reconcile();
  }
  async function check() {
    if (checking || busy === null) return;
    checking = true;
    try {
      let clients = 0;
      try { clients = (await relay.getStatus()).connectedClients; }
      catch (error) {
        logger.warn('[openchamber-account] relay wake check failed:', error instanceof Error ? error.message : error);
      }
      if (busy === null) return;
      const next = wakeTime(busy, clients, Date.now());
      if (next === null) end();
      else busy = next;
    } finally { checking = false; }
  }
  return {
    open() {
      if (disposed) return;
      busy = Date.now();
      if (!timer) {
        timer = setInterval(() => { void check(); }, WAKE_CHECK_MS);
        timer.unref?.();
      }
      void relay.reconcile();
      onWake();
    },
    end,
    active: () => busy !== null,
    dispose() {
      disposed = true;
      reset();
    },
  };
};
