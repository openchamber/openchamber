export interface MigrationDatabase {
    all: (sql: string, params?: (string | number)[]) => unknown[];
    run: (sql: string, params?: (string | number)[]) => void;
    close: () => void;
}
export interface V1ImportLaunch {
    binary: string;
    args?: string[];
    env?: NodeJS.ProcessEnv;
}
export type RunV1Import = (copy: {
    dataHome: string;
    dbPath: string;
}) => Promise<void>;
interface ImportV1SessionsOptions {
    open: (dbPath: string) => MigrationDatabase;
    dbPath: string;
    ids: string[];
    runOpenCode: RunV1Import;
    migrationStateKey: string;
}
export declare const importV1Sessions: (options: ImportV1SessionsOptions) => Promise<{
    imported: number;
    stoppedAt: string | null;
}>;
export declare const runOpenCodeOnCopy: (launch: V1ImportLaunch, env: NodeJS.ProcessEnv) => RunV1Import;
export {};
