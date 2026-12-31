import nodeModule from 'node:module';
export declare const enableServerCompileCache: ({ version, env, versions, platform, homeDir, moduleApi, }: {
    version: string;
    env?: NodeJS.ProcessEnv;
    versions?: NodeJS.ProcessVersions;
    platform?: NodeJS.Platform;
    homeDir?: string;
    moduleApi?: Pick<typeof nodeModule, 'enableCompileCache' | 'flushCompileCache' | 'getCompileCacheDir'>;
}) => {
    directory: string;
    settle: () => Promise<void>;
} | null;
