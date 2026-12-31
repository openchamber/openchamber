import type { ExecFileOptionsWithStringEncoding } from 'node:child_process';
export type RunGt = (file: string, args: string[], options: ExecFileOptionsWithStringEncoding) => Promise<{
    stdout: string | Buffer;
    stderr: string | Buffer;
}>;
export interface GtCliOptions {
    execFile?: RunGt | undefined;
    readFile?: ((path: string, encoding: 'utf8') => Promise<string>) | undefined;
    timeoutMs?: number | undefined;
    now?: () => number;
}
export declare function createGtCli({ execFile: run, readFile: read, timeoutMs, now }?: GtCliOptions): Readonly<{
    tokenResult: (origin: string) => Promise<{
        token: string;
        unknown?: undefined;
        reason?: undefined;
        gone?: undefined;
    } | {
        token?: undefined;
        unknown: boolean;
        reason: string;
        gone?: undefined;
    } | {
        token?: undefined;
        unknown?: undefined;
        reason?: undefined;
        gone: boolean;
    }>;
    listInstances: () => Promise<string[]>;
}>;
