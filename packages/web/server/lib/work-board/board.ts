import type { SqliteConnection } from '../message-search/sqlite.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import { shownId, storedId } from '../pools/names.js';
import { boardInput, inputError, LISTS, type Board, type BoardItem } from './contracts.js';
import { runDetails, sessionDetails, taskDetails } from './details.js';
import { applyMark, canJudge, createMarks } from './marks.js';
import { boardText, itemText, listOf, listText } from './render.js';
import { queueSummary } from './queue-summary.js';
import { runItem, type Run } from './run-items.js';
import { sessionItems, type Team } from './session-items.js';
import { squadDetail, squadItem, squadItems, type Squad } from './squad-items.js';
import { activeBatches, showWakes, type Wakes } from './wakes.js';

export interface BoardSources {
  readLastReply?: (sessionId: string, assignmentId: string) => Promise<string | null>;
  readTeam: (owner: string) => Promise<Team>;
  readSquads: (owner: string, id?: string) => { squads: Squad[]; closedTasks: number; followUps: ReadonlySet<string>; unread?: string[] };
  readRuns: (owner: string) => Promise<readonly Run[]>;
}
interface Options extends BoardSources {
  judged?: ((owner: string) => void) | undefined;
  database: () => SqliteConnection;
  createError: (message: string, status: number) => Error;
  now?: () => number;
}
type Input = Pick<ControlInput, 'item' | 'judged'>;

const NO_SQUADS: ReturnType<BoardSources['readSquads']> = { squads: [], closedTasks: 0, followUps: new Set() };
const REFUSED_SHOWN = 5;
const UNSEEN_MS = 5 * 60_000;

const waysToName = (given: string) => [given, given.replace(/^pool_/, 'squad_'), given.replace(/^[0-9a-f]{12}:/, '')];

const find = (items: readonly BoardItem[], given: string) => {
  const names = waysToName(given);
  const exact = items.filter(({ id }) => names.includes(id));
  if (exact.length) return exact;
  const inSquad = items.filter(({ id }) => names.some((name) => id.startsWith(`${name}/`)));
  if (inSquad.length) return inSquad;
  const byKey = items.filter(({ id }) => id.endsWith(`/${given}`));
  return byKey.length === 1 ? byKey : [];
};

