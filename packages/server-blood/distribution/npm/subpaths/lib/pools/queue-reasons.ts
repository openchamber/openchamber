import { z } from 'zod';
import { binding } from '../../native.js';
import type { Pool } from './contracts.js';
import type { Blocker } from '../../../contracts/lib/pools/queue.js';
import type { PoolPlan } from './store.js';

export const reasonSchema = z.object({
  code: z.enum(['squadPaused', 'agentLimit', 'workerBusy', 'dependsOn', 'lockHeld', 'waits']),
  name: z.string().optional(), count: z.number().optional(), of: z.number().optional(), text: z.string(),
});
type Reason = z.infer<typeof reasonSchema>;
export const queueReason = binding<(pool: Pool, blocker: Blocker) => Reason>('squadPool.queueReason');
export const occupiedNames = binding<(owner: string, plans: PoolPlan[]) => Map<string, Reason>>('squadPool.occupiedNames');
export const queueText = binding<(reasons: Reason[]) => string>('squadPool.queueText');
