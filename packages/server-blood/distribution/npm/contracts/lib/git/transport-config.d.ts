import { type GitExecOptions } from '../git-process/index.js';
export interface TransportRevisionOptions {
    gitBinary?: string;
    execFileImpl?: (file: string, args: string[], options: GitExecOptions & {
        encoding: 'buffer';
    }) => Promise<{
        stdout: Buffer;
    }>;
    timeoutMs?: number;
    maxBuffer?: number;
}
export declare function readEffectiveGitTransportRevision(directory: string, { gitBinary, execFileImpl, timeoutMs, maxBuffer, }?: TransportRevisionOptions): Promise<string>;
