import type { spawn as nodeSpawn, ChildProcess } from 'node:child_process';
import type { CommandResult } from './exec-jobs.js';
export interface CommandOptions {
    shell: string;
    shellFlag: string;
    command: string;
    resolvedCwd: string;
    maxOutputBytes: number;
}
export type CapturedCommandResult = CommandResult & {
    capturedBytes: number;
};
export interface KillCommandTreeOptions {
    platform?: NodeJS.Platform;
    kill?: (pid: number, signal: NodeJS.Signals) => void;
    systemRoot?: string | undefined;
}
export declare const killCommandTree: (child: ChildProcess, spawn: typeof nodeSpawn, { platform, kill, systemRoot, }?: KillCommandTreeOptions) => Promise<void>;
export declare const stopActiveCommands: () => Promise<void>;
export declare const runCommandInDirectory: ({ shell, shellFlag, command, resolvedCwd, maxOutputBytes, spawn, execEnv, commandTimeoutMs, windowsVerbatimArguments }: CommandOptions & {
    spawn: typeof nodeSpawn;
    execEnv: NodeJS.ProcessEnv;
    commandTimeoutMs: number;
    windowsVerbatimArguments?: boolean;
}) => Promise<CapturedCommandResult>;
