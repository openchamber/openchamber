import { z } from 'zod';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import { parseWorkTarget } from '../nodes/delegation.js';
import { parseNodeKey } from '../nodes/paths.js';
import { createMessageId } from '../dispatch-results/message.js';
import { OPEN_STATES } from '../landing/contracts.js';
import type { LandingView } from '../landing/runtime.js';
import type { IndexedSession } from '../session-index/index.js';
import { parseScheduledCommandPrompt } from '../scheduled-tasks/runtime.js';
import { OPERATOR_CHILD_KIND } from '../session-lineage.js';
import type { SquadNote } from '../watch/contracts.js';
import type { Board, BoardItem } from '../work-board/contracts.js';
import type { SyntheticMessage } from '../workflows/contracts.js';
import { budgetInput, minus, NOTHING, plus, spendText, type Entry, type Limit, type Spend } from './contracts.js';
import type { Caps } from './caps.js';
import type { RemoteSpend } from './daily.js';
import type { Projects } from './projects.js';
import type { BudgetStore } from './store.js';

export const BUDGET_SOURCE = 'openchamber-budget';
const SETTLED = ['submitted', 'landed', 'dropped'];
const MAY_STOP: BoardItem['state'][] = ['working', 'returned'];
const REMOTE_MS = 2 * 60_000;
const SETTLE_MS = 10 * 60_000;
const TELL_MS = 60_000;
const CLOCK_MS = 5000;
const STAY_STOPPED_MS = 2 * 60_000;
const REPLY_OF_BUDGET = 0.25;
const LOOK_AGAIN_MS = 10 * 60_000;

const receipt = z.object({ sessionId: z.string(), directory: z.string() });
type DispatchInput = Pick<ControlInput, 'ownWork' | 'returnResult' | 'sessionId' | 'budget' | 'directory' | 'projectId' | 'target' | 'prompt'>;
type TreeSession = Pick<IndexedSession, 'id' | 'tokens' | 'cost' | 'model'>;

export interface SessionPorts {
  tree: (id: string) => Iterable<TreeSession>;
  session: (id: string) => Pick<IndexedSession, 'kind' | 'parentID' | 'archived'> | null | undefined;
  boardItems: (owner: string) => Promise<Pick<Board, 'items' | 'unread' | 'complete'>>;
  landings: (owner: string) => Promise<LandingView>;
  awaitsResult: (sessionId: string, owner: string) => Promise<boolean>;
  halt: (sessions: ReadonlySet<string>) => Promise<void>;
  active: (sessions: ReadonlySet<string>) => Promise<string[]>;
  isUserTurn: (sessionId: string) => Promise<boolean>;
  post: (sessionId: string, message: SyntheticMessage) => Promise<void>;
}
interface Options extends SessionPorts {
  tellOwner: (owner: string, message: SquadNote) => Promise<void>;
  store: BudgetStore;
  projects: Projects;
  caps: Caps;
  limitFor: (project: string, entry: Entry) => Limit | null;
  now: () => number;
}

export const warning = ({ tokens }: Spend, { warn, stop, from }: Limit) => [
  `This work has spent ${spendText({ tokens, cost: 0 })}, past the mark of ${spendText({ tokens: warn, cost: 0 })}.`,
  stop === null
    ? `Nothing stops it: the mark is what ${from}. Go on if the work needs more, and say in your next report why it took more.`
    : `${tokens < stop ? `At ${spendText({ tokens: stop, cost: 0 })}, ${from}, OpenChamber stops it.` : `It is already past ${spendText({ tokens: stop, cost: 0 })}, ${from}, where OpenChamber stops it, and that happens in about 5 minutes.`} If what is done is enough, send the final report now. Otherwise report what is left, how much more it needs and why, as a question to the one who runs you.`,
].join(' ');

export const stopChoices = (item: string, spent: number) => `go on in the same session, with the same or another brief, with session.send, sessionId ${item}, returnResult:true and budget:N, where N is the tokens for the whole work, more than ${spent}; or leave it closed with lead.board and judged:["${item}"].`;
const NO_BUDGET = 'budget works for a session you started with session.create and ownWork:true on this machine. In a fork, a chat of the user or a session on another machine it could stop a turn the user started. Send this without budget, or start the work with session.create {prompt,ownWork:true,budget:5000000} and no other machine in it.';
const NO_COMMAND = 'work with a budget cannot start with a slash command: OpenCode records it as written by the user, so the budget would not stop it. Say in words what to do and which skill to use.';

