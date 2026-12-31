import { occupiedNames } from './queue-reasons.js';
import { binding } from '../../native.js';
import { heldResources } from '../../pool-demand.js';
import { shown } from './names.js';
import type { Pool } from './contracts.js';
import type { Held } from '../../../contracts/lib/pools/queue.js';
import type { poolStatus as Status, UsageOf } from '../../../contracts/lib/pools/status.js';
export type { LiveUsage, UsageOf } from '../../../contracts/lib/pools/status.js';

const status = binding<(pool: Pool, held: Held, usage: UsageOf, now: number, publicName: typeof shown, names: ReturnType<typeof occupiedNames>) =>
  ReturnType<typeof Status>>('pools.status');
export const poolStatus: typeof Status = (pool, plans, usage, now) => status(pool, heldResources(plans), usage, now, shown, occupiedNames(pool.owner, plans));
