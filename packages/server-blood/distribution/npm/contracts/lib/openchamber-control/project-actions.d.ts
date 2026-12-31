import type { ProbeUrl } from './action-readiness.js';
import type { createTerminalRuntime } from '../terminal/runtime.js';
import type { ProjectAction } from '../projects/contracts.js';
import type { ControlInput } from './contracts.js';
type TerminalRuntime = Pick<ReturnType<typeof createTerminalRuntime>, 'listTerminals' | 'readTerminal' | 'createSession' | 'closeTerminal'>;
interface ProjectActionsSettings {
    agentActionsToolEnabled?: unknown;
    terminalShell?: unknown;
    terminalLoginShells?: unknown;
    projects?: unknown;
}
interface MergedSetup {
    projectActions: (ProjectAction & {
        source?: 'shared' | 'personal';
    })[];
    trust: {
        trusted: boolean;
    };
}
interface OpenUrlCheckout {
    branch: string | null;
    linkedWorktree: boolean;
}
export interface ProjectActionsDependencies {
    readSettings: () => Promise<ProjectActionsSettings | null>;
    getTerminalRuntime: () => TerminalRuntime | null;
    projectPathFor: (directory: string) => Promise<string>;
    readProjectSetup: (projectId: string) => Promise<MergedSetup>;
    readCheckout?: (directory: string) => Promise<OpenUrlCheckout>;
    platform?: NodeJS.Platform;
    probeUrl?: ProbeUrl;
    readyWait?: {
        limitMs: number;
        pollMs: number;
    };
}
type StartedBy = 'you' | 'the user' | 'another session';
export declare const fillOpenUrlTemplate: (template: string, { branch, linkedWorktree }: OpenUrlCheckout) => string;
export declare const createProjectActionsTool: ({ readSettings, getTerminalRuntime, projectPathFor, readProjectSetup, readCheckout, platform, probeUrl, readyWait, }: ProjectActionsDependencies) => {
    execute: (action: string, input: ControlInput, context: {
        directory: string | null;
        sessionId: string | null;
        signal?: AbortSignal | undefined;
    }) => Promise<{
        platform: "aix" | "android" | "cygwin" | "darwin" | "freebsd" | "haiku" | "linux" | "macos" | "netbsd" | "openbsd" | "sunos" | "win32" | "windows";
        actions: {
            url?: string;
            id: string;
            name: string;
            command: string;
            directory: string;
            needsTrust: boolean;
            run: {
                status: "exited" | "running";
                startedBy: StartedBy;
                startedAt: number | null;
            } | null;
        }[];
        status?: undefined;
        exitCode?: undefined;
        startedBy?: undefined;
        text?: undefined;
        truncated?: undefined;
        note?: undefined;
        stopped?: undefined;
        id?: undefined;
    } | {
        url?: string;
        started: boolean;
        startedBy: StartedBy;
        directory: string;
        ready: boolean;
        exitCode: number | null;
        output: string;
        platform?: undefined;
        actions?: undefined;
        note: string;
        status?: undefined;
        text?: undefined;
        truncated?: undefined;
        stopped?: undefined;
        id?: undefined;
    } | {
        url?: string;
        started: boolean;
        startedBy: StartedBy;
        directory: string;
        exitCode?: undefined;
        ready: boolean;
        output?: undefined;
        platform?: undefined;
        actions?: undefined;
        note: string;
        status?: undefined;
        text?: undefined;
        truncated?: undefined;
        stopped?: undefined;
        id?: undefined;
    } | {
        url?: string;
        started: boolean;
        startedBy: StartedBy;
        directory: string;
        exitCode?: undefined;
        ready: boolean;
        output: string;
        platform?: undefined;
        actions?: undefined;
        note: string;
        status?: undefined;
        text?: undefined;
        truncated?: undefined;
        stopped?: undefined;
        id?: undefined;
    } | {
        url?: string;
        ready: boolean;
        exitCode: number | null;
        output: string;
        platform?: undefined;
        actions?: undefined;
        started: boolean;
        id: string;
        directory: string;
        note: string;
        status?: undefined;
        startedBy?: undefined;
        text?: undefined;
        truncated?: undefined;
        stopped?: undefined;
    } | {
        url?: string;
        exitCode?: undefined;
        ready: boolean;
        output?: undefined;
        platform?: undefined;
        actions?: undefined;
        started: boolean;
        id: string;
        directory: string;
        note: string;
        status?: undefined;
        startedBy?: undefined;
        text?: undefined;
        truncated?: undefined;
        stopped?: undefined;
    } | {
        url?: string;
        exitCode?: undefined;
        ready: boolean;
        output: string;
        platform?: undefined;
        actions?: undefined;
        started: boolean;
        id: string;
        directory: string;
        note: string;
        status?: undefined;
        startedBy?: undefined;
        text?: undefined;
        truncated?: undefined;
        stopped?: undefined;
    } | {
        platform?: undefined;
        actions?: undefined;
        id: string;
        status: "exited" | "running";
        exitCode: number | null;
        startedBy: StartedBy;
        text: string;
        truncated: boolean;
        note?: undefined;
        stopped?: undefined;
    } | {
        platform?: undefined;
        actions?: undefined;
        status?: undefined;
        exitCode?: undefined;
        startedBy?: undefined;
        text?: undefined;
        truncated?: undefined;
        stopped: boolean;
        id: string;
        note: string;
    } | {
        platform?: undefined;
        actions?: undefined;
        status?: undefined;
        exitCode?: undefined;
        startedBy?: undefined;
        text?: undefined;
        truncated?: undefined;
        note?: undefined;
        stopped: boolean;
        id: string;
    }>;
    hasActions: (directory: string) => Promise<boolean>;
    stopSessionRuns: (sessionId: string) => Promise<number>;
};
export {};
