import type { SqliteConnection } from '../message-search/sqlite.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import type { LandingView } from '../landing/runtime.js';
import { APPROVAL_RUN } from '../landing/settings.js';
import { shownId, storedId } from '../pools/names.js';
import { boardInput, inputError, LISTS, type Board, type BoardItem, type ClosedSquad } from './contracts.js';
import { CAP_CARD } from '../budgets/contracts.js';
import type { BudgetView } from '../budgets/runtime.js';
import { budgetItems } from './budget-items.js';
import { copiesLines, landingDetails, landingItems } from './landing-items.js';
import { runDetails, sessionDetails, taskDetails } from './details.js';
import { applyMark, canJudge, createMarks } from './marks.js';
import { boardText, itemText, listOf, listText, summaryText, type ItemDetails } from './render.js';
import { runItem, type Run } from './run-items.js';
import { sessionItems, type Team } from './session-items.js';
import { squadItems, type Squad } from './squad-items.js';

export interface BoardSources {
  readTeam: (owner: string) => Promise<Team>;
  readSquads: (owner: string, id?: string) => { squads: Squad[]; closedTasks: number; closed: readonly ClosedSquad[]; followUps: ReadonlySet<string> };
  readRuns: (owner: string) => Promise<readonly Run[]>;
  readLandings?: ((owner: string) => Promise<LandingView>) | undefined;
  readBudgets?: ((owner: string) => Promise<BudgetView>) | undefined;
}
interface Options extends BoardSources {
  judged?: ((owner: string, items: readonly string[]) => void) | undefined;
  database: () => SqliteConnection;
  createError: (message: string, status: number) => Error;
  now?: () => number;
}
type Input = Pick<ControlInput, 'item' | 'judged'>;

const NO_SQUADS: ReturnType<BoardSources['readSquads']> = { squads: [], closedTasks: 0, closed: [], followUps: new Set() };
const NO_LANDINGS: LandingView = { records: [], copies: [], branches: new Map() };
const NO_BUDGETS: BudgetView = { sessions: new Map(), limits: new Map(), cap: [], costs: [], held: false, figures: null };
const REFUSED_SHOWN = 5;
const SETTINGS_CARDS = [APPROVAL_RUN, CAP_CARD];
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

export const createWorkBoard = ({ readTeam, readSquads, readRuns, readLandings, readBudgets, judged: onJudged, database, createError, now = Date.now }: Options) => {
  const marks = createMarks(database);

  const gather = async (owner: string) => {
    const unread: string[] = [];
    const failed = (what: string) => (error: Error) => {
      console.warn(`[work-board] could not read ${what}:`, error.message);
      unread.push(what);
      return null;
    };
    const [team, squads, runs, landings, budgets] = await Promise.all([
      readTeam(owner).catch(failed('sessions')),
      Promise.resolve().then(() => readSquads(owner)).catch(failed('squads')),
      readRuns(owner).catch(failed('workflow runs')),
      readLandings?.(owner).catch(failed('landings')),
      readBudgets?.(owner).catch(failed('budgets')),
    ]);
    return { team, ...squads ?? NO_SQUADS, runs: runs ?? [], landings: landings ?? NO_LANDINGS, budgets: budgets ?? NO_BUDGETS, unread };
  };

  const project = (owner: string, { team, squads, closedTasks, closed, followUps, runs, landings, budgets, unread }: Awaited<ReturnType<typeof gather>>): Board => {
    const at = now();
    const judged = marks.read(owner);
    const found = [...squads.flatMap((squad) => squadItems(squad, at)), ...(team ? sessionItems(team) : []), ...runs.filter(({ name, state }) => !SETTINGS_CARDS.includes(name) || state === 'awaiting-approval').map(runItem)]
      .map((item): BoardItem => (item.state === 'submitted' && followUps.has(`${item.id}@${item.attempts}`) ? { ...item, state: 'landed', why: 'a follow-up task took it over', cause: undefined } : item));
    const items = landingItems(budgetItems(found, budgets), landings).map((item) => applyMark(item, judged.get(item.id)));
    return {
      at, items, closedTasks, closed, figures: budgets.figures, unread, copies: copiesLines(landings, at), cap: budgets.cap, costs: budgets.costs, complete: team?.complete ?? true,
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
        const seen = listOf(items, given).filter((item) => canJudge(item) && now() - (item.resultAt ?? 0) > UNSEEN_MS);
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
      onJudged?.(owner, [...accepted.keys()]);
    }
    return [
      ...(accepted.size ? [`Marked as judged: ${accepted.size}.`] : []),
      ...(refused.length ? [`Not marked: ${refused.slice(0, REFUSED_SHOWN).join('; ')}${refused.length > REFUSED_SHOWN ? `; and ${refused.length - REFUSED_SHOWN} more` : ''}.`] : []),
    ];
  };

  const detail = async (owner: string, given: string) => {
    const sources = await gather(owner);
    const at = now();
    const closed = /^(?:squad|pool)_[^/]+/.exec(given)?.[0];
    if (closed && !sources.squads.some(({ pool }) => pool.poolId === storedId(closed))) {
      sources.squads = [...sources.squads, ...readSquads(owner, storedId(closed)).squads];
    }
    const { items } = project(owner, sources);
    const found = find(items, given);
    const [item] = found;
    if (!item) throw createError(`No item ${given} on your board. An id is squad_…/task-key, ses_… or wf_…; lead.board with no parameters shows them.`, 404);
    if (found.length > 1) throw createError(`${given} is a whole squad. Name one task, such as {item:"${item.id}"}, or read squad.status.`, 400);
    const text = (details: ItemDetails) => itemText(item, landingDetails(details, item, sources.landings, at), at);
    const run = sources.runs.find(({ id }) => id === item.id);
    if (run) return text(runDetails(run));
    for (const { pool } of sources.squads) {
      const task = pool.tasks.find(({ key }) => item.id === `${shownId(pool.poolId)}/${key}`);
      if (task) return text(taskDetails(pool, task, item));
    }
    if (!sources.team) throw createError('Could not read your sessions just now. Try again.', 503);
    return text(sessionDetails(database, owner, sources.team, item));
  };

  const execute = async (owner: string, input: Input) => {
    const parsed = boardInput.safeParse({ item: input.item, judged: input.judged });
    if (!parsed.success) throw createError(inputError(parsed.error), 400);
    const { item, judged } = parsed.data;
    const list = LISTS.find((name) => name === item);
    if (item && !list) return { item: await detail(owner, item) };
    const sources = await gather(owner);
    const board = project(owner, sources);
    if (list) return { board: listText(board, list) };
    if (!judged) return { board: boardText(board) };
    const notes = judge(owner, board, judged);
    if (readLandings) sources.landings = await readLandings(owner).catch(() => sources.landings);
    return { board: boardText(project(owner, sources), notes) };
  };

  return { execute, items: async (owner: string) => project(owner, await gather(owner)), summary: async (owner: string) => summaryText(project(owner, await gather(owner))) };
};
export type WorkBoard = ReturnType<typeof createWorkBoard>;
