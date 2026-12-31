import { binding } from '../../native.js';
import { shownId } from './names.js';
import type { Pool, Attempt } from './contracts.js';
import type { poolStatus } from './status.js';
import type { composeRecords } from './record-result.js';

type Status = ReturnType<typeof poolStatus>;
type Summary = Pick<Pool, 'title' | 'goal' | 'state' | 'revision' | 'limit'> &
  Pick<Status, 'running' | 'queued' | 'blocked' | 'tokens' | 'cost' | 'spendMissing'> & {
    squadId: string;
    queue: { key: string; title: string | undefined; why: string | undefined }[];
    stalled: ({ key: string; state: string } & NonNullable<Attempt['providerStall']>)[];
    pace: { planned: number; ended: number; working: number; waiting: number };
    needsLead: boolean;
    why: string | undefined;
  };
export const composeResult = binding<(pool: Pool) => Pool['result']>('squadPool.composeResult');
export const manualBatches = binding<(pool: Pool) => {
  batch: number; outcome: string; authority: string | undefined; result: ReturnType<typeof composeRecords> | undefined;
}[]>('squadPool.manualBatches');
const statusOf = binding<(pool: Pool, status: Status, name: string) => Summary>('squadPool.unitStatus');
export const unitStatus = (pool: Pool, status: Status) => statusOf(pool, status, shownId(pool.poolId));
