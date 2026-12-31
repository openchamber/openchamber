import type { PullRequestQuery } from './contracts.js';
export type MergeBypassHold = {
    kind: 'review' | 'changes_requested' | 'conversations' | 'behind' | 'queue' | 'unknown';
} | {
    kind: 'checks';
    names: string[];
};
export interface MergeBypass {
    headSha: string;
    holds: MergeBypassHold[];
}
export declare function readMergeBypass({ octokit, ...query }: PullRequestQuery): Promise<MergeBypass | null>;
