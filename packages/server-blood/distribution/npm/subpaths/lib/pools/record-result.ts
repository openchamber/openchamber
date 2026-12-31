import { binding } from '../../native.js';
import type { Pool } from './contracts.js';

export const composeRecords = binding<(tasks: Pool['tasks']) => NonNullable<Pool['result']> & { source: 'records' }>('squadPool.composeRecords');
