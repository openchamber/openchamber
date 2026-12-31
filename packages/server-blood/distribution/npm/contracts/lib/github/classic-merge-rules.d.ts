import type { PullRequestQuery } from './contracts.js';
export type ClassicMergeRules = 'follows' | 'would-bypass' | 'unknown';
export declare function readClassicMergeRules(query: PullRequestQuery): Promise<ClassicMergeRules>;
