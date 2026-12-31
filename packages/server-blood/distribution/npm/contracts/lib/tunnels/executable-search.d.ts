import fs from 'fs';
export interface ExecutableSearchOptions {
    env?: NodeJS.ProcessEnv;
    platform?: NodeJS.Platform;
}
export interface ExecutableLookupOptions extends ExecutableSearchOptions {
    fsLike?: {
        statSync: (candidate: string) => Pick<fs.Stats, 'isFile'>;
        accessSync: (candidate: string, mode: number) => void;
    };
}
export declare function getExecutableSearchDirectories({ env, platform }?: ExecutableSearchOptions): string[];
export declare function createExecutableSearchEnv({ env, platform }?: ExecutableSearchOptions): NodeJS.ProcessEnv;
export declare function findExecutableOnPath(command: string, { env, platform, fsLike, }?: ExecutableLookupOptions): string | null;
export declare function resolveExecutableLaunchTarget(command: string, options?: ExecutableLookupOptions): {
    command: string;
    env: NodeJS.ProcessEnv;
} | null;
