import type { PullRequestQuery, ReferenceDetail } from './contracts.js';
type PullSideReads = Pick<NonNullable<ReferenceDetail['pull']>, 'stack' | 'mergeBypass'>;
export declare function readPullSideReads(query: PullRequestQuery): Promise<PullSideReads>;
export {};
