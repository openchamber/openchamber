import { binding } from '../../native.js';
import { squadItem, type Squad } from '../../board-projection.js';
import { members, resultText } from '../pools/coordinator.js';
import { composeResult, unitStatus } from '../pools/unit-result.js';
import { needs } from '../pools/member-wait.js';
import { shownId } from '../pools/names.js';
import type { Pool } from '../pools/contracts.js';
import type { BoardItem } from './contracts.js';

export { squadItem, type Squad };
export const taskId = (pool: Pool, key: string) => `${shownId(pool.poolId)}/${key}`;
const ports = { needs, members, taskId };
const tasks = binding<(squad: Squad, now: number, sources: typeof ports) => BoardItem[]>('board.tasks');
export const squadItems = (squad: Squad, now: number) => tasks(squad, now, ports);
const detailPorts = { composeResult, unitStatus, shownId, resultText, squadItems };
const detail = binding<(squad: Squad, now: number, sources: typeof detailPorts) => string>('board.squadDetail');
export const squadDetail = (squad: Squad, now: number) => detail(squad, now, detailPorts);
const follow = binding<(pool: Pool, name: typeof shownId) => string[]>('board.followUps');
export const followUpsOf = (pool: Pool) => follow(pool, shownId);
export function rememberFollowUps(read: (id: string) => Pool | null) {
  const cache = new Map<string, { revision: number; ids: string[] }>();
  return ({ poolId, revision }: Pick<Pool, 'poolId' | 'revision'>) => {
    const saved = cache.get(poolId);
    if (saved?.revision === revision) return saved.ids;
    const pool = read(poolId);
    const ids = pool ? followUpsOf(pool) : [];
    cache.set(poolId, { revision, ids });
    return ids;
  };
}
