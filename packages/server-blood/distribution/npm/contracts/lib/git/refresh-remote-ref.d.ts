import type { SimpleGit } from 'simple-git';
export interface ParsedRemoteBranchRef {
    remote: string;
    branch: string;
    remoteRef: string;
    fullRef: string;
}
export interface RefreshRemoteRefResult {
    updated: boolean;
    oid: string;
}
export type RemoteBranchFetcher = (directory: string, target: ParsedRemoteBranchRef) => Promise<boolean>;
interface RefreshRemoteRefDeps {
    createRepositoryGitContext: (directory: string) => Promise<{
        git: SimpleGit;
        repoRoot: string;
    }>;
    runGitCommand: (cwd: string, args: string[], options?: {
        network?: boolean;
        timeoutMs?: number;
    }) => Promise<{
        success: boolean;
    }>;
}
export declare function createRemoteRefRefresher({ createRepositoryGitContext, runGitCommand }: RefreshRemoteRefDeps): (directory: string, ref: string, { force, fetchBranch }?: {
    force?: boolean;
    fetchBranch?: RemoteBranchFetcher | undefined;
}) => Promise<RefreshRemoteRefResult>;
export {};
