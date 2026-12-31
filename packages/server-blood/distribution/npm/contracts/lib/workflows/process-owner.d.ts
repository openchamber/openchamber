import type { ExecFileOptionsWithStringEncoding } from 'node:child_process';
interface ProcessStartOptions {
    platform?: NodeJS.Platform;
    readFile?: (file: string, encoding: 'utf8') => Promise<string>;
    executeFile?: (file: string, args: string[], options: ExecFileOptionsWithStringEncoding) => Promise<{
        stdout: string;
    }>;
}
export declare const readWorkflowProcessStart: (pid: number, { platform, readFile, executeFile, }?: ProcessStartOptions) => Promise<string | null>;
export {};
