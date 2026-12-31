import type { GitCommandOptions, GitCommandResult } from './service-contracts.js';
type RunGit = (cwd: string, args: string[], options?: GitCommandOptions) => Promise<GitCommandResult>;
interface Dependencies {
    runGit: RunGit;
    gitEnv: (directory: string) => Promise<NodeJS.ProcessEnv>;
    commitEnv: (directory: string) => Promise<NodeJS.ProcessEnv>;
}
export type WorktreeState = {
    head: string;
    tree: string;
    staged?: string;
};
export declare const createWorktreeSnapshots: ({ runGit, gitEnv, commitEnv }: Dependencies) => {
    readState: (directory: string, { withStaged }?: {
        withStaged?: boolean | undefined;
    }) => Promise<WorktreeState>;
    commit: (directory: string, { head, tree, staged }: WorktreeState, message: string) => Promise<string>;
    applyWithStaged: (directory: string, archive: {
        commit: string;
        head: string;
    }, stagedParent: string, env: NodeJS.ProcessEnv) => Promise<boolean>;
    stageAgainWhatNeitherIndexNorFilesHold: (directory: string, archivedHead: string, stagedParent: string) => Promise<void>;
};
export {};
