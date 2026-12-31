import type { SimpleGit } from 'simple-git';
import type { GitOptions, RepositoryGitContext } from './service-contracts.js';
export declare function createWorkingTreeRangeDiff(createGit: (directory: string, options?: GitOptions) => Promise<SimpleGit>): (context: RepositoryGitContext, baseRef: string, headRef: string, args: string[], paths?: string[]) => Promise<{
    output: string;
    mergeBase: string;
}>;
