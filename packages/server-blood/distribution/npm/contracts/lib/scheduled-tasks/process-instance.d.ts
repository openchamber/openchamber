import type { ExecFileOptions } from 'node:child_process';
export interface ProcessInstanceDependencies {
    platform?: NodeJS.Platform;
    env?: NodeJS.ProcessEnv;
    readFileImpl?: (file: string, encoding: 'utf8') => Promise<string>;
    execFileImpl?: (file: string, args: string[], options: ExecFileOptions) => Promise<{
        stdout: string;
    }>;
    exists?: (pid: number) => boolean;
}
export declare const readProcessInstance: (pid: number, dependencies?: ProcessInstanceDependencies) => Promise<string | null>;
