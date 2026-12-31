import { binding } from '../../native.js';
import { evidenceSchema } from '../../lead-evidence.js';
import { describeItem, publicWaitItems } from '../dispatch-results/bound-wait.js';
import { currentWait, firstEstimate } from '../dispatch-results/status-delivery.js';
import type * as API from '../../../contracts/lib/session-lead/team-status.js';
export type * from '../../../contracts/lib/session-lead/team-status.js';

const api = { evidenceSchema, describeItem, publicWaitItems, currentWait, firstEstimate, spaces: /\s+/g };
type Create = typeof API.createTeamStatus;
type Read = ReturnType<Create>;
type Snapshot = Awaited<ReturnType<Read>>;
type Stall = { since: number; at: number; error?: string | undefined; continuation?: string | undefined };
type Current = Omit<Snapshot, 'members'> & { members: (Snapshot['members'][number] & { providerStall?: Stall })[] };
type Reader = (...args: Parameters<Read>) => Promise<Current>;
const create = binding<(options: Parameters<Create>[0], deps: typeof api) => Reader>('lead.teamStatus');
export const createTeamStatus = (options: Parameters<Create>[0]): Reader => create(options, api);
