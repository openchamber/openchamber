import type { createBusyParentGate as Create } from '../../../contracts/lib/dispatch-results/busy-parent.js';

export const BUSY_PARENT_RECHECK_MS = 5000;
export const createBusyParentGate: typeof Create = probe => async entry => {
  if (!entry.silent || entry.remoteOwner) return false;
  const statuses = await probe.fetchActiveSessionStatuses();
  return statuses === null || !!statuses[entry.parentSessionId];
};
