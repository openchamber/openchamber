import type { createPageAnswers } from './render-page.js';
import type { ActionContext } from './contracts.js';
export interface SecretRunInput {
    program?: unknown;
    args?: unknown;
    reason?: unknown;
    inputs?: unknown;
    timeoutMs?: unknown;
}
interface SecretValues {
    [env: string]: string;
}
type SavedScope = 'project' | 'global';
export interface StoredSecrets {
    projectId: string | null;
    project: SecretValues;
    global: SecretValues;
}
export interface SavedSecretStore {
    read: (directory: string) => Promise<StoredSecrets>;
    write: (scope: SavedScope, projectId: string | null, patch: Record<string, string | null>) => Promise<void>;
    remove: (projectId: string | null, expected: {
        project: SecretValues;
        global: SecretValues;
    }) => Promise<void>;
}
interface SecretCommandResult {
    outcome: 'exited' | 'timeout' | 'not-started' | 'killed';
    exitCode: number | null;
    stdout: string;
    stderr: string;
    error?: string;
}
export interface SecretRunResult {
    answer: {
        status: 'ran';
        outcome: SecretCommandResult['outcome'];
        exitCode: number | null;
    };
    stdout: string;
    stderr: string;
    remembered: string[];
    note: string;
    saved?: string[];
    notSaved?: string[];
    truncated?: {
        stdout: boolean;
        stderr: boolean;
    };
    error?: string;
}
export interface SecretRunContext extends ActionContext {
    sessionId?: string | null;
    callId?: string | null;
    authorized?: boolean;
}
export interface SecretRunsOptions {
    waits: Pick<ReturnType<typeof createPageAnswers>, 'wait'>;
    hasUnreadChat: (sessionId: string) => Promise<boolean>;
    leases?: ReturnType<typeof createSecretLeases> | undefined;
    saved?: SavedSecretStore | null | undefined;
}
interface SecretSubmissionInput {
    values?: unknown;
    remember?: unknown;
    save?: unknown;
    saveGlobally?: unknown;
    saved?: unknown;
}
type SettleSecret = (sessionId: string, callId: string, summary: string, data: null) => void;
export declare const SECRET_RUN_MAX_INPUTS = 8;
export declare const SECRET_RUN_MAX_LABEL_LENGTH = 120;
export declare const SECRET_RUN_MAX_PLACEHOLDER_LENGTH = 80;
export declare const SECRET_RUN_DEFAULT_TIMEOUT_MS = 120000;
export declare const SECRET_RUN_MAX_TIMEOUT_MS = 600000;
export declare const SECRET_LEASE_MS: number;
export declare function secretRunCommandLine(program: string, args: readonly string[]): string;
export declare function secretRunCommand(input: Pick<SecretRunInput, 'program' | 'args'> | null | undefined): {
    error: string;
    program?: undefined;
    args?: undefined;
} | {
    error?: undefined;
    program: string;
    args: string[];
};
export declare const createSecretLeases: ({ now, leaseMs }?: {
    now?: () => number;
    leaseMs?: number;
}) => {
    read: (sessionId: string, env: string) => string | null;
    keep: (sessionId: string, env: string, value: string) => void;
    forget: (sessionId: string) => number;
};
export declare const redactSecrets: (text: string, values: SecretValues, { cutAtStart }?: {
    cutAtStart?: boolean;
}) => string;
export declare const createSecretRuns: ({ waits, hasUnreadChat, leases, saved }: SecretRunsOptions) => {
    execute: (input: SecretRunInput, { sessionId, callId, directory, signal, authorized }: SecretRunContext) => Promise<SecretRunResult | {
        answer: {
            answered: boolean;
            reason: string;
            status?: undefined;
            outcome?: undefined;
            exitCode?: undefined;
        };
        note: string;
        stdout?: undefined;
        stderr?: undefined;
        remembered?: undefined;
        error?: undefined;
    } | {
        answer: {
            answered?: undefined;
            reason?: undefined;
            status: string;
            outcome?: undefined;
            exitCode?: undefined;
        };
        note: string;
        stdout?: undefined;
        stderr?: undefined;
        remembered?: undefined;
        error?: undefined;
    } | {
        answer: {
            answered?: undefined;
            reason?: undefined;
            status: string;
            outcome: string;
            exitCode: null;
        };
        stdout: string;
        stderr: string;
        remembered: never[];
        error: string;
        note: string;
    }>;
    fieldsFor: (sessionId: string, callId: string) => {
        fields: string[];
        reused: string[];
        saved: string[];
        savedGlobally: string[];
        savedInBoth: string[];
        canSave: boolean;
        canSaveGlobally: boolean;
    } | null;
    submit: (sessionId: string, callId: string, input: SecretSubmissionInput, settle: SettleSecret) => {
        status: string;
    };
    forgetSaved: (sessionId: string, callId: string, env: string) => Promise<{
        fields: string[];
        reused: string[];
        saved: string[];
        savedGlobally: string[];
        savedInBoth: string[];
        canSave: boolean;
        canSaveGlobally: boolean;
    } | null>;
    forget: ({ includeSaved }: {
        includeSaved?: boolean;
    }, { sessionId, callId, directory, signal }: SecretRunContext) => Promise<{
        forgotten: number;
        answer?: undefined;
        note?: undefined;
        forgottenSaved?: undefined;
    } | {
        forgotten: number;
        forgottenSaved: never[];
        answer: {
            answered: boolean;
            reason: string;
        };
        note: string;
    } | {
        answer?: undefined;
        forgotten: number;
        forgottenSaved: never[];
        note: string;
    } | {
        answer?: undefined;
        note?: undefined;
        forgotten: number;
        forgottenSaved: string[];
    }>;
};
export {};
