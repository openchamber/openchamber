import type { GitCommandResult, WorktreeEntry } from './service-contracts.js';
interface IntegratePublisherDependencies {
    runGit(cwd: string, args: string[]): Promise<GitCommandResult>;
    listWorktrees(repoRoot: string): Promise<WorktreeEntry[]>;
    pathExists(target: string): Promise<boolean>;
}
export declare const createIntegratePublisher: ({ runGit, listWorktrees, pathExists }: IntegratePublisherDependencies) => {
    readHead: (tmpDir: string) => Promise<string>;
    readBranchTip: (repoRoot: string, targetBranch: string) => Promise<string>;
    findBranchCheckout: (repoRoot: string, targetBranch: string) => Promise<string>;
    fastForwardToUpstream: (tmpDir: string, targetBranch: string) => Promise<void>;
    publish: ({ repoRoot, targetBranch, targetSha, tmpDir, result }: {
        repoRoot: string;
        targetBranch: string;
        targetSha: string;
        tmpDir: string;
        result: string;
    }) => Promise<void>;
};
export {};
