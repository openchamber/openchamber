import type { Pool } from '../pools/contracts.js';
import type { poolStatus } from '../pools/status.js';
import { type BoardItem } from './contracts.js';
export interface Squad {
    pool: Pool;
    status: ReturnType<typeof poolStatus>;
}
export declare const rememberFollowUps: (read: (poolId: string) => Pool | null) => ({ poolId, revision }: Pick<Pool, 'poolId' | 'revision'>) => string[];
export declare const taskId: (pool: Pool, key: string) => string;
export declare const squadItems: ({ pool, status }: Squad, now: number) => BoardItem[];
export declare const followUpsOf: (pool: Pool) => string[];
export declare const squadItem: (squad: Squad) => import('./wakes.js').Unit;
export declare const squadDetail: (squad: Squad, now: number) => string;
