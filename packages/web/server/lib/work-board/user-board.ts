import { z } from 'zod';
import { storedId } from '../pools/names.js';
import type { Pool } from '../pools/contracts.js';
import type { WorkBoard } from './board.js';
import type { Board, BoardItem, ClosedSquad } from './contracts.js';
import { squadItems, type Squad } from './squad-items.js';

export const SECTIONS = ['stuck', 'working', 'landing', 'planned', 'done', 'dropped'] as const;
type Section = typeof SECTIONS[number];

const SHOWN = { stuck: 12, working: 12, landing: 6, planned: 5, done: 5, dropped: 5 } satisfies Record<Section, number>;
const CLOSED_KEPT = 20;

const rows = z.number().int().min(1).max(5000).optional();
const viewInput = z.object({ sessionId: z.string().min(1), lists: z.object({ stuck: rows, working: rows, landing: rows, planned: rows, done: rows, dropped: rows }).optional() });

interface Options {
  board: Pick<WorkBoard, 'items'>;
  readSquad: (owner: string, poolId: string) => Squad[];
  readNodes: (owner: string) => ReadonlyMap<string, string>;
  isHeld: (key: string) => boolean;
  createError: (message: string, status: number) => Error;
}

export const sectionOf = ({ kind, state, stuck, cause }: BoardItem): Section | null => {
  if (cause?.code === 'asksInSession') return null;
  switch (state) {
    case 'needs decision': return kind === 'run' ? null : 'stuck';
    case 'stopped': case 'unsubmitted': return 'stuck';
    case 'working': case 'returned': return stuck ? 'stuck' : 'working';
    case 'submitted': case 'proving': case 'landing': return 'landing';
    case 'ready': case 'planned': return 'planned';
    case 'landed': return 'done';
    case 'dropped': return 'dropped';
  }
};

const nodeOf = (pool: Pool, key: string) => {
  const task = pool.tasks.find((item) => item.key === key);
  return task?.attempt ? task.attempt.placed?.nodeId ?? null : task?.history?.at(-1)?.machineId ?? null;
};

export const createUserBoard = ({ board, readSquad, readNodes, isHeld, createError }: Options) => {
  const closedRows = new Map<string, { revision: number; items: BoardItem[] }>();

  const closedItems = (owner: string, { poolId, revision }: ClosedSquad, at: number) => {
    const known = closedRows.get(poolId);
    if (known?.revision === revision) return known.items;
    const items = readSquad(owner, poolId).flatMap((squad) => squadItems(squad, at).filter(({ state }) => state === 'landed'));
    closedRows.delete(poolId);
    closedRows.set(poolId, { revision, items });
    for (const oldest of closedRows.keys()) {
      if (closedRows.size <= CLOSED_KEPT) break;
      closedRows.delete(oldest);
    }
    return items;
  };

  const workerAsks = (owner: string, { id, machine, sessionId }: BoardItem) => {
    if (!sessionId) return false;
    if (!machine) return isHeld(sessionId);
    const slash = id.indexOf('/');
    const pool = readSquad(owner, storedId(id.slice(0, slash)))[0]?.pool;
    const nodeId = pool ? nodeOf(pool, id.slice(slash + 1)) : null;
    return isHeld(nodeId ? `${nodeId}:${sessionId}` : sessionId);
  };

  const place = (owner: string, items: readonly BoardItem[]) => {
    const squads = new Map<string, Pool | undefined>();
    let nodes: ReadonlyMap<string, string> | undefined;
    return items.map(({ id, kind, title, state, stuck, since, cause, said, model, machine, sessionId, tokens, cost, limit, attempts }) => {
      const [squad = '', key = ''] = kind === 'task' ? [id.slice(0, id.indexOf('/')), id.slice(id.indexOf('/') + 1)] : [];
      const poolId = storedId(squad);
      let nodeId: string | null = null;
      if (machine && kind === 'task') {
        if (!squads.has(poolId)) squads.set(poolId, readSquad(owner, poolId)[0]?.pool);
        const pool = squads.get(poolId);
        nodeId = pool ? nodeOf(pool, key) : null;
      } else if (machine && sessionId) nodeId = (nodes ??= readNodes(owner)).get(sessionId) ?? null;
      return {
        id, kind, title, state, stuck, since, cause: cause ?? null, said: said ?? null, model: model ?? null, machine, nodeId, sessionId,
        task: kind === 'task' ? { poolId, key } : null, tokens, cost, limit: limit ?? null, attempts,
      };
    });
  };

  const sections = (owner: string, { items, closed, closedTasks, at }: Board, lists: z.infer<typeof viewInput>['lists']) => {
    const found = new Map(SECTIONS.map((name) => [name, new Array<BoardItem>()]));
    const waiting = new Array<BoardItem>();
    for (const item of items) {
      const { kind, state, cause } = item;
      const asking = cause?.code === 'asksInSession' || (kind === 'task' && (state === 'working' || state === 'returned') && workerAsks(owner, item));
      if (asking) waiting.push(item);
      const name = asking ? null : sectionOf(item);
      if (name) found.get(name)?.push(item);
    }
    const section = (name: Section) => {
      const listed = [...found.get(name) ?? [], ...(name === 'done' ? closed.flatMap((squad) => closedItems(owner, squad, at)) : [])];
      const newest = name === 'done' || name === 'dropped';
      listed.sort((a, b) => (newest ? (b.since ?? 0) - (a.since ?? 0) : (a.since ?? at) - (b.since ?? at)));
      const most = lists?.[name] ?? SHOWN[name];
      return {
        total: name === 'done' ? (found.get(name)?.length ?? 0) + closedTasks : listed.length,
        more: listed.length > most, items: place(owner, listed.slice(0, most)),
      };
    };
    return {
      asks: place(owner, waiting).flatMap(({ sessionId, title, nodeId }) => (sessionId ? [{ sessionId, title, nodeId }] : [])),
      sections: { stuck: section('stuck'), working: section('working'), landing: section('landing'), planned: section('planned'), done: section('done'), dropped: section('dropped') },
    };
  };

  return async (owner: string, given: Parameters<typeof viewInput.safeParse>[0]) => {
    const parsed = viewInput.safeParse(given);
    if (!parsed.success) throw createError('lists says how many rows each section shows', 400);
    const read = await board.items(owner);
    const { at, complete, unread, spend, figures } = read;
    return { sessionId: owner, at, complete, unread, spend, budget: figures, asking: read.items.filter(({ kind, state }) => kind === 'run' && state === 'needs decision').length, ...sections(owner, read, parsed.data.lists) };
  };
};
export type UserBoard = ReturnType<typeof createUserBoard>;
