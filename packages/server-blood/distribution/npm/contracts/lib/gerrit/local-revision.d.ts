export interface LocalRevision {
    sha: string | null;
    changeId: string | null;
}
export type GerritGitReader = (directory: string, args: string[]) => Promise<string>;
export declare function readLocalRevision(directory: string, branch: string): Promise<LocalRevision>;
export declare function readUpstreamBranch(directory: string, branch: string, primaryRemote: string, { git }?: {
    git?: GerritGitReader;
}): Promise<string | null>;
