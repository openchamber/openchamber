import type { SimpleGit } from 'simple-git';
export declare class CheckedOutBranchChangedError extends Error {
}
export declare function pinCheckedOutBranch(git: SimpleGit, headRef: string): Promise<{
    headCommit: string;
    assertUnchanged: () => Promise<void>;
}>;
