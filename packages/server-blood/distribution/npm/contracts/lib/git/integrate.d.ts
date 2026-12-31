import type { createIntegrateCheckouts } from './integrate-checkouts.js';
import type { createIntegratePublisher } from './integrate-publish.js';
import type { GitCommandResult, IntegratePlanInput, IntegrateStateInput } from './service-contracts.js';
export interface IntegrateConflictDetails {
    statusPorcelain: string;
    unmergedFiles: string[];
    diff: string;
    currentPatchMeta: string;
    currentPatch: string;
}
type ConflictReason = 'changed' | 'alreadyOpen' | 'sessionsHeld';
interface IntegrationDependencies {
    runGit(cwd: string, args: string[]): Promise<GitCommandResult>;
    runGitOrThrow(cwd: string, args: string[], failure: string): Promise<GitCommandResult>;
    publisher: ReturnType<typeof createIntegratePublisher>;
    checkouts: ReturnType<typeof createIntegrateCheckouts>;
    readDetails(checkout: string): Promise<IntegrateConflictDetails>;
    normalizePath<Value>(value: Value, fieldName: string): string;
}
export declare const normalizeIntegrateBranch: <Value>(value: Value, fieldName: string) => string;
export declare const createIntegration: ({ runGit, runGitOrThrow, publisher, checkouts, readDetails, normalizePath }: IntegrationDependencies) => {
    integrateWorktreeCommits: (input?: IntegratePlanInput) => Promise<{
        kind: 'conflict';
        state: {
            repoRoot: string;
            tempWorktreePath: string;
            revision: number;
            sourceBranch: string;
            targetBranch: string;
            targetSha: string;
            pickBase: string;
            commits: string[];
            skippedCommits: string[];
            remainingCommits: string[];
            currentCommit: string;
            finish: {
                outcome: "aborted" | "published" | "publishing";
                moved: number;
                result?: string | undefined;
            } | undefined;
        };
        details: IntegrateConflictDetails;
        message: string | undefined;
        reason: ConflictReason | undefined;
    } | {
        kind: 'busy';
    } | {
        kind: 'success';
        moved: number;
    } | {
        kind: 'noop';
        reason: string;
    }>;
    abortIntegrate: (input?: IntegrateStateInput) => Promise<{
        kind: 'conflict';
        state: {
            repoRoot: string;
            tempWorktreePath: string;
            revision: number;
            sourceBranch: string;
            targetBranch: string;
            targetSha: string;
            pickBase: string;
            commits: string[];
            skippedCommits: string[];
            remainingCommits: string[];
            currentCommit: string;
            finish: {
                outcome: "aborted" | "published" | "publishing";
                moved: number;
                result?: string | undefined;
            } | undefined;
        };
        details: IntegrateConflictDetails;
        message: string | undefined;
        reason: ConflictReason | undefined;
    } | {
        kind: 'busy';
    } | {
        kind: 'gone';
    } | {
        success: boolean;
        kind: "aborted" | "kept" | "success";
        moved: number;
        kept: boolean;
        sessionsMoved: number;
        sessionsDirectory: string | null;
    }>;
    continueIntegrate: (input?: IntegrateStateInput) => Promise<{
        kind: 'conflict';
        state: {
            repoRoot: string;
            tempWorktreePath: string;
            revision: number;
            sourceBranch: string;
            targetBranch: string;
            targetSha: string;
            pickBase: string;
            commits: string[];
            skippedCommits: string[];
            remainingCommits: string[];
            currentCommit: string;
            finish: {
                outcome: "aborted" | "published" | "publishing";
                moved: number;
                result?: string | undefined;
            } | undefined;
        };
        details: IntegrateConflictDetails;
        message: string | undefined;
        reason: ConflictReason | undefined;
    } | {
        kind: 'busy';
    } | {
        kind: 'gone';
    } | {
        success: boolean;
        kind: "aborted" | "kept" | "success";
        moved: number;
        kept: boolean;
        sessionsMoved: number;
        sessionsDirectory: string | null;
    }>;
    resumeFinishing: (directory: string) => void;
    listIntegrateConflicts: <Value>(directory: Value) => Promise<{
        kind: 'conflict';
        state: {
            repoRoot: string;
            tempWorktreePath: string;
            revision: number;
            sourceBranch: string;
            targetBranch: string;
            targetSha: string;
            pickBase: string;
            commits: string[];
            skippedCommits: string[];
            remainingCommits: string[];
            currentCommit: string;
            finish: {
                outcome: "aborted" | "published" | "publishing";
                moved: number;
                result?: string | undefined;
            } | undefined;
        };
        details: IntegrateConflictDetails;
        message: string | undefined;
        reason: ConflictReason | undefined;
    }[]>;
    takeMissedRead: (directory: string) => Promise<boolean>;
};
export {};
