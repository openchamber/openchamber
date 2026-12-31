import type { SourceControlJson, SourceControlJsonObject, SourceControlMutationTarget } from '@openchamber/sdk';
import type { MutationCompletion } from '../source-control/mutation-storage.js';
import type { Octokit, MutationPull } from './contracts.js';
import type { GitHubMutationInput, GitHubMutationTarget } from './mutations.js';
import type { JsonObject } from '../shared/json-values.js';
type MutationTarget = SourceControlMutationTarget;
type Project = Pick<MutationTarget['project'], 'owner' | 'name'>;
type DigestOf = <Fields extends {
    target: MutationTarget;
}>(fields: Fields) => string;
type MutationError = (message: string) => Error;
type RequiredText = (value: SourceControlJson | undefined, name: string) => string;
type ProviderString = (value: unknown) => value is string;
export declare const CHANGE_REQUEST_WRITE_ROUTES: Readonly<{
    '/pr/base': "base";
    '/pr/update-branch': "update-branch";
    '/pr/rebase': "rebase";
}>;
interface ChangeRequestWriteDeps {
    requireMutationPullRequest(raw: MutationPull | null | undefined, message: string, octokit: Octokit): MutationPull;
    sameProject(left: Project | null, right: Project): boolean;
    pullTargetProject(pull: MutationPull): Project;
    targetMatches(expected: Pick<MutationTarget, 'number' | 'head' | 'base' | 'headSha'>, pull: MutationPull): boolean;
    invalidProviderPayload(message: string): Error;
    rejected<Result>(operation: () => Promise<Result>): Promise<Result>;
    isProviderString: ProviderString;
    graphqlWrite(octokit: Octokit, query: string, variables: JsonObject): Promise<void>;
}
export declare const normalizeChangeRequestWrite: (operation: string, body: SourceControlJsonObject, context: {
    target: {
        headSha?: string;
    };
}, digestOf: DigestOf, mutationError: MutationError, requiredText: RequiredText, isProviderString: ProviderString) => {
    input: {
        base: string;
        expectedHeadSha?: undefined;
    };
    digest: (target: MutationTarget) => string;
} | {
    input: {
        base?: undefined;
        expectedHeadSha: string;
    };
    digest: (target: MutationTarget) => string;
} | undefined;
export declare const baseReconciled: (pull: MutationPull, input: GitHubMutationInput) => MutationCompletion | undefined;
export declare const performChangeRequestWrite: (operation: string, octokit: Octokit, project: Project, target: MutationTarget, input: GitHubMutationInput, deps: ChangeRequestWriteDeps, providerTarget?: Pick<GitHubMutationTarget, 'pullRequestId'>) => Promise<{}>;
export declare const reconcileUpdateBranch: (octokit: Octokit, target: MutationTarget, deps: {
    requireMutationPullRequest(raw: MutationPull | null | undefined, message: string, octokit: Octokit): MutationPull;
    unknownOutcome(): MutationCompletion;
}) => Promise<MutationCompletion>;
export {};
