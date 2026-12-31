import type { SourceControlJson, SourceControlJsonObject, SourceControlMutationTarget } from '@openchamber/sdk';
import type { MutationCompletion } from '../source-control/mutation-storage.js';
import type { Octokit } from './contracts.js';
import type { GitHubMutationInput } from './mutations.js';
type ItemState = 'open' | 'closed';
type Project = Pick<SourceControlMutationTarget['project'], 'owner' | 'name'>;
type DigestOf = <Fields extends {
    target: SourceControlMutationTarget;
}>(fields: Fields) => string;
type MutationError = (message: string) => Error;
type SetState = (update: () => Promise<{
    data?: {
        state?: string;
    };
}>, state: ItemState) => Promise<{
    state: ItemState;
}>;
type NameList = (value: SourceControlJson | undefined, name: string, limit: number) => string[];
interface AssigneeDeps {
    rejected(operation: () => Promise<AssigneeAnswer>): Promise<AssigneeAnswer>;
    invalidProviderPayload(message: string): Error;
    sameNames(left: string[], right: string[]): boolean;
}
interface AssigneeAnswer {
    data?: {
        assignees?: Array<{
            login: string;
        }>;
    };
}
interface PerformStateDeps {
    setState: SetState;
    invalidProviderPayload(message: string): Error;
}
interface StateDeps {
    unknownOutcome(): MutationCompletion;
    definiteFailure(code: string): MutationCompletion;
}
interface ReconcileAssigneeDeps {
    invalidProviderPayload(message: string): Error;
    sameNames(left: string[], right: string[]): boolean;
    unknownOutcome(): MutationCompletion;
}
export declare const normalizeStateOperation: (operation: string, body: SourceControlJsonObject, digestOf: DigestOf, mutationError: MutationError) => {
    input: {
        state: ItemState;
        reason?: undefined;
    };
    digest: (target: SourceControlMutationTarget) => string;
} | {
    input: {
        state: ItemState;
        reason: any;
    };
    digest: (target: SourceControlMutationTarget) => string;
};
export declare const normalizeAssignees: (body: SourceControlJsonObject, limits: {
    reviewersMax: number;
}, digestOf: DigestOf, nameList: NameList) => {
    input: {
        assignees: string[];
    };
    digest: (target: SourceControlMutationTarget) => string;
};
export declare const performAssignees: (octokit: Octokit, project: Project, target: SourceControlMutationTarget, input: GitHubMutationInput, deps: AssigneeDeps) => Promise<{}>;
export declare const reconcileAssignees: (octokit: Octokit, target: SourceControlMutationTarget, input: GitHubMutationInput, deps: ReconcileAssigneeDeps) => Promise<MutationCompletion>;
export declare const performIssueState: (octokit: Octokit, project: Project, target: SourceControlMutationTarget, input: GitHubMutationInput, deps: PerformStateDeps) => Promise<{
    state: ItemState;
}>;
export declare const reconcileIssueState: (octokit: Octokit, target: SourceControlMutationTarget, input: GitHubMutationInput, deps: StateDeps) => Promise<MutationCompletion>;
export {};
