import { z } from 'zod';
import { storedId } from '../pools/names.js';
import type { Pool } from '../pools/contracts.js';
import type { WorkBoard } from './board.js';
import type { Board, BoardItem } from './contracts.js';
import type { Squad } from './squad-items.js';

export const SECTIONS = ['stuck', 'agents', 'finished'] as const;
type Section = typeof SECTIONS[number];

const SHOWN = { stuck: 6, agents: 12, finished: 10 } satisfies Record<Section, number>;

const rows = z.number().int().min(1).max(5000).optional();
const viewInput = z.object({ sessionId: z.string().min(1), lists: z.object({ stuck: rows, agents: rows, finished: rows }).optional() });

interface Options {
  board: Pick<WorkBoard, 'items'>;
  readSquad: (owner: string, poolId: string) => Squad[];
  readNodes: (owner: string) => ReadonlyMap<string, string>;
  isHeld: (key: string) => boolean;
  createError: (message: string, status: number) => Error;
}

const sectionOf = ({ kind, state, stuck }: BoardItem): Section | null => {
  if (state === 'needs decision') return kind === 'run' ? null : 'stuck';
  if (state === 'stopped' || stuck) return 'stuck';
  if (kind === 'task') return null;
  return state === 'working' || state === 'ready' || state === 'planned' ? 'agents' : 'finished';
};

const splitId = (id: string) => {
  const slash = id.indexOf('/');
  return { poolId: storedId(id.slice(0, slash)), key: id.slice(slash + 1) };
};

const nodeOf = (pool: Pool | undefined, key: string) => {
  const task = pool?.tasks.find((item) => item.key === key);
  return task?.attempt ? task.attempt.placed?.nodeId ?? null : task?.history?.at(-1)?.machineId ?? null;
};

export const createUserBoard = ({ board, readSquad, readNodes, isHeld, createError }: Options) => {
  const view = (owner: string, { items, at }: Board, lists: z.infer<typeof viewInput>['lists']) => {
    const pools = new Map<string, Pool | undefined>();
    let nodes: ReadonlyMap<string, string> | undefined;
    const machineOf = ({ id, kind, machine, sessionId }: BoardItem) => {
      if (!machine || !sessionId) return null;
      if (kind !== 'task') return (nodes ??= readNodes(owner)).get(sessionId) ?? null;
      const { poolId, key } = splitId(id);
      if (!pools.has(poolId)) pools.set(poolId, readSquad(owner, poolId)[0]?.pool);
      return nodeOf(pools.get(poolId), key);
    };
    const asksUser = (item: BoardItem) => {
      const { kind, state, cause, sessionId } = item;
      if (cause?.code === 'asksInSession') return true;
      if (kind !== 'task' || state !== 'working' || !sessionId) return false;
      const nodeId = machineOf(item);
      return isHeld(nodeId ? `${nodeId}:${sessionId}` : sessionId);
    };
    const asks: { sessionId: string; title: string; nodeId: string | null }[] = [];
    const found = { stuck: new Array<BoardItem>(), agents: new Array<BoardItem>(), finished: new Array<BoardItem>() };
    const stuckTasks: Record<string, number> = {};
    for (const item of items) {
      if (asksUser(item)) {
        if (item.sessionId) asks.push({ sessionId: item.sessionId, title: item.title, nodeId: machineOf(item) });
        continue;
      }
      const name = sectionOf(item);
      if (!name) continue;
      found[name].push(item);
      if (item.kind !== 'task') continue;
      const { poolId } = splitId(item.id);
      stuckTasks[poolId] = (stuckTasks[poolId] ?? 0) + 1;
    }
    const newest = (a: BoardItem, b: BoardItem) => (b.since ?? 0) - (a.since ?? 0);
    found.stuck.sort(newest);
    found.agents.sort((a, b) => Number(b.state === 'working') - Number(a.state === 'working') || newest(a, b));
    found.finished.sort(newest);
    const section = (name: Section) => {
      const listed = found[name];
      const most = lists?.[name] ?? SHOWN[name];
      return {
        total: listed.length,
        more: listed.length > most,
        items: listed.slice(0, most).map((item) => {
          const { id, kind, title, state, since, cause, sessionId } = item;
          return { id, kind, title, state, since, cause: cause ?? null, sessionId, nodeId: machineOf(item), task: kind === 'task' ? splitId(id) : null };
        }),
      };
    };
    return { at, asks, stuckTasks, sections: { stuck: section('stuck'), agents: section('agents'), finished: section('finished') } };
  };

  return async (owner: string, given: Parameters<typeof viewInput.safeParse>[0]) => {
    const parsed = viewInput.safeParse(given);
    if (!parsed.success) throw createError('lists says how many rows each section shows', 400);
    const read = await board.items(owner);
    const { complete, unread, spend } = read;
    return { sessionId: owner, complete, unread, spend, asking: read.items.filter(({ kind, state }) => kind === 'run' && state === 'needs decision').length, ...view(owner, read, parsed.data.lists) };
  };
};
export type UserBoard = ReturnType<typeof createUserBoard>;
