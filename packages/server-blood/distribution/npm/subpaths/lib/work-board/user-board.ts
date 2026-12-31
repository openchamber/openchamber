import { z } from 'zod';
import { binding } from '../../native.js';
import { storedId } from '../pools/names.js';
import type * as API from '../../../contracts/lib/work-board/user-board.js';
import type { Board, BoardItem } from '../../../contracts/lib/work-board/contracts.js';
import type { Pool } from '../../../contracts/lib/pools/contracts.js';
export type { UserBoard } from '../../../contracts/lib/work-board/user-board.js';

export const SECTIONS: typeof API.SECTIONS = ['stuck', 'agents', 'finished'];
const count = z.number().int().min(1).max(5000).optional();
const input = z.object({
  sessionId: z.string().min(1),
  lists: z.object({ stuck: count, agents: count, finished: count, runs: count, waiting: z.array(z.string()).optional() }).optional(),
});
type Options = Parameters<typeof API.createUserBoard>[0];
function sources(owner: string, { readSquad, readNodes, isHeld }: Options) {
  const cached = new Map<string, Pool | undefined>();
  let nodes: ReturnType<Options['readNodes']> | undefined;
  return {
    storedId, isHeld,
    newest: (a: BoardItem, b: BoardItem) => (b.since ?? 0) - (a.since ?? 0),
    node: (sessionId: string) => (nodes ??= readNodes(owner)).get(sessionId),
    tasks(poolId: string) {
      if (!cached.has(poolId)) cached.set(poolId, readSquad(owner, poolId)[0]?.pool);
      return cached.get(poolId)?.tasks;
    },
  };
}
const project = binding<(owner: string, board: Board, lists: z.output<typeof input>['lists'], ports: ReturnType<typeof sources>) =>
  Awaited<ReturnType<API.UserBoard>>>('board.user');
export const createUserBoard: typeof API.createUserBoard = ({ board, readSquad, readNodes, isHeld, createError }) =>
  async (owner, given) => {
    const parsed = input.safeParse(given);
    if (!parsed.success) throw createError('lists says how many rows each section shows', 400);
    return project(owner, await board.items(owner), parsed.data.lists, sources(owner, { board, readSquad, readNodes, isHeld, createError }));
  };
