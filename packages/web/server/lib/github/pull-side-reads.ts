import { readMergeBypass } from './merge-bypass.js';
import { fetchPullStack } from './pull-stack.js';
import type { PullRequestQuery, ReferenceDetail } from './contracts.js';

type PullSideReads = Pick<NonNullable<ReferenceDetail['pull']>, 'stack' | 'mergeBypass'>;

export async function readPullSideReads(query: PullRequestQuery): Promise<PullSideReads> {
  const [stack, mergeBypass] = await Promise.all([
    fetchPullStack(query).catch(() => undefined),
    readMergeBypass(query).catch(() => null),
  ]);
  const reads: PullSideReads = {};
  if (stack !== undefined) reads.stack = stack;
  if (mergeBypass) reads.mergeBypass = mergeBypass;
  return reads;
}
