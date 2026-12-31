import type { SyncAdapter } from '../contracts.js';
export declare const createExtensionsAdapter: ({ dataDir, openchamberVersion, gitBinary }: {
    dataDir: string;
    openchamberVersion?: string | undefined;
    gitBinary?: (() => string) | undefined;
}) => SyncAdapter;
