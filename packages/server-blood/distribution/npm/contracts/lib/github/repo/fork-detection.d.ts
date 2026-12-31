import type { Octokit } from '@octokit/rest';
import type { GitHubRepository } from './index.js';
export interface RepoNetworkOptions {
    strictErrors?: boolean;
}
export interface NetworkRepository extends GitHubRepository {
    source: 'origin' | 'upstream';
    renamedFrom?: Pick<GitHubRepository, 'owner' | 'repo'>;
}
export declare function resolveRepoNetwork(octokit: Octokit, directory: string, remoteName?: string, options?: RepoNetworkOptions): Promise<NetworkRepository[] | null>;
