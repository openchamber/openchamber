import type { ConfigGetOutput } from '@opencode/client';
export declare const createStorePowerShellFallback: ({ isBundledDesktop, readConfig, platform, hostEnv, fs, }: {
    isBundledDesktop: () => boolean;
    readConfig: (directory: string, signal: AbortSignal) => Promise<ConfigGetOutput>;
    platform?: NodeJS.Platform;
    hostEnv?: NodeJS.ProcessEnv;
    fs?: Pick<typeof import('node:fs/promises'), 'readlink' | 'stat'>;
}) => ({ shell, base }: {
    shell?: string | undefined;
    base?: string | undefined;
}) => Promise<string | undefined>;
