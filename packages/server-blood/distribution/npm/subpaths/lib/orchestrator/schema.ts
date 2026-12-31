import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/orchestrator/schema.js';

const sql = binding<() => typeof API>('orchestrator.schema')();
export const directionSchema: typeof API.directionSchema = sql.directionSchema;
export const schema: typeof API.schema = sql.schema;
