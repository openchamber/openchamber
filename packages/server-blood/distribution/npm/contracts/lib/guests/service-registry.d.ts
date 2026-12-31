import fsp from 'node:fs/promises';
import type { ChildProcess, ExecFileOptionsWithStringEncoding } from 'node:child_process';
export interface GuestServiceRegistryOptions {
    fs?: typeof fsp;
    execFileAsync?: (file: string, args: string[], options: ExecFileOptionsWithStringEncoding) => Promise<{
        stdout: string;
    }>;
    platform?: NodeJS.Platform;
    signalProcess?: (pid: number, signal: NodeJS.Signals | 0) => boolean;
}
export interface RecordedGuestService {
    pid: number;
    execPath: string;
    child?: Pick<ChildProcess, 'pid' | 'exitCode' | 'signalCode'>;
    guestId: string;
    token: string;
    entry: string;
}
export declare const SERVICE_TOKEN_ENV = "OPENCHAMBER_SERVICE_TOKEN";
export declare const guestServiceRegistryDir: (dataDir: string) => string;
export declare const createGuestServiceRegistry: ({ fs, execFileAsync, platform, signalProcess, }?: GuestServiceRegistryOptions) => {
    recordGuestService: (dir: string, { pid, guestId, token, entry, execPath, child }: RecordedGuestService) => Promise<string | undefined>;
    releaseGuestService: (filePath: string) => Promise<void>;
    reapOrphanedGuestServices: (dir: string, { log, signal: cancellation }?: {
        log?: (message: string) => void;
        signal?: AbortSignal;
    }) => Promise<{
        inspected: number;
        reaped: number;
    }>;
};
export declare const recordGuestService: (dir: string, { pid, guestId, token, entry, execPath, child }: RecordedGuestService) => Promise<string | undefined>;
export declare const releaseGuestService: (filePath: string) => Promise<void>;
export declare const reapOrphanedGuestServices: (dir: string, { log, signal: cancellation }?: {
    log?: (message: string) => void;
    signal?: AbortSignal;
}) => Promise<{
    inspected: number;
    reaped: number;
}>;
