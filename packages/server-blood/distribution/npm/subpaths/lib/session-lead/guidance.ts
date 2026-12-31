import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/session-lead/guidance.js';

export const leadGuidance = binding<typeof API.leadGuidance>('lead.guidance');
