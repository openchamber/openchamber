import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/session-lead/projection-history.js';

export const intervalIndex = binding<typeof API.intervalIndex>('lead.intervalIndex');
export const directionDependencies = binding<typeof API.directionDependencies>('lead.directionDependencies');
