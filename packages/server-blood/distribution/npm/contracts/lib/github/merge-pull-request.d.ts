import type { Octokit } from './contracts.js';
import { enableMergeWhenReady } from './merge-when-ready.js';
import type { MutationResult } from '../source-control/mutation-storage.js';
type Project = Parameters<typeof enableMergeWhenReady>[1];
type MergeTarget = Parameters<typeof enableMergeWhenReady>[2];
export type MergeMethod = 'merge' | 'squash' | 'rebase';
interface MergeRequest {
    octokit: Octokit;
    project: Project;
    target: MergeTarget;
    method: MergeMethod;
    bypassRules: boolean;
}
export declare const mergePullRequest: ({ octokit, project, target, method, bypassRules }: MergeRequest) => Promise<MutationResult>;
export {};
