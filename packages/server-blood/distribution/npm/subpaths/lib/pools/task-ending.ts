import { binding } from '../../native.js';
import type { Pool, Item } from './contracts.js';
import { shownId } from './names.js';

export const batchId = (poolId: string, batch: number) => `${shownId(poolId)}#${batch}`;
export const taskEnding = binding<(task: Item, pool?: Pool) => string | undefined>('squadPool.taskEnding');
export const rememberEnding = binding<(task: Item) => void>('squadPool.rememberEnding');
export const rememberEndings = binding<(pool: Pool) => void>('squadPool.rememberEndings');
const result = binding<(pool: Pool, id: string, shown: string) => string | undefined>('squadPool.batchResult');
export const batchResult = (pool: Pool, id: string) => result(pool, id, shownId(pool.poolId));
