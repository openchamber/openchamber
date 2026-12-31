import type { spawn as nodeSpawn } from 'node:child_process';
import { type CapturedCommandResult } from '../fs/exec-command.js';
import type { ScheduledTask, ScheduledTaskStatePatch } from '../projects/contracts.js';
export declare const CHECK_TIMEOUT_MS = 60000;
export declare const CHECK_OUTPUT_MAX_BYTES: number;
export type RunCheckCommand = (command: string, directory: string) => Promise<CapturedCommandResult>;
export declare const createRunCheckCommand: ({ spawn, buildEnv, platform, shell, comSpec }: {
    spawn: typeof nodeSpawn;
    buildEnv: (directory: string) => Promise<NodeJS.ProcessEnv>;
    platform?: NodeJS.Platform;
    shell?: string | undefined;
    comSpec?: string | undefined;
}) => RunCheckCommand;
export type CheckOutcome = {
    kind: 'run';
    context: string;
    output: string;
} | {
    kind: 'skip';
    reason: string;
    unchanged?: true;
} | {
    kind: 'error';
    reason: string;
};
export declare const classifyCheckResult: (result: CapturedCommandResult) => CheckOutcome;
export declare const runTaskCheck: (runCheckCommand: RunCheckCommand, command: string, directory: string) => Promise<CheckOutcome>;
export declare const checkDigestOf: (task: ScheduledTask, output: string) => string | undefined;
export declare const skipUnchanged: (outcome: CheckOutcome, task: ScheduledTask, lastDigest: string | undefined) => CheckOutcome;
export declare const forgetCheckDigest: (skipped: {
    unchanged?: true | undefined;
}) => ScheduledTaskStatePatch;
export declare class TaskCheckSkipped extends Error {
    constructor(reason: string);
}
export declare const createNewSessionCheck: (runCheckCommand: RunCheckCommand | null) => {
    run: (task: ScheduledTask, directory: string) => Promise<string | null>;
    statePatch: (status: 'sent' | 'error' | 'skipped', error: string | undefined) => ScheduledTaskStatePatch;
};
export declare const isCommandPrompt: (prompt: string) => boolean;
export declare const withCheckContext: (text: string, context: string | null) => string;
