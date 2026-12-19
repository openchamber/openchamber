import type { GlobalStreamStatus } from '../event-stream/global-hub.js';

interface OpenCodeStreamStatusDependencies {
  sessionLead: { onStreamStatus: (status: GlobalStreamStatus) => void };
  watchRuntime: { reconcile: () => void };
  openCodeTrust: { followLocations: (connected: boolean) => void };
  quietCompaction: { reset: () => void };
  sessionGoalRuntime: { recoverActiveGoals: () => void; cancelRecovery: () => void };
}

export const onOpenCodeStreamStatus = (status: GlobalStreamStatus, {
  sessionLead, watchRuntime, openCodeTrust, quietCompaction, sessionGoalRuntime,
}: OpenCodeStreamStatusDependencies): void => {
  sessionLead.onStreamStatus(status);
  if (status?.type === 'connect') {
    void watchRuntime.reconcile();
    openCodeTrust.followLocations(true);
    quietCompaction.reset();
    void sessionGoalRuntime.recoverActiveGoals();
  } else if (status?.type === 'disconnect' || status?.type === 'error') {
    sessionGoalRuntime.cancelRecovery();
    openCodeTrust.followLocations(false);
  }
};