const stopText = ({ item, stopped }: Entry, spent: Spend) => {
  if (!stopped) return '';
  return [
    `OpenChamber stopped ${item} at its budget: it spent ${spendText(spent)} and may take ${spendText({ tokens: stopped.limit, cost: 0 })}. Its copy and its session are kept.`,
    ...(stopped.report ? [`Its last report: ${stopped.report}`] : []),
    `Your decision: ${stopChoices(item, spent.tokens)}`,
  ].join('\n');
};

const isWhole = ({ unread, complete }: Pick<Board, 'unread' | 'complete'>) => complete && !unread.length;
const isGone = (error: Error) => 'status' in error && error.status === 404;
const isElsewhere = ({ directory, target }: DispatchInput) => Boolean(directory && parseNodeKey(String(directory))) || !['undefined', 'local'].includes(String(parseWorkTarget(target)?.kind));
const skipped = (what: string) => (error: Error) => console.warn(`[budgets] could not check ${what}:`, error.message);

export const createSessionBudgets = ({ store, projects, caps, limitFor, tree, session, boardItems, landings, awaitsResult, halt, active, isUserTurn, post, tellOwner, now }: Options) => {
  const sending = new Map<string, number>();
  const halting = new Map<string, Promise<void>>();
  const remote = new Map<string, Spend>();
  const idle = new Map<string, { tokens: number; at: number }>();
  let remoteAt = 0;
  let settleAt = 0;

  const localTotal = (item: string) => {
    const all = Array.from(tree(item));
    return all.length ? all.reduce<Spend>((sum, { tokens = 0, cost = 0 }) => plus(sum, { tokens, cost }), NOTHING) : null;
  };
  const rawOf = (item: BoardItem | undefined): Spend | null => (item && item.tokens !== null ? item.raw ?? { tokens: item.tokens, cost: item.cost ?? 0 } : null);
  const totalOf = ({ item, machine }: Pick<Entry, 'item' | 'machine'>) => (machine ? remote.get(`${machine}:${item}`) ?? null : localTotal(item));
  const spentOf = (entry: Entry) => {
    const total = totalOf(entry);
    return total && entry.base ? minus(total, entry.base) : entry.spent;
  };
  const modelOf = (item: string) => Array.from(tree(item)).find(({ id }) => id === item)?.model ?? null;

  const isChildOf = (item: string, owner: string) => {
    const found = session(item);
    if (found) return found.kind === OPERATOR_CHILD_KIND && found.parentID === owner;
    const last = store.exists() ? store.latest(item) : null;
    return last?.ownWork === true && last.owner === owner;
  };
  const isUsers = ({ item, owner, machine }: Entry) => !machine && !isChildOf(item, owner);
  const isHere = (item: string) => {
    const found = session(item);
    return Boolean(found && !found.archived);
  };
  const treeOf = (item: string) => new Set([item, ...Array.from(tree(item), ({ id }) => id)]);
  const isRunning = async (item: string) => (await active(treeOf(item))).length > 0;

  const isOwnWork = async (action: string, { ownWork, returnResult, sessionId }: DispatchInput, owner: string) => {
    if (action === 'session.create') return ownWork === true;
    if (action === 'session.fork') return returnResult === true;
    if (action !== 'session.send' || !sessionId) return false;
    const last = store.exists() ? store.latest(String(sessionId)) : null;
    return returnResult === true || (last?.owner === owner && last.state === 'open') || isChildOf(String(sessionId), owner);
  };

  const placeOf = async ({ directory, projectId }: DispatchInput, home: () => Promise<string | null>, resolve: (projectId: string) => Promise<string | null>) => {
    if (directory && !parseNodeKey(String(directory))) return String(directory);
    return (projectId && !directory ? await resolve(String(projectId)).catch(() => null) : null) ?? await home();
  };

  const settle = (entry: Entry, state: Entry['state'], at: number) => {
    const spent = spentOf(entry);
    store.change(entry.id, () => ({ state, spent, at, model: entry.model ?? modelOf(entry.item), returned: state === 'dropped' ? spent : entry.returned }));
  };

  const admit = async (action: string, input: DispatchInput, owner: string | null, home: () => Promise<string | null>, resolve: (projectId: string) => Promise<string | null>) => {
    const own = owner !== null && await isOwnWork(action, input, owner);
    const budget = input.budget === undefined ? undefined : budgetInput.safeParse(input.budget);
    if (budget?.error) throw new OpenChamberControlError(budget.error.issues[0]?.message ?? 'budget is a number of tokens', 400);
    if (!own) {
      if (budget) throw new OpenChamberControlError('budget goes with work whose result comes back to you: ownWork:true on session.create, or returnResult:true on session.send to a session created so, for example {sessionId,prompt,returnResult:true,budget:5000000}', 400);
      return null;
    }
    const known = action === 'session.send' ? String(input.sessionId) : null;
    if (known) {
      await halting.get(known);
      sending.set(known, (sending.get(known) ?? 0) + 1);
    }
    const release = () => {
      if (!known) return;
      const left = (sending.get(known) ?? 1) - 1;
      if (left) sending.set(known, left);
      else sending.delete(known);
    };
    try {
      return { release, done: await prepare(action, input, owner, known, budget?.data, home, resolve) };
    } catch (error) {
      release();
      throw error;
    }
  };

  const prepare = async (action: string, input: DispatchInput, owner: string, known: string | null, budget: number | undefined, home: () => Promise<string | null>, resolve: (projectId: string) => Promise<string | null>) => {
    if (budget && (known ? !isChildOf(known, owner) : action === 'session.fork' || isElsewhere(input))) throw new OpenChamberControlError(NO_BUDGET, 400);
    const last = known ? store.latest(known) : null;
    const place = await placeOf(input, home, resolve);
    const project = last?.project ?? (place ? await projects.read(place) : '');
    const board = known ? await boardItems(owner).catch(() => null) : null;
    const item = board?.items.find(({ sessionId }) => sessionId === known);
    if (action !== 'session.fork' && (budget ?? (last?.state === 'open' ? last.budget : undefined)) && parseScheduledCommandPrompt(String(input.prompt ?? ''))) throw new OpenChamberControlError(NO_COMMAND, 400);
    const mine = last?.state === 'open' && last.owner === owner ? last : null;
    const isUnlisted = board !== null && isWhole(board);
    const goesOn = item ? !SETTLED.includes(item.state)
      : mine !== null && (isUsers(mine) ? await awaitsResult(mine.item, owner) : !isUnlisted || isHere(mine.item));
    const open = goesOn ? mine : null;
    if (!goesOn) {
      const refusal = caps.refusal(project);
      if (refusal) throw new OpenChamberControlError(refusal, 429);
    }
    if (open?.stopped && (budget ?? open.budget ?? 0) <= spentOf(open).tokens) {
      const { tokens } = spentOf(open);
      throw new OpenChamberControlError(`${open.item} was stopped at its budget of ${open.stopped.limit} tokens and has spent ${tokens}. Send it again with a budget for the whole work above that, for example budget:${Math.ceil((tokens * 1.5) / 1e5) * 1e5}.`, 409);
    }
    const before = known ? (rawOf(item) ?? localTotal(known)) : NOTHING;
    const sent = now();
    return (id: string, directory: string) => {
        if (open) {
          store.change(open.id, () => ({ ...(budget && { budget, warned: false }), stopped: undefined, at: sent }));
          return;
        }
        if (last?.state === 'open') settle(last, item?.state === 'dropped' ? 'dropped' : 'landed', item?.resultAt ?? sent);
        const node = parseNodeKey(directory);
        const base = before ?? undefined;
        store.write({
          id: `${id}@${sent}`, project: project || directory, item: id, owner, state: 'open', at: sent, startedAt: sent, source: 'session', kind: 'session',
          model: modelOf(id), spent: NOTHING, returned: NOTHING, directory, ...(node && { machine: node.nodeId }), ...(base && { base }), ...(budget && { budget }), ...(!node && (action === 'session.create' || isChildOf(id, owner)) && { ownWork: true }),
        });
    };
  };

  const dispatch = async <T>(action: string, input: DispatchInput, owner: string | null, home: () => Promise<string | null>, resolve: (projectId: string) => Promise<string | null>, run: () => Promise<T>) => {
    const admitted = await admit(action, input, owner, home, resolve);
    if (!admitted) return run();
    try {
      const result = await run();
      const sent = receipt.safeParse(result).data;
      if (sent) admitted.done(sent.sessionId, sent.directory);
      return result;
    } finally {
      admitted.release();
    }
  };

  const readRemote = async () => {
    const owners = new Set(store.openSessions().filter(({ machine }) => machine).map(({ owner }) => owner));
    if (!owners.size || now() < remoteAt) return;
    remoteAt = now() + REMOTE_MS;
    for (const owner of owners) {
      const board = await boardItems(owner).catch(skipped(`the work of ${owner} on other machines`));
      const items = new Map(board?.items.map((item) => [item.id, item]));
      for (const { item, machine } of store.openSessions()) {
        const total = machine && rawOf(items.get(item));
        if (total) remote.set(`${machine}:${item}`, total);
      }
    }
  };

  const lookAt = async ({ id, item, owner }: Entry, tokens: number) => {
    const last = idle.get(id);
    if (last?.tokens === tokens && now() - last.at < LOOK_AGAIN_MS) return null;
    const board = await boardItems(owner).catch(() => null);
    const found = board?.items.find((one) => one.id === item);
    if (found && MAY_STOP.includes(found.state)) return found;
    if (!found && isHere(item) && await isRunning(item)) return { state: 'working' as const, stuck: false, why: null };
    if (found || (board && isWhole(board))) idle.set(id, { tokens, at: now() });
    return null;
  };

  const isLanding = async (owner: string, item: string) => (await landings(owner)).records.some((record) => record.item === item && ['queued', 'proving', 'landing'].includes(record.state));

  const stop = async (entry: Entry, limit: number) => {
    const { id, item, owner } = entry;
    const found = await lookAt(entry, spentOf(entry).tokens);
    if (!found || await isLanding(owner, item) || await isUserTurn(item) || sending.has(item)) return;
    const spent = spentOf(entry);
    const saved = store.change(id, (current) => (current.state === 'open' && !current.stopped && (current.budget ?? 0) <= spent.tokens
      ? { spent, stopped: { at: now(), limit, ...spent, report: found.state === 'returned' || found.stuck ? null : found.why } } : {}));
    if (!saved?.stopped) return;
    await hold(saved);
  };

  const withoutUsers = async (item: string) => {
    const sessions = treeOf(item);
    for (const id of [...sessions]) {
      const isAssigned = id === item || session(id)?.kind === OPERATOR_CHILD_KIND;
      if (isAssigned && sessions.has(id) && await isUserTurn(id)) for (const under of treeOf(id)) sessions.delete(under);
    }
    return sessions;
  };

  const haltOwn = async (item: string) => {
    const sessions = await withoutUsers(item);
    if (sessions.size) await halt(sessions);
  };

  const hold = async ({ item }: Entry) => {
    const work = haltOwn(item).catch((error: Error) => console.warn(`[budgets] could not stop ${item}:`, error.message)).finally(() => halting.delete(item));
    halting.set(item, work);
    await work;
  };

  const warn = async (entry: Entry, limit: Limit) => {
    const { id, item, owner, machine } = entry;
    if (!await lookAt(entry, spentOf(entry).tokens)) return;
    const text = warning(spentOf(entry), limit);
    if (machine) await tellOwner(owner, { id: `budget_${id}_${limit.warn}`, squad: item, kind: 'limit', text: `${item} works on another machine, so tell it yourself if it should end. ${text}` });
    else await post(item, { id: createMessageId(now()), text, description: 'Budget', metadata: { source: BUDGET_SOURCE, item }, delivery: 'steer', resume: true });
    store.change(id, () => ({ warned: true }));
  };

  const watchStopped = async (entry: Entry) => {
    const { id, item, owner, stopped } = entry;
    if (!stopped) return;
    const age = now() - stopped.at;
    const spent = spentOf(entry);
    if (age < STAY_STOPPED_MS && spent.tokens > stopped.tokens) store.change(id, (current) => (current.stopped ? { stopped: { ...current.stopped, ...spent } } : {}));
    const isBack = !sending.has(item) && (age < STAY_STOPPED_MS || spent.tokens > stopped.tokens + stopped.limit * REPLY_OF_BUDGET) && await isRunning(item);
    const isFree = isBack && !(await active(await withoutUsers(item))).length;
    if (isFree) store.change(id, (current) => (current.stopped ? { stopped: { ...current.stopped, ...spent } } : {}));
    if (isBack && !isFree && age >= STAY_STOPPED_MS) {
      const again = store.change(id, (current) => (current.stopped ? { spent, stopped: { ...current.stopped, ...spent, at: now(), told: false } } : {}));
      if (again?.stopped) await hold(again);
      return;
    }
    if (isBack && !isFree) await hold(entry);
    if (stopped.told || age < TELL_MS) return;
    try {
      await post(owner, { id: createMessageId(now()), text: stopText(entry, spent), description: 'Budget', metadata: { source: BUDGET_SOURCE, item }, delivery: 'steer', resume: true });
    } catch (error) {
      if (!(error instanceof Error) || !isGone(error)) throw error;
      settle(entry, 'dropped', now());
      return;
    }
    store.change(id, (current) => (current.stopped ? { stopped: { ...current.stopped, told: true } } : {}));
  };

  const settleUsers = async (entry: Entry) => {
    const isNew = !session(entry.item) && now() - entry.at < SETTLE_MS;
    if (isNew || await awaitsResult(entry.item, entry.owner) || sending.has(entry.item)) return;
    settle(entry, entry.stopped || !spentOf(entry).tokens ? 'dropped' : 'landed', now());
  };

  const checkOne = async (entry: Entry) => {
    if (sending.has(entry.item)) return;
    const total = totalOf(entry);
    const current = !total || (entry.base && entry.model) ? entry : store.change(entry.id, ({ base, model }) => ({ base: base ?? total, model: model ?? modelOf(entry.item) }));
    if (!current) return;
    if (isUsers(current)) {
      await settleUsers(current);
      return;
    }
    if (!total) return;
    if (current.stopped) {
      await watchStopped(current);
      return;
    }
    const limit = limitFor(current.project, current);
    const { tokens } = spentOf(current);
    if (limit?.stop && tokens >= limit.stop) await stop(current, limit.stop);
    else if (limit && !current.warned && tokens >= limit.warn) await warn(current, limit);
  };

  const check = async () => {
    await readRemote();
    for (const entry of store.openSessions()) await checkOne(entry).catch(skipped(entry.item));
    if (now() >= settleAt) {
      settleAt = now() + SETTLE_MS;
      await settleEnded();
    }
  };

  const settleEnded = async () => {
    const open = store.openSessions().filter((entry) => !isUsers(entry));
    for (const id of idle.keys()) if (!open.some((entry) => entry.id === id)) idle.delete(id);
    for (const owner of new Set(open.map((entry) => entry.owner))) {
      await settleOf(owner, open.filter((entry) => entry.owner === owner)).catch(skipped(`the finished work of ${owner}`));
    }
  };

  const settleOf = async (owner: string, entries: readonly Entry[]) => {
    const [board, { records }] = await Promise.all([boardItems(owner), landings(owner)]);
    const known = new Map(board.items.map((item) => [item.id, item]));
    for (const entry of entries) {
      if (sending.has(entry.item)) continue;
      const item = known.get(entry.item);
      const spent = spentOf(entry);
      if (!item) {
        const isOver = isWhole(board) && now() - entry.at > SETTLE_MS && !isHere(entry.item);
        if (isOver) settle(entry, entry.stopped || !spent.tokens ? 'dropped' : 'landed', now());
        continue;
      }
      const waits = records.some((record) => record.item === entry.item && OPEN_STATES.includes(record.state));
      const landed = item.state === 'landed' || (item.state === 'submitted' && !waits);
      if ((landed || item.state === 'dropped') && (item.resultAt ?? 0) >= entry.startedAt - CLOCK_MS) settle(entry, landed ? 'landed' : 'dropped', item.resultAt ?? now());
      else if (spent.tokens !== entry.spent.tokens) store.change(entry.id, () => ({ spent }));
    }
  };

  const setBudget = (owner: string, item: string, budget: number) => {
    const entry = store.latest(item);
    if (!isChildOf(item, owner)) return NO_BUDGET;
    if (!entry || entry.owner !== owner || entry.state !== 'open') return `${item} is not open work of yours. lead.board shows what is.`;
    const { tokens } = spentOf(entry);
    if (entry.stopped) return `${item} is stopped. Send it on with session.send, sessionId ${item}, returnResult:true and budget:N above ${tokens}.`;
    if (budget <= tokens) return `${item} has already spent ${tokens} tokens. Give a budget for the whole work above that.`;
    store.change(entry.id, () => ({ budget, warned: false }));
    return null;
  };

  return {
    dispatch, check, setBudget, spentOf,
    assigned: () => new Set(store.openSessions().flatMap(({ item, machine }) => (machine ? [] : [item]))),
    remoteSpend: (): RemoteSpend[] => store.openSessions().flatMap(({ item, machine, project, startedAt, base }) => {
      const total = machine && remote.get(`${machine}:${item}`);
      return total ? [{ id: `${machine}:${item}`, total, directory: project, startedAt, base }] : [];
    }),
    stopNotice: (item: string) => {
      const entry = store.exists() ? store.latest(item) : null;
      if (entry?.state !== 'open' || !entry.stopped || entry.stopped.told) return null;
      return {
        text: stopText(entry, spentOf(entry)),
        sent: () => { store.change(entry.id, (current) => (current.stopped ? { stopped: { ...current.stopped, told: true } } : {})); },
      };
    },
  };
};
export type SessionBudgets = ReturnType<typeof createSessionBudgets>;
