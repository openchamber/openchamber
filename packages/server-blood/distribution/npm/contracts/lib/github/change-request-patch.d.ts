import { getOctokitForAccountId, getOctokitForHost } from './octokit.js';
import { resolveGitHubRepoFromDirectory } from './repo/index.js';
import { resolveRepoNetwork } from './repo/fork-detection.js';
import type { SourceControlIdentity } from './octokit.js';
interface Repository {
    owner: string;
    repo: string;
}
export interface ChangeRequestPatchInput {
    session?: {
        accountId: string;
    };
    directory: string;
    remote: string;
    number: number;
    sourceRepo?: Repository | null | undefined;
    linked?: boolean;
}
export interface ChangeRequestFileInput extends ChangeRequestPatchInput {
    path: string;
    previousPath?: string | undefined;
    status?: string;
    binary?: boolean | undefined;
}
export interface ChangeRequestPatchDependencies {
    resolveGitHubRepoFromDirectory?: typeof resolveGitHubRepoFromDirectory;
    resolveRepoNetwork?: typeof resolveRepoNetwork;
    getOctokitForHost?: typeof getOctokitForHost;
    getOctokitForAccountId?: typeof getOctokitForAccountId;
    onAccountUnavailable?: ((identity: SourceControlIdentity) => void | Promise<void>) | undefined;
}
export declare function readGitHubChangeRequestPatch(input: ChangeRequestPatchInput, dependencies?: ChangeRequestPatchDependencies): Promise<{
    patch: unknown;
    meta: {
        owner: string;
        repo: string;
        number: number;
    };
}>;
export declare function readGitHubChangeRequestFile(input: ChangeRequestFileInput, dependencies?: ChangeRequestPatchDependencies): Promise<{
    original: string;
    modified: string;
}>;
export {};
