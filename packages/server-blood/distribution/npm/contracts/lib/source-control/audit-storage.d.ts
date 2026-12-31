import fs from 'node:fs/promises';
export interface AuditRuntime {
    id: string;
    platform: string;
    label?: string;
}
type SingleTransportReference = {
    kind: 'anonymous';
} | {
    kind: 'managed';
    credentialId: string;
} | {
    kind: 'system';
    marker: 'system-credentials' | 'local-checkout-actions';
};
interface AuxiliaryTransportEntry {
    kind: 'submodule' | 'lfs';
    endpointFingerprint: string;
    transport: SingleTransportReference;
}
type AuditTransportReference = SingleTransportReference | null | {
    kind: 'auxiliary';
    entries: AuxiliaryTransportEntry[];
} | {
    kind: 'sync';
    fetch: SingleTransportReference;
    push: SingleTransportReference;
};
interface RemoteTarget {
    role: 'operation' | 'fetch' | 'push';
    name: string;
    endpointFingerprint: string;
    sourceRef?: string;
    destinationRef?: string;
}
interface AuxiliaryTarget {
    kind: 'submodule' | 'lfs';
    endpointFingerprint: string;
}
interface GitTarget {
    kind: 'git-network';
    operation: string;
    remotes: RemoteTarget[];
    destination?: {
        displayName: string;
        fingerprint: string;
    };
    fetchScope?: 'remote';
    force?: boolean;
    auxiliaries?: AuxiliaryTarget[];
}
interface ProviderTarget {
    kind: 'issue' | 'discussion' | 'change-request';
    operation: string;
    projectId: string;
    number?: number;
    head?: string;
    base?: string;
    headSha?: string;
}
type AuditTarget = GitTarget | ProviderTarget;
type AuditState = 'planned' | 'running' | 'succeeded' | 'partial' | 'conflicted' | 'failed' | 'cancelled' | 'outcome-unknown';
export interface AuditResult {
    state: Exclude<AuditState, 'planned' | 'running'>;
    errorCode: string | null;
    steps: string[];
}
export type AuditResultInput = Omit<AuditResult, 'state'> & {
    state: string;
};
export interface AuditRecord {
    id: string;
    initiator: 'user';
    executorKind: 'openchamber-server-git' | 'provider-api';
    runtime: AuditRuntime;
    repositoryId: string | null;
    providerAccountId: string | null;
    transportReference: AuditTransportReference;
    target: AuditTarget;
    state: AuditState;
    plannedAt: number;
    startedAt: number | null;
    finishedAt: number | null;
    result: AuditResult | null;
    expiresAt: number | null;
}
export type AuditPlan = Omit<AuditRecord, 'state' | 'plannedAt' | 'startedAt' | 'finishedAt' | 'result' | 'expiresAt'> & {
    plannedAt?: number;
};
interface AuditStoreOptions {
    filePath?: string;
    fsImpl?: typeof fs;
    lockWaitMs?: number;
    now?: () => number;
    maxRecords?: number;
    terminalTtlMs?: number;
}
export declare const providerTargetKind: (operation: string) => "change-request" | "discussion" | "issue";
export declare function createSourceControlAuditStore({ filePath, fsImpl, lockWaitMs, now, maxRecords, terminalTtlMs, }?: AuditStoreOptions): Readonly<{
    plan: (input: AuditPlan) => Promise<{
        status: string;
        record: AuditRecord;
    }>;
    start: (id: string) => Promise<AuditRecord>;
    finish: (id: string, result: AuditResultInput) => Promise<AuditRecord>;
    read: (id: string) => Promise<AuditRecord | null>;
    list: () => Promise<AuditRecord[]>;
}>;
export {};
