import { spawn, spawnSync } from 'node:child_process';
import { Duplex } from 'node:stream';
import type { ChildProcess, ChildProcessWithoutNullStreams } from 'node:child_process';
import type { CommandOptions, CommandResult } from './command-contracts.js';
export interface KillTreeOptions {
    platform?: NodeJS.Platform;
    kill?: (pid: number, signal: NodeJS.Signals) => void;
    systemRoot?: string;
}
export interface KillLiveTreesOptions extends KillTreeOptions {
    children?: Iterable<Pick<ChildProcess, 'pid'>>;
    spawnSyncProcess?: typeof spawnSync;
}
export interface KillProcessTreeOptions extends KillTreeOptions {
    spawnProcess?: typeof spawn;
    waitMs?: number;
}
export declare const liveTreeCount: () => number;
export declare function killLiveTrees({ children, platform, kill, spawnSyncProcess, systemRoot, }?: KillLiveTreesOptions): void;
export declare function runCommand(file: string, args: string[], options?: CommandOptions): Promise<CommandResult>;
export declare function killProcessTree(child: Pick<ChildProcess, 'pid' | 'kill'>, { platform, kill, spawnProcess, systemRoot, waitMs, }?: KillProcessTreeOptions): Promise<boolean>;
export interface CommandStreamOptions {
    env?: NodeJS.ProcessEnv;
    exitGraceMs?: number;
    onExit?: (exit: {
        clean: boolean;
    }) => void;
}
export declare class CommandStream extends Duplex {
    #private;
    timeout: number;
    constructor(child: ChildProcessWithoutNullStreams, file: string, args: string[], { exitGraceMs, onExit }?: CommandStreamOptions);
    _read(): void;
    _write(chunk: Buffer | string, _encoding: BufferEncoding, callback: (error?: Error | null) => void): void;
    _final(callback: (error?: Error | null) => void): void;
    _destroy(error: Error | null, callback: (error: Error | null) => void): void;
    setTimeout(milliseconds: number, callback?: () => void): this;
    setNoDelay(): this;
    setKeepAlive(): this;
    ref(): this;
    unref(): this;
}
export declare function openCommandStream(file: string, args: string[], options?: CommandStreamOptions): CommandStream;
