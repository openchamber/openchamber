import type { SpawnSyncOptionsWithStringEncoding, SpawnSyncReturns } from 'node:child_process';
import type { PackageManagerDetection } from './package-manager.js';
type ProbeEnv = Record<string, string | undefined>;
export declare function getSpawnSyncBaseOptions(): {
    windowsHide: boolean;
} | {
    windowsHide?: undefined;
};
export declare function findWindowsPackageManagerShim(command: string, env?: ProbeEnv, exists?: (candidate: string) => boolean): string | null;
export declare function findWindowsCommandInterpreter(env?: ProbeEnv): string | null;
export declare function spawnPackageManagerProbe(command: string, args: string[], options: SpawnSyncOptionsWithStringEncoding): SpawnSyncReturns<string>;
export declare function getCommandOutput(command: string, args: string[]): string | null;
export declare function detectPackageManagerInWorker(detect: (fromWorker?: PackageManagerDetection) => PackageManagerDetection): Promise<PackageManagerDetection>;
export {};
