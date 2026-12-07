export const RELAY_IDLE_RETIRE_MS = 5 * 60_000;
export const WAKE_CHECK_MS = 30_000;

type WakeRelay = {
  getStatus: () => Promise<{ connectedClients: number }>;
  reconcile: () => Promise<void>;
};

export const createRelayWake = ({ relay, onWake, logger = console }: {
  relay: WakeRelay;
  onWake: () => void;
  logger?: Pick<Console, 'warn'>;
}) => {
  let busyAt: number | null = null;
  let checkTimer: ReturnType<typeof setInterval> | null = null;
  let checking = false;
  let disposed = false;

  const stopChecking = () => {
    if (checkTimer) clearInterval(checkTimer);
    checkTimer = null;
  };

  const end = () => {
    if (busyAt === null || disposed) return;
    busyAt = null;
    stopChecking();
    void relay.reconcile();
  };

  const check = async () => {
    if (checking || busyAt === null) return;
    checking = true;
    try {
      const status = await relay.getStatus();
      if (busyAt === null) return;
      if (status.connectedClients > 0) busyAt = Date.now();
      else if (Date.now() - busyAt >= RELAY_IDLE_RETIRE_MS) end();
    } catch (error) {
      logger.warn('[openchamber-account] relay wake check failed:', error instanceof Error ? error.message : error);
      if (busyAt !== null && Date.now() - busyAt >= RELAY_IDLE_RETIRE_MS) end();
    } finally {
      checking = false;
    }
  };

  return {
    open() {
      if (disposed) return;
      busyAt = Date.now();
      if (!checkTimer) {
        checkTimer = setInterval(() => { void check(); }, WAKE_CHECK_MS);
        checkTimer.unref?.();
      }
      void relay.reconcile();
      onWake();
    },
    end,
    active: () => busyAt !== null,
    dispose() {
      disposed = true;
      busyAt = null;
      stopChecking();
    },
  };
};

export type RelayWake = ReturnType<typeof createRelayWake>;
