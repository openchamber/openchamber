import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/session-lead/roster.js';

export const createRoster = binding<typeof API.createRoster>('lead.roster');
