import type { ChildProcess, ChildProcessWithoutNullStreams } from 'node:child_process';
type SpawnGuard = (pid: number) => ChildProcess;
type SpawnMaster = (file: string, args: string[]) => ChildProcessWithoutNullStreams;
export interface SshLease {
    path: string | null;
    release: (options?: {
        killed: boolean;
    }) => void;
}
export interface SshConnections {
    lease: (spaceId: string | null) => Promise<SshLease>;
    close: () => void;
}
export interface SshConnectionsOptions {
    dockerHost: string;
    directory: string;
    environment?: NodeJS.ProcessEnv;
    platform?: NodeJS.Platform;
    spawnMaster?: SpawnMaster;
    spawnGuard?: SpawnGuard;
    onExit?: (callback: () => void) => () => void;
    now?: () => number;
    lastIdleMs?: number;
}
export declare function createSshConnections({ dockerHost, directory, environment, platform, spawnMaster, spawnGuard, onExit, now, lastIdleMs }: SshConnectionsOptions): SshConnections;
export {};
