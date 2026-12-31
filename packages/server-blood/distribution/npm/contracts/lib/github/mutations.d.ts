import { reviewCommentPosition } from '../source-control/review-position.js';
import type { MergeMethod } from './merge-pull-request.js';
import type { SourceControlJson, SourceControlJsonObject, SourceControlMutationTarget } from '@openchamber/sdk';
import type { AccountIdentity, ProviderDescriptor, ProviderMutationContext, ProviderSession } from '../source-control/provider-contract.js';
import type { MutationCompletion, MutationRecord, MutationResult } from '../source-control/mutation-storage.js';
import type { GitHubResourceOptions } from './resources.js';
import type { ItemState, Octokit } from './contracts.js';
type MutationTarget = SourceControlMutationTarget;
type Project = Pick<MutationTarget['project'], 'owner' | 'name'>;
type Credential = {
    accountId: string;
    credentialRevision: number;
};
type ReviewPosition = ReturnType<typeof reviewCommentPosition>;
type Discussion = {
    id: string;
    closed: boolean;
    labels: {
        id: string;
        name: string;
    }[];
    title: string | undefined;
    body: string | undefined;
};
interface GitHubMutationOptions {
    descriptor: ProviderDescriptor;
    octokitOf(session: ProviderSession): Octokit & {
        openChamberHost?: string;
    };
    resolveRepo: GitHubResourceOptions['resolveRepo'];
    resolveNetwork: GitHubResourceOptions['resolveNetwork'];
    invalidatePulls(owner: string, repo: string, octokit: Octokit): Promise<void>;
    onSucceeded(input: {
        session: ProviderSession;
        target: MutationTarget;
    }): void;
}
export interface GitHubMutationInput {
    title?: string | undefined;
    body?: string | undefined;
    draft?: boolean | undefined;
    remote?: string | undefined;
    headRemote?: string | undefined;
    head?: string | undefined;
    base?: string | undefined;
    method?: MergeMethod;
    cancel?: boolean;
    bypassRules?: boolean;
    labels?: string[];
    addLabels?: string[];
    removeLabels?: string[];
    reviewers?: string[];
    assignees?: string[];
    replyTo?: string | undefined;
    state?: ItemState;
    reason?: SourceControlJson | undefined;
    commentId?: number | string;
    answer?: boolean;
    threadId?: string;
    resolved?: boolean;
    verdict?: SourceControlJson | undefined;
    path?: string;
    side?: ReviewPosition['side'];
    line?: number;
    startLine?: number;
    expectedHeadSha?: string;
    reviewId?: string | number;
    message?: string;
}
export interface GitHubMutationTarget {
    sourceProject?: Project | null;
    discussion?: Discussion;
    pendingReviewId?: unknown;
    pullRequestId?: unknown;
    already?: boolean;
    nodeId?: string | null;
}
export interface MutationStep {
    session: ProviderSession;
    route: string;
    kind: string;
    input: GitHubMutationInput;
    resolved: {
        providerTarget: GitHubMutationTarget;
        target: MutationTarget;
    };
}
export interface MutationPreparation {
    route: string;
    input: SourceControlJsonObject | null | undefined;
    context: ProviderMutationContext;
    actor: AccountIdentity;
    credential: Credential;
}
export interface MutationResolution {
    session: ProviderSession;
    context: ProviderMutationContext;
    kind: string;
    input: GitHubMutationInput;
    replayOf?: MutationRecord;
}
export interface NormalizedGitHubMutation {
    input: GitHubMutationInput;
    digest(target: MutationTarget): string;
}
export interface GitHubMutationErrorBody {
    error: unknown;
    code: string;
    current?: unknown;
}
export declare function createGitHubMutations({ descriptor, octokitOf, resolveRepo, resolveNetwork, invalidatePulls, onSucceeded }: GitHubMutationOptions): Readonly<{
    routes: readonly string[];
    prepare: ({ route, input, context, actor, credential }: MutationPreparation) => {
        kind: string;
        input: GitHubMutationInput;
        digest: (target: MutationTarget) => string;
    };
    resolveTarget: ({ session, context, kind, input, replayOf }: MutationResolution) => Promise<MutationStep['resolved']>;
    afterSuccess: ({ session, target }: {
        session: ProviderSession;
        target: MutationTarget;
    }) => Promise<void>;
    perform: ({ session, kind, input, resolved }: MutationStep) => Promise<MutationResult>;
    reconcile: ({ session, kind, input, resolved }: MutationStep) => Promise<MutationCompletion>;
    classifyError: (cause: unknown) => "failed" | "outcome-unknown";
    presentError: (cause: unknown) => {
        status: number;
        body: GitHubMutationErrorBody;
    };
}>;
export {};
