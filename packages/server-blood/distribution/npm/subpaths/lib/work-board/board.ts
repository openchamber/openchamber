import { binding } from '../../native.js';
import { projection, type BoardSources, type Snapshot } from '../../board-projection.js';
import type { SqliteConnection } from '../message-search/sqlite.js';
import { storedId } from '../pools/names.js';
import { boardInput, inputError, LISTS, type BoardItem, type Board } from './contracts.js';
import { taskDetails, sessionDetails, runDetails } from './details.js';
import { canJudge } from './marks.js';
import { queueSummary } from './queue-summary.js';
import { boardText, itemText, listText, listOf } from './render.js';
import { squadDetail, squadItems, taskId } from './squad-items.js';
import { activeBatches, showWakes, type Wakes, type WorkBoard } from './wakes.js';
export type { BoardSources, WorkBoard };

interface Options extends BoardSources {
  judged?: ((owner: string) => void) | undefined;
  database: () => SqliteConnection;
  createError: (message: string, status: number) => Error;
  now?: () => number;
}
const choose = binding<(items: BoardItem[], id: string) => BoardItem[]>('board.choose');
const judge = binding<(board: Board, ids: readonly string[], ports: { canJudge: typeof canJudge; now: () => number; listOf: typeof listOf }) =>
  { accepted: BoardItem[]; notes: string[] }>('board.judge');
const footer = binding<(squads: Snapshot['squads'], at: number, tail: string, order: (a: { age: number }, b: { age: number }) => number) => string>('board.footer');

export function createWorkBoard(options: Options): WorkBoard {
  const { database, now = Date.now, readLastReply, readSquads, createError, judged } = options;
  const { view, read, units, marks } = projection(options, database, now);
  async function detail(owner: string, id: string, wakes?: Wakes) {
    const data = await read(owner);
    const at = now();
    const closed = /^(?:squad|pool)_[^/]+/.exec(id)?.[0];
    if (closed) {
      const key = storedId(closed);
      if (!data.squads.some(({ pool }) => pool.poolId === key)) {
        data.squads = data.squads.concat(readSquads(owner, key).squads);
      }
      const squad = data.squads.find(({ pool }) => closed === id && pool.poolId === key);
      if (squad) return squadDetail(squad, at);
    }
    const { items } = view(owner, data, squadItems);
    if (wakes) showWakes(owner, items, wakes, data.squads);
    const matches = choose(items, id);
    const item = matches[0];
    if (!item) throw createError(`No item ${id} on your board. An id is squad_…/task-key, ses_… or wf_…; lead.board with no parameters shows them.`, 404);
    if (matches.length > 1) throw createError(`${id} is a whole squad. Name one task, such as {item:"${item.id}"}, or read squad.status.`, 400);
    const run = data.runs.find(row => row.id === item.id);
    if (run) return itemText(item, runDetails(run), at);
    for (const { pool } of data.squads) {
      const task = pool.tasks.find(row => taskId(pool, row.key) === item.id);
      if (task) return itemText(item, taskDetails(pool, task, item), at);
    }
    if (!data.team) throw createError('Could not read your sessions just now. Try again.', 503);
    const details = sessionDetails(database, owner, data.team, item);
    if (details.lastReply === null && !item.machine && readLastReply) {
      const member = data.team.members.find(row => row.sessionId === item.id && !row.machine);
      if (member?.assignmentId) details.lastReply = await readLastReply(item.id, member.assignmentId).catch(() => null);
    }
    return itemText(item, details, at);
  }
  return {
    units,
    items: async owner => view(owner, await read(owner), squadItems),
    batches: owner => activeBatches(readSquads(owner).squads),
    async execute(owner, input, wakes) {
      const parsed = boardInput.safeParse({ item: input.item, judged: input.judged });
      if (!parsed.success) throw createError(inputError(parsed.error), 400);
      const { item, judged: ids } = parsed.data;
      const list = LISTS.find(name => name === item);
      if (item && !list) return { item: await detail(owner, item, wakes) };
      const data = await read(owner);
      const tasks = wakes || data.squads.some(({ pool }) => pool.requests) ? undefined : squadItems;
      function current() {
        const board = view(owner, data, tasks);
        if (wakes) board.squadWakes = showWakes(owner, board.items, wakes, data.squads);
        return board;
      }
      const board = current();
      if (list) return { board: listText(board, list) };
      const summary = queueSummary(data.squads);
      const end = footer(data.squads, now(), summary.footer, (a, b) => b.age - a.age);
      if (!ids) return { board: boardText(board, [], summary.header, end) };
      const { accepted, notes } = judge(board, ids, { canJudge, now, listOf });
      if (accepted.length) {
        marks.save(owner, accepted, now());
        judged?.(owner);
      }
      return { board: boardText(current(), notes, summary.header, end) };
    },
  };
}
