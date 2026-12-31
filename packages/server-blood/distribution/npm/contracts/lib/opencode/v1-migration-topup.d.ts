import type { RunV1Import, V1ImportLaunch } from './v1-migration-import.js';
export interface V1MigrationOptions {
    env?: NodeJS.ProcessEnv;
    dbPath?: string;
    launch: V1ImportLaunch;
    runOpenCode?: RunV1Import;
    logger?: Pick<Console, 'log' | 'warn'>;
}
export interface V1MigrationOutcome {
    status: 'skipped' | 'imported' | 'unavailable';
    missing: number;
    imported: number;
    reason?: string;
}
export declare const topUpV1Migration: (options: V1MigrationOptions) => Promise<V1MigrationOutcome>;
