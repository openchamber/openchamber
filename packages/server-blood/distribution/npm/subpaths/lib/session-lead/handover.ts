import { z } from 'zod';
import { binding } from '../../native.js';
import { admitOperatorChildNote, OPERATOR_CHILD_RULES, operatorChildMetadata, withoutOperatorChildRules } from '../openchamber-sessions/create-session.js';
import { childOwnerOf } from '../session-lineage.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import { readLead } from './metadata.js';
import type * as API from '../../../contracts/lib/session-lead/handover.js';

export const HANDOVER_NOTE_SOURCE = 'openchamber-lead-handover';
export const handoverText = binding<typeof API.handoverText>('lead.handoverText');
const boundary = {
  readLead, childOwnerOf, admitOperatorChildNote, OPERATOR_CHILD_RULES, operatorChildMetadata,
  withoutOperatorChildRules, HANDOVER_NOTE_SOURCE,
  link: z.object({ openchamber: z.object({ kind: z.string(), parentID: z.string() }) }),
  records: z.object({ data: z.array(z.object({ id: z.string(), type: z.string() }).passthrough()).catch([]) }),
};
type Create = typeof API.createLeadHandover;
const create = binding<(api: typeof boundary, options: Parameters<Create>[0], queue: ReturnType<typeof createKeyedSerializer<string>>) => ReturnType<Create>>('lead.handover');
export const createLeadHandover: Create = options => create(boundary, options, createKeyedSerializer());
