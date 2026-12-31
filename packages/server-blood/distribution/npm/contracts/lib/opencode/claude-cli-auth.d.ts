import { spawnSync } from 'node:child_process';
export interface ClaudeCliAuthOptions {
    spawnSyncFn?: typeof spawnSync;
    env?: NodeJS.ProcessEnv;
    platform?: NodeJS.Platform;
}
export declare const getClaudeCliAuthStatus: ({ spawnSyncFn, env, platform, }?: ClaudeCliAuthOptions) => {
    connected: boolean;
    reason: string;
    account?: undefined;
} | {
    connected: boolean;
    reason: string;
    account: string;
};
