import { binding } from '../../native.js';
import type { Pool, Item, Report, Usage } from './contracts.js';
import { closeAttempt } from './workers.js';

export const stopSquad = binding<(pool: Pool) => void>('squadPool.stopSquad');
export const resumeStopped = binding<(pool: Pool) => void>('squadPool.resumeStopped');
const park = binding<(close: typeof closeAttempt, pool: Pool, item: Item, report?: Report, failure?: string,
  usage?: Usage | null, idleId?: string, context?: string) => boolean>('squadPool.parkCoordinator');
export const parkCoordinator = (pool: Pool, item: Item, report?: Report, failure?: string, usage?: Usage | null, idleId?: string, context?: string) =>
  park(closeAttempt, pool, item, report, failure, usage, idleId, context);
