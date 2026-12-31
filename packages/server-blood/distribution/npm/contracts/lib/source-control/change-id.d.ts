export interface GitCommandOptions {
    input?: string;
    env?: NodeJS.ProcessEnv;
}
export type GitCommand = (directory: string, args: string[], options?: GitCommandOptions) => Promise<string>;
export declare const runGit: GitCommand;
export declare function readBranchTip(directory: string, branch: string, { git }?: {
    git?: GitCommand | undefined;
}): Promise<string | null>;
export declare function readBranchChangeIds(directory: string, branch: string, { git }?: {
    git?: GitCommand | undefined;
}): Promise<{
    head: {
        sha: string;
        changeId: string | null;
    };
}>;
export declare function addChangeIdToHead<Head>(directory: string, expectedHead: Head, { git }?: {
    git?: GitCommand | undefined;
}): Promise<{
    sha: string;
    changeId: string;
    branch: string;
}>;
