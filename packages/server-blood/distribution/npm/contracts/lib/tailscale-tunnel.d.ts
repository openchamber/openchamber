import type { SpawnOptions, SpawnSyncOptionsWithStringEncoding, SpawnSyncReturns, ChildProcessByStdio } from 'child_process';
import type { Readable } from 'node:stream';
import fs from 'fs';
interface TailscaleTarget {
    command: string;
    env: NodeJS.ProcessEnv;
}
type TailscaleSpawnSync = (command: string, args: string[], options: SpawnSyncOptionsWithStringEncoding) => Pick<SpawnSyncReturns<string>, 'status' | 'stdout' | 'stderr'>;
type TailscaleChild = ChildProcessByStdio<null, Readable, Readable>;
type TailscaleSpawn = (command: string, args: string[], options: SpawnOptions & {
    stdio: ['ignore', 'pipe', 'pipe'];
}) => TailscaleChild;
interface TailscaleCommandOptions {
    target: TailscaleTarget;
    spawnSyncImpl?: TailscaleSpawnSync;
}
interface TailscaleStartOptions {
    port: number | null | undefined;
    mode: string;
    httpsPort: number | undefined;
    target: TailscaleTarget;
    spawnImpl?: TailscaleSpawn;
    startupTimeoutMs?: number;
}
interface TailscaleOutput {
    publicUrl?: string;
    approvalUrl?: string;
}
export declare function resolveTailscaleTarget({ env, platform, existsSync, }?: {
    env?: NodeJS.ProcessEnv;
    platform?: NodeJS.Platform;
    existsSync?: typeof fs.existsSync;
}): TailscaleTarget | null;
export declare function checkTailscaleAvailable({ target, spawnSyncImpl }?: {
    target?: TailscaleTarget | null;
    spawnSyncImpl?: TailscaleSpawnSync;
}): {
    available: boolean;
    path: null;
    version: null;
} | {
    available: boolean;
    path: string;
    version: string | null;
};
export declare function checkTailscaleRunning({ target, spawnSyncImpl }: TailscaleCommandOptions): {
    ready: boolean;
    detail: string;
};
export declare function readTailscaleOutput(text: string): TailscaleOutput;
export declare function startTailscaleTunnel({ port, mode, httpsPort, target, spawnImpl, startupTimeoutMs, }: TailscaleStartOptions): Promise<{
    mode: string;
    httpsPort: number | undefined;
    stop: () => void;
    getPublicUrl: () => string | null;
}>;
export {};
