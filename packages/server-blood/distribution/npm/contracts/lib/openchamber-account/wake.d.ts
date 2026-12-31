export declare const RELAY_IDLE_RETIRE_MS: number;
export declare const WAKE_CHECK_MS = 30000;
type WakeRelay = {
    getStatus: () => Promise<{
        connectedClients: number;
    }>;
    reconcile: () => Promise<void>;
};
export declare const createRelayWake: ({ relay, onWake, logger }: {
    relay: WakeRelay;
    onWake: () => void;
    logger?: Pick<Console, 'warn'>;
}) => {
    open(): void;
    end: () => void;
    active: () => boolean;
    dispose(): void;
};
export type RelayWake = ReturnType<typeof createRelayWake>;
export {};
