interface HelperVersions {
    [name: string]: string | undefined;
}
interface HelperLaunchOptions {
    execPath?: string;
    versions?: HelperVersions;
}
export declare const helperShellCommand: (scriptPath: string, args?: string[], { execPath, versions }?: HelperLaunchOptions) => string;
export declare const helperSpawnEnv: (base?: NodeJS.ProcessEnv, { versions }?: Pick<HelperLaunchOptions, 'versions'>) => {
    ELECTRON_RUN_AS_NODE: string;
} | {
    [key: string]: string | undefined;
};
export {};
