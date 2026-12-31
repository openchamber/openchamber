import { isDeepStrictEqual } from 'node:util';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/pools/workers.js';
import type { Item, Pool, Profile } from './contracts.js';

const resume = binding<(item: Item, profile: Profile, pool: Pool, equal: typeof isDeepStrictEqual) =>
  ReturnType<typeof API.resumeWorker>>('pools.resume');
export const resumeWorker: typeof API.resumeWorker = (pool, item, profile) => resume(item, profile, pool, isDeepStrictEqual);
export const workerFor: typeof API.workerFor = binding<typeof API.workerFor>('pools.worker');
export const closeAttempt: typeof API.closeAttempt = binding<typeof API.closeAttempt>('pools.close');
export const delta: typeof API.delta = binding<typeof API.delta>('pools.delta');
