import { sshHostNameOf } from '../../git/ssh-host-alias.js';
import type { DiscoveryMetadata, DiscoveryRepository } from '../contracts.js';
export interface GitHubRepository {
    owner: string;
    repo: string;
    host: string;
    url: string;
}
export declare const parseGitHubRemoteUrl: (raw: string | number | null | undefined) => GitHubRepository | null;
export declare function resolveGitHubRepoFromDirectory(directory: string, remoteName?: string, resolveHostName?: typeof sshHostNameOf): Promise<{
    repo: null;
    remoteUrl: null;
} | {
    repo: GitHubRepository | null;
    remoteUrl: string;
}>;
export declare const canonicalRepository: <Repo extends DiscoveryRepository>(repo: Repo, metadata: DiscoveryMetadata | null) => Repo;
