import fs from 'node:fs/promises';
import type { SourceControlMutationTarget, SourceControlProjectRef } from '@openchamber/sdk';
import type { AccountIdentity, ResolvedMutationTarget } from './provider-contract.js';
export interface MutationResult {
    project?: SourceControlProjectRef;
    number?: number;
    head?: string;
    base?: string;
    headSha?: string;
    state?: string;
    merged?: boolean;
    outcome?: 'queued' | 'merging' | 'auto-merge' | 'cancelled';
    stacked?: boolean;
    ready?: boolean;
    draft?: boolean;
    commented?: boolean;
    failureStatus?: number;
    failureCode?: string;
}
export interface MutationRecord {
    key: string;
    inputDigest: string;
    kind: string;
    actor: AccountIdentity;
    target: SourceControlMutationTarget;
    state: 'running' | 'succeeded' | 'failed' | 'outcome-unknown';
    startedAt: number;
    updatedAt: number;
    expiresAt: number;
    result?: MutationResult;
}
export type MutationClaim = Omit<MutationRecord, 'state' | 'startedAt' | 'updatedAt' | 'expiresAt' | 'result' | 'target'> & {
    target: ResolvedMutationTarget;
};
export interface MutationCompletion {
    state: Exclude<MutationRecord['state'], 'running'>;
    result?: MutationResult | undefined;
}
type MutationResultInput = {
    [Field in Exclude<keyof MutationResult, 'failureCode'>]?: MutationResult[Field] | undefined;
} & {
    failureCode?: unknown;
};
export interface MutationCompletionInput {
    state: MutationCompletion['state'];
    result?: MutationResultInput | undefined;
}
export interface MutationClaimResult {
    status: 'claimed' | 'existing' | 'conflict';
    record: MutationRecord;
}
interface MutationStoreOptions {
    filePath: string;
    fsImpl?: typeof fs;
    lockWaitMs?: number;
    now?: () => number;
    maxRecords?: number;
    terminalTtlMs?: number;
}
export declare const SOURCE_CONTROL_MUTATION_KINDS: readonly string[];
export declare function createMutationStore({ filePath, fsImpl, lockWaitMs, now, maxRecords, terminalTtlMs, }: MutationStoreOptions): {
    claim: (record: MutationClaim) => Promise<MutationClaimResult>;
    complete: (key: string, inputDigest: string, completion: MutationCompletionInput) => Promise<MutationRecord>;
    read: (key: string) => Promise<MutationRecord | null>;
    list: () => Promise<MutationRecord[]>;
    withExecutionLock: <Result>(key: string, operation: () => Result | Promise<Result>) => Promise<Result>;
};
export {};
