import { binding } from './native.js';
import { members } from './lib/pools/coordinator.js';
import { composeResult, unitStatus } from './lib/pools/unit-result.js';
import { shownId } from './lib/pools/names.js';
import type { Pool, Item } from './lib/pools/contracts.js';
import type { poolStatus } from './lib/pools/status.js';
import { runItem, type Run } from './lib/work-board/run-items.js';
import { sessionItems, type Team } from './lib/work-board/session-items.js';
import { applyMark, createMarks } from './lib/work-board/marks.js';
import type { Board, BoardItem } from './lib/work-board/contracts.js';

export interface Squad {
  pool: Pool;
  status: ReturnType<typeof poolStatus>;
}
export interface BoardSources {
  readLastReply?: (sessionId: string, assignmentId: string) => Promise<string | null>;
  readTeam(owner: string): Promise<Team>;
  readSquads(owner: string, id?: string): {
    squads: Squad[]; closedTasks: number; followUps: ReadonlySet<string>; unread?: string[];
  };
  readRuns(owner: string): Promise<readonly Run[]>;
}
const unit = binding<(pool: Pool, status: Squad['status'], ports: typeof unitPorts) => BoardItem>('board.unit');
const unitPorts = {
  members, composeResult, unitStatus, shownId,
  newest: (a: Item, b: Item) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0),
};
export const squadItem = ({ pool, status }: Squad) => unit(pool, status, unitPorts);

async function gather(owner: string, { readTeam, readSquads, readRuns }: BoardSources) {
  const missing: string[] = [];
  function failure(source: string) {
    return (error: Error) => {
      console.warn(`[work-board] could not read ${source}:`, error.message);
      missing.push(source);
      return null;
    };
  }
  const [team, groups, runs] = await Promise.all([
    readTeam(owner).catch(failure('sessions')),
    Promise.resolve().then(() => readSquads(owner)).catch(failure('squads')),
    readRuns(owner).catch(failure('workflow runs')),
  ]);
  return {
    team, runs: runs ?? [], squads: groups?.squads ?? [], closedTasks: groups?.closedTasks ?? 0,
    followUps: groups?.followUps ?? new Set<string>(), unread: [...missing, ...groups?.unread?.map(name => `squad "${name}"`) ?? []],
  };
}
export type Snapshot = Awaited<ReturnType<typeof gather>>;
type Tasks = (squad: Squad, at: number) => BoardItem[];
const project = binding<(data: Snapshot, at: number, marks: Map<string, number>, ports: {
  applyMark: typeof applyMark; sessionItems: typeof sessionItems; runItem: typeof runItem;
  squadItem: typeof squadItem; tasks: Tasks | undefined;
}) => Board>('board.project');
export function projection(sources: BoardSources, database: Parameters<typeof createMarks>[0], now: () => number) {
  const marks = createMarks(database);
  const read = (owner: string) => gather(owner, sources);
  const view = (owner: string, data: Snapshot, tasks?: Tasks) =>
    project(data, now(), marks.read(owner), { applyMark, sessionItems, runItem, squadItem, tasks });
  return { read, view, marks, units: async (owner: string) => view(owner, await read(owner)) };
}
