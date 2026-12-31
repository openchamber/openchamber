import type { GitCommandResult } from './service-contracts.js';
export declare const isUnbornHeadTarget: (runGit: (args: string[]) => Promise<GitCommandResult>, target?: string) => Promise<boolean>;
