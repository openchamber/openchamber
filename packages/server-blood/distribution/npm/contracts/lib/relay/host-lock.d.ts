interface RelayHostLockDependencies {
    lockFilePath: string;
    fs: Pick<typeof import('node:fs'), 'readFileSync' | 'writeFileSync' | 'unlinkSync'>;
    process: Pick<NodeJS.Process, 'pid' | 'kill'>;
    hostname?: string;
    now?: () => number;
    logger?: Pick<Console, 'warn'>;
}
export type RelayHostLock = ReturnType<typeof createRelayHostLock>;
export declare const createRelayHostLock: ({ lockFilePath, fs, process: proc, hostname, now, logger }: RelayHostLockDependencies) => {
    tryClaim: () => boolean;
    forceClaim: () => boolean;
    otherLiveClaimant: () => {
        pid: number;
        host: string | null;
    } | null;
    release: () => void;
};
export {};
