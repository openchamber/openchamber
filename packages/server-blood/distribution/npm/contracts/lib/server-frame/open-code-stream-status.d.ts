import type { GlobalStreamStatus } from '../event-stream/global-hub.js';
interface OpenCodeStreamStatusDependencies {
    sessionLead: {
        onStreamStatus: (status: GlobalStreamStatus) => void;
    };
    watchRuntime: {
        reconcile: () => void;
    };
    openCodeTrust: {
        followLocations: (connected: boolean) => void;
    };
    quietCompaction: {
        reset: () => void;
    };
    sessionGoalRuntime: {
        recoverActiveGoals: () => void;
        cancelRecovery: () => void;
    };
}
export declare const onOpenCodeStreamStatus: (status: GlobalStreamStatus, { sessionLead, watchRuntime, openCodeTrust, quietCompaction, sessionGoalRuntime, }: OpenCodeStreamStatusDependencies) => void;
export {};
