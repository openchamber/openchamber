import { binding } from '../../native.js';
import { readLead } from '../session-lead/metadata.js';
import { sessionParentId } from '../session-lineage.js';
import type * as API from '../../../contracts/lib/openchamber-control/listed-session.js';
export type * from '../../../contracts/lib/openchamber-control/listed-session.js';

type Args = Parameters<typeof API.listedSession>;
const project = binding<(record: Args[0], lead: boolean, parent: string | null, work: Args[1]) => API.ListedSession>('control.listed');
export const isLead: typeof API.isLead = record => readLead(record.metadata, sessionParentId(record)) !== null;
export const listedSession: typeof API.listedSession = (record, work) => project(record, isLead(record), sessionParentId(record), work);
export const isListedAsChild: typeof API.isListedAsChild = record => sessionParentId(record) !== null;
