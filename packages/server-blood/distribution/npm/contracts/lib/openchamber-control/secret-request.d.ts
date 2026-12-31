import fs from 'node:fs/promises';
import { createPageAnswers } from './render-page.js';
import { createSecretRuns } from './secret-run.js';
import type { SavedSecretStore } from './secret-run.js';
import type { EnvironmentStore } from '../environment/store.js';
import type { ActionContext, ControlInput } from './contracts.js';
interface SecretInput {
    label?: unknown;
    reason?: unknown;
    placeholder?: unknown;
}
export interface SecretAnswerInput {
    sessionId?: unknown;
    callId?: unknown;
    declined?: unknown;
    value?: unknown;
    values?: unknown;
    remember?: unknown;
    save?: unknown;
    saveGlobally?: unknown;
    saved?: unknown;
    env?: unknown;
}
interface SecretForgetInput {
    saved?: unknown;
}
interface SavedSecretsOptions {
    store: Pick<EnvironmentStore, 'projectSecrets' | 'userSecrets' | 'updateUser' | 'updateProject' | 'removeSecrets'>;
    projectIdFor: (directory: string) => Promise<string | null>;
}
interface SecretContext extends ActionContext {
    sessionId?: string | null;
    callId?: string | null;
}
interface SecretFilesOptions {
    directory: string;
    now?: () => number;
    fsPromises?: Pick<typeof fs, 'mkdir' | 'chmod' | 'writeFile' | 'rm' | 'readdir' | 'stat'>;
}
interface SecretRequestsOptions {
    isEnabled: () => boolean | Promise<boolean>;
    files?: ReturnType<typeof createSecretFiles> | null;
    onWaitChange?: NonNullable<Parameters<typeof createPageAnswers>[0]>['onWaitChange'];
    hasUnreadChat?: (sessionId: string) => Promise<boolean>;
    leases?: Parameters<typeof createSecretRuns>[0]['leases'];
    saved?: Parameters<typeof createSecretRuns>[0]['saved'];
}
export declare const SECRET_REQUEST_MAX_LABEL_LENGTH = 120;
export declare const SECRET_REQUEST_MAX_REASON_LENGTH = 1000;
export declare const SECRET_REQUEST_MAX_PLACEHOLDER_LENGTH = 80;
export declare const SECRET_FILE_LIFETIME_MS: number;
export declare const SECRET_REQUEST_CLOSED_IN_CHAT_NOTE = "The user wrote in the chat before the call finished; their message follows this result. If the card was still waiting, they gave no secret; if they pasted one in the chat, tell them to rotate it, since the chat keeps it. A command secret.run had started was stopped.";
export declare const SECRET_CONNECTION_LOST_NOTE = "The connection to OpenChamber was lost before this call finished, so its card is closed and no result came back. If secret.run had already started its command, that command may have finished or may still be running. Don't call this again on your own: say what is blocked and end your turn; the user can ask you to continue.";
export declare const INSECURE_SECRET_ANSWER_ERROR = "This window reaches OpenChamber over plain HTTP from another computer, so the secret was not sent. Open OpenChamber over HTTPS, through the relay, or on the computer it runs on.";
export declare const carriesSecretValue: (input: SecretAnswerInput) => boolean;
export declare const createSecretFiles: ({ directory, now, fsPromises }: SecretFilesOptions) => {
    write: (value: string) => Promise<string>;
    remove: (file: string) => Promise<void>;
    sweep: () => Promise<void>;
};
export declare const createSavedSecrets: ({ store, projectIdFor }: SavedSecretsOptions) => SavedSecretStore;
export declare const createSecretRequests: ({ isEnabled, files, onWaitChange, hasUnreadChat, leases, saved }: SecretRequestsOptions) => {
    execute: (action: string, input: ControlInput, call: SecretContext & {
        authorized?: boolean;
    }) => Promise<{
        project: string[];
        global: string[];
        note: string;
    }> | Promise<{
        answer: {
            answered: boolean;
            reason: string;
            file?: undefined;
            status?: undefined;
        };
        note: string;
    } | {
        answer: {
            answered?: undefined;
            reason?: undefined;
            status: string;
            file: string;
        };
        note: string;
    } | {
        answer: {
            answered?: undefined;
            reason?: undefined;
            file?: undefined;
            status: string;
        };
        note: string;
    }> | Promise<import("./secret-run.js").SecretRunResult | {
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
    }> | Promise<{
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
    request: (input: SecretInput, { sessionId, callId, directory, signal }?: SecretContext) => Promise<{
        answer: {
            answered: boolean;
            reason: string;
            file?: undefined;
            status?: undefined;
        };
        note: string;
    } | {
        answer: {
            answered?: undefined;
            reason?: undefined;
            status: string;
            file: string;
        };
        note: string;
    } | {
        answer: {
            answered?: undefined;
            reason?: undefined;
            file?: undefined;
            status: string;
        };
        note: string;
    }>;
    run: (input: Parameters<ReturnType<typeof createSecretRuns>['execute']>[0], options?: SecretContext & {
        authorized?: boolean;
    }) => Promise<import("./secret-run.js").SecretRunResult | {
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
    forget: (input: SecretForgetInput, call?: SecretContext) => Promise<{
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
    answer: (input?: SecretAnswerInput) => Promise<{
        status: string;
    }>;
    fields: (input?: Pick<SecretAnswerInput, 'sessionId' | 'callId'>) => {
        fields: string[];
        reused: string[];
        saved: string[];
        savedGlobally: string[];
        savedInBoth: string[];
        canSave: boolean;
        canSaveGlobally: boolean;
    };
    isWaiting: (input: Pick<SecretAnswerInput, 'sessionId' | 'callId'>) => boolean;
    forgetSaved: (input?: Pick<SecretAnswerInput, 'sessionId' | 'callId' | 'env'>) => Promise<{
        fields: string[];
        reused: string[];
        saved: string[];
        savedGlobally: string[];
        savedInBoth: string[];
        canSave: boolean;
        canSaveGlobally: boolean;
    }>;
    release: (sessionId: string) => void;
};
export {};
