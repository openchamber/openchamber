import { type ProvisionCall, type ProvisionLogin, type ProvisionProgress } from './provision.js';
export type ProvisionJobState = 'running' | 'done' | 'failed' | 'cancelled';
export interface ProvisionJob {
    nodeId: string;
    state: ProvisionJobState;
    awaitingConsent: boolean;
    signIn: Extract<ProvisionProgress, {
        step: 'sign-in';
    }> | null;
    account: {
        accountId: string;
        email: string;
    } | null;
    storageNotSetUp: boolean;
    enrolment: Extract<ProvisionProgress, {
        step: 'enrolment';
    }> | null;
    invited: boolean;
    awaitingMatch: boolean;
    keysReady: boolean;
    syncing: string[] | null;
    synced: {
        kinds: number;
        held: number;
    } | null;
    logins: ProvisionLogin[];
    syncOff: boolean;
    error: {
        code: string;
        message: string;
    } | null;
    startedAt: number;
}
export interface ProvisionJobsDependencies {
    callNode: (nodeId: string) => ProvisionCall;
    invitationFor: (accountId: string) => Promise<string | null>;
    ownAccountIds: () => string[];
    accountEmail: () => string | null;
    now?: () => number;
    logger?: Pick<Console, 'warn'>;
}
export declare function createProvisionJobs({ callNode, invitationFor, ownAccountIds, accountEmail, now, logger }: ProvisionJobsDependencies): {
    start: (nodeId: string) => ProvisionJob;
    cancel: (nodeId: string) => ProvisionJob | null;
    get: (nodeId: string) => ProvisionJob | null;
    matchSeen: (nodeId: string) => ProvisionJob | null;
    forget: (nodeId: string) => void;
    close: () => void;
};
export type ProvisionJobs = ReturnType<typeof createProvisionJobs>;
