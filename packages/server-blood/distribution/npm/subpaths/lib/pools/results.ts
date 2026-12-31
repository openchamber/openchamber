import { z } from 'zod';
import { binding } from '../../native.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { shownId } from './names.js';
import type * as API from '../../../contracts/lib/pools/results.js';
import type { Pool, Item } from './contracts.js';

export const resultInput: typeof API.resultInput = z.strictObject({
  all: z.literal(true).optional(),
  key: z.string().min(1).max(96).optional(), attempt: z.number().int().positive().optional(),
  after: z.number().int().nonnegative().optional(), limit: z.number().int().min(1).max(200).optional(),
}).refine(value => !value.attempt || (value.key && value.after === undefined && value.limit === undefined),
  'Use attempt with a task key and no pagination');
type Lookup = (...args: [...Parameters<typeof API.taskResults>, typeof OpenChamberControlError]) => ReturnType<typeof API.taskResults>;
const lookup = binding<Lookup>('pools.results');
const completion = binding<(pool: Pool, name: string) => string>('pools.completion');
const inputs = binding<(pool: Pool, item: Item, query: undefined, error: typeof OpenChamberControlError) => string>('pools.inputs');
export const taskInputs: typeof API.taskInputs = (pool, item) => inputs(pool, item, undefined, OpenChamberControlError);
export const resultLabel: typeof API.resultLabel = binding<typeof API.resultLabel>('pools.resultLabel');
export const completionNote: typeof API.completionNote = pool => completion(pool, shownId(pool.poolId));
export const taskResults: typeof API.taskResults = (pool, statuses, query) => lookup(pool, statuses, query, OpenChamberControlError);