export const createWorkBoard = ({ readTeam, readSquads, readRuns, readLastReply, judged: onJudged, database, createError, now = Date.now }: Options) => {
  const marks = createMarks(database);

  const gather = async (owner: string) => {
    const unread: string[] = [];
    const failed = (what: string) => (error: Error) => {
      console.warn(`[work-board] could not read ${what}:`, error.message);
      unread.push(what);
      return null;
    };
    const [team, squads, runs] = await Promise.all([
      readTeam(owner).catch(failed('sessions')),
      Promise.resolve().then(() => readSquads(owner)).catch(failed('squads')),
      readRuns(owner).catch(failed('workflow runs')),
    ]);
    for (const title of squads?.unread ?? []) unread.push(`squad "${title}"`);
    return { team, ...squads ?? NO_SQUADS, runs: runs ?? [], unread };
  };

  const project = (owner: string, { team, squads, closedTasks, followUps, runs, unread }: Awaited<ReturnType<typeof gather>>, units = false): Board => {
    const at = now();
    const judged = marks.read(owner);
    const found = [...squads.flatMap((squad) => units ? [squadItem(squad)] : squadItems(squad, at)), ...(team ? sessionItems(team) : []), ...runs.map(runItem)]
      .map((item): BoardItem => (item.state === 'submitted' && followUps.has(`${item.id}@${item.attempts}`) ? { ...item, state: 'landed', why: 'a follow-up task took it over', cause: undefined } : item));
    const items = found.map((item) => applyMark(item, judged.get(item.id)));
    return {
      at, items, closedTasks, unread, complete: team?.complete ?? true,
      spend: { tokens: team?.totals.tokens ?? null, cost: team?.totals.cost ?? null, missing: team?.totals.missingTokens ?? 0, own: team?.totals.lead.tokens ?? null },
    };
  };

  const judge = (owner: string, { items, unread }: Board, ids: readonly string[]) => {
    const accepted = new Map<string, BoardItem>();
    const refused: string[] = [];
    for (const given of ids) {
      if (given === 'finished' && unread.length) {
        refused.push(`finished, because ${unread.join(' and ')} could not be read and something may still be open. Try again`);
        continue;
      }
      if (given === 'finished') {
        const candidates = listOf(items, given).filter(canJudge);
        const seen = candidates.filter(item => now() - (item.resultAt ?? 0) > UNSEEN_MS);
        if (seen.length < candidates.length && seen.length) refused.push(`${candidates.length - seen.length} finished within the last 5 minutes`);
        for (const item of seen) accepted.set(item.id, item);
        if (!seen.length) refused.push('nothing finished more than 5 minutes ago is left to mark');
        continue;
      }
      const found = find(items, given);
      const open = found.filter(canJudge);
      for (const item of open) accepted.set(item.id, item);
      const [first] = found;
      if (!first) refused.push(`${given} is not on the board`);
      else if (!open.length) {
        const single = first.settledBy ? `${given} is settled with ${first.settledBy}` : `${given} is ${first.state}`;
        refused.push(found.length > 1 ? `${given} has no finished task that only needs a mark` : single);
      }
    }
    if (accepted.size) {
      marks.save(owner, [...accepted.values()], now());
      onJudged?.(owner);
    }
    return [
      ...(accepted.size ? [`Marked as judged: ${accepted.size}.`] : []),
      ...(refused.length ? [`Not marked: ${refused.slice(0, REFUSED_SHOWN).join('; ')}${refused.length > REFUSED_SHOWN ? `; and ${refused.length - REFUSED_SHOWN} more` : ''}.`] : []),
    ];
  };

  const detail = async (owner: string, given: string, wakes?: Wakes) => {
    const sources = await gather(owner);
    const at = now();
    const closed = /^(?:squad|pool)_[^/]+/.exec(given)?.[0];
    if (closed && !sources.squads.some(({ pool }) => pool.poolId === storedId(closed))) {
      sources.squads = [...sources.squads, ...readSquads(owner, storedId(closed)).squads];
    }
    const unit = sources.squads.find(({ pool }) => closed === given && storedId(given) === pool.poolId);
    if (unit) return squadDetail(unit, at);
    const { items } = project(owner, sources);
    if (wakes) showWakes(owner, items, wakes, sources.squads);
    const found = find(items, given);
    const [item] = found;
    if (!item) throw createError(`No item ${given} on your board. An id is squad_…/task-key, ses_… or wf_…; lead.board with no parameters shows them.`, 404);
    if (found.length > 1) throw createError(`${given} is a whole squad. Name one task, such as {item:"${item.id}"}, or read squad.status.`, 400);
    const run = sources.runs.find(({ id }) => id === item.id);
    if (run) return itemText(item, runDetails(run), at);
    for (const { pool } of sources.squads) {
      const task = pool.tasks.find(({ key }) => item.id === `${shownId(pool.poolId)}/${key}`);
      if (task) return itemText(item, taskDetails(pool, task, item), at);
    }
    if (!sources.team) throw createError('Could not read your sessions just now. Try again.', 503);
    const details = sessionDetails(database, owner, sources.team, item);
    if (details.lastReply === null && !item.machine && readLastReply) {
      const member = sources.team.members.find(row => row.sessionId === item.id && !row.machine);
      if (member?.assignmentId) details.lastReply = await readLastReply(item.id, member.assignmentId).catch(() => null);
    }
    return itemText(item, details, at);
  };

  const execute = async (owner: string, input: Input, wakes?: Wakes) => {
    const parsed = boardInput.safeParse({ item: input.item, judged: input.judged });
    if (!parsed.success) throw createError(inputError(parsed.error), 400);
    const { item, judged } = parsed.data;
    const list = LISTS.find((name) => name === item);
    if (item && !list) return { item: await detail(owner, item, wakes) };
    const sources = await gather(owner);
    const board = project(owner, sources, Boolean(wakes) || sources.squads.some(s => s.pool.requests));
    if (wakes) board.squadWakes = showWakes(owner, board.items, wakes, sources.squads);
    if (list) return { board: listText(board, list) };
    const { header, footer } = queueSummary(sources.squads);
    const at = now();
    const late = sources.squads.flatMap(({ pool }) => pool.messages.flatMap(({ at: sent, peer, text }) =>
      peer?.incoming && !peer.seen && !peer.answered && at - sent > 600000 ? [{
        sent, line: `Unanswered between squads: "${peer.title}" asked "${pool.title}" ${Math.floor((at - sent) / 60000)} min ago: ${Array.from(text.replace(/\s+/g, ' ')).slice(0, 80).join('')}`,
      }] : []));
    const end = [...late.sort((a, b) => a.sent - b.sent).slice(0, 3).map(m => m.line), footer].filter(Boolean).join('\n');
    if (!judged) return { board: boardText(board, [], header, end) };
    const notes = judge(owner, board, judged);
    const updated = project(owner, sources, Boolean(wakes) || sources.squads.some(s => s.pool.requests));
    if (wakes) updated.squadWakes = showWakes(owner, updated.items, wakes, sources.squads);
    return { board: boardText(updated, notes, header, end) };
  };

  return {
    execute,
    items: async (owner: string) => project(owner, await gather(owner)),
    units: async (owner: string) => project(owner, await gather(owner), true),
    batches: (owner: string) => activeBatches(readSquads(owner).squads),
  };
};
export type WorkBoard = ReturnType<typeof createWorkBoard>;
