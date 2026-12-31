import { binding } from '../../native.js';
import { evidenceSchema } from '../../lead-evidence.js';
import type * as API from '../../../contracts/lib/session-lead/direction-evidence.js';

type Read = typeof API.directionEvidence;
const read = binding<(schema: typeof evidenceSchema, ...args: Parameters<Read>) => ReturnType<Read>>('lead.directionEvidence');
export const directionEvidence: Read = read.bind(null, evidenceSchema);
