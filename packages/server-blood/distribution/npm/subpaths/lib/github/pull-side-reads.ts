import { binding } from '../../native.js';
import { fetchPullStack } from './pull-stack.js';
import { readMergeBypass } from './merge-bypass.js';

type Read = typeof import('../../../contracts/lib/github/pull-side-reads.js').readPullSideReads;
const combine = binding<(results: PromiseSettledResult<unknown>[]) => Awaited<ReturnType<Read>>>('github.combineSideReads');
export const readPullSideReads: Read = async query => combine(await Promise.allSettled([fetchPullStack(query), readMergeBypass(query)]));
