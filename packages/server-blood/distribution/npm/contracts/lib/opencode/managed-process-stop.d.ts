export declare const hasChildProcessExited: (child: Pick<ChildProcess, 'exitCode' | 'signalCode'> | null | undefined) => boolean;
export declare const isManagedOpenCodeProcessAlive: (child: {
    pid: number | null;
    exitCode: number | null;
    signalCode: NodeJS.Signals | null;
} | null | undefined) => boolean;
export declare const waitForChildProcessClose: (child: ChildProcess | null | undefined, timeoutMs: number) => Promise<boolean>;
export declare const stopOpenCodeByClosingStdin: (child: ChildProcess, { forceKillTree, graceMs, }: OpenCodeStdinStopOptions) => Promise<"exited" | "killed">;
import { type ChildProcess } from 'node:child_process';
export declare const terminateManagedOpenCodeChild: (child: ChildProcess, darwinLease: boolean, darwinDirect: boolean) => Promise<void>;
export interface OpenCodeStdinStopOptions {
    forceKillTree: (pid: number | undefined) => void;
    graceMs?: number;
}
