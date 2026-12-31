import type { parseServeCliOptions, ServeCliOptions } from './cli-options.js';
interface CliEntryDependencies {
    process: Pick<NodeJS.Process, 'argv' | 'env' | 'exit'>;
    currentFilename: string;
    parseServeCliOptions: typeof parseServeCliOptions;
    defaultPort: number;
    cloudflareProvider: string;
    managedLocalMode: string;
    setExitOnShutdown: (enabled: boolean) => void;
    startServer: (options: ServeCliOptions & {
        attachSignals: boolean;
        exitOnShutdown: boolean;
        uiPasswordFile: string | undefined;
    }) => Promise<object>;
}
export declare const runCliEntryIfMain: (dependencies: CliEntryDependencies) => void;
export {};
