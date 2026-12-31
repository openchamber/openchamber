import { z } from 'zod';
import { binding } from '../../native.js';
import { evidenceSchema } from '../../lead-evidence.js';
import { OPERATOR_CHILD_KIND } from '../session-lineage.js';
import { assignmentHistory } from './assignments.js';
import { directionEvidence } from './direction-evidence.js';
import { directionDependencies, intervalIndex } from './projection-history.js';
import { trackSchema } from './metadata.js';
import type * as API from '../../../contracts/lib/session-lead/directions.js';

const text = z.string();
const ids = z.array(text);
const amount = z.number().nullable().transform(value => value ?? undefined);
const api = {
  evidenceSchema, OPERATOR_CHILD_KIND, assignmentHistory, directionEvidence, directionDependencies, intervalIndex,
  direction: trackSchema.extend({ closedAt: z.number().nullable(), updatedAt: z.number(), results: ids, sessionIds: ids, poolIds: ids }),
  worker: z.object({ born: z.number().nullable(), member: text, sessionId: text, title: text.nullable(), machine: text.nullable(),
    parent: text, pool: text.nullable(), settled: z.number().transform(Boolean), tokens: amount, cost: amount }),
};
type Create = typeof API.createDirections;
type Inventory = ReturnType<Create>['inventory'];
type Current = Omit<ReturnType<Create>, 'inventory'> & {
  inventory(owner: string): ReturnType<Inventory> & { deliveryProblems: Map<string, number> };
};
const create = binding<(options: Parameters<Create>[0], deps: typeof api) => Current>('lead.directions');
export const createDirections = (options: Parameters<Create>[0]): Current => create(options, api);
