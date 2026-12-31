import { binding } from './native.js';
import type * as API from '../contracts/lib/pools/queue.js';

export const taskTotals: typeof API.taskTotals = binding<typeof API.taskTotals>('pools.totals');
export const projection: typeof API.projection = binding<typeof API.projection>('pools.projection');
