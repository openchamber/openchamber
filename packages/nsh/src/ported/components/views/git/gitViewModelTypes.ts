import { z } from "zod";

export type GitmojiEntry = {
  emoji: string;
  code: string;
  description: string;
};

export type SyncAction = 'fetch' | 'pull' | 'sync' | 'publish' | null;

export type BranchOperation = 'merge' | 'rebase' | null;
export type HistoryBranchDivider = {
  firstBaseHash: string;
  branchName: string;
  baseName: string;
  direction: 'up' | 'down';
} | null;

export const storedConflictSchema = z.object({
  directory: z.string(),
  conflictFiles: z.array(z.string()).optional(),
  operation: z.enum(['merge', 'rebase']).optional(),
});

export const GIT_DIFF_PRIORITY_PREFETCH_LIMIT = 40;
export const GIT_DIFF_PRIORITY_BASELINE_LIMIT = 20;
