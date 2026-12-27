import type { SquadBudgets } from '../pools/budget.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import type { Approval } from '../landing/settings.js';
import { createMessageId } from '../dispatch-results/message.js';
import type { SquadNote } from '../watch/contracts.js';
import { createBudgetActions } from './actions.js';
import { createCaps } from './caps.js';
import type { Entry, Kind, Limit } from './contracts.js';
import { costLines } from './costs.js';
import { createDaily, dayStart, type CountedSession } from './daily.js';
import { ENOUGH, LEARN_FROM, learnLimits, type LimitOf } from './limits.js';
import { createProjects } from './projects.js';
import { BUDGET_SOURCE, createSessionBudgets, warning, type SessionPorts } from './sessions.js';
import { createBudgetSettings } from './settings.js';
import { createBudgetStore } from './store.js';

const TICK_MS = 30_000;
const FIRST_TICK_MS = 10_000;
const LEARN_MS = 10 * 60_000;
const COSTS_MS = 60_000;
const WARNED_MS = 5 * 60_000;
const WEEK_MS = 7 * 24 * 60 * 60_000;

export interface BudgetView {
  sessions: ReadonlyMap<string, Entry>;
  limits: ReadonlyMap<string, number>;
  cap: string[];
  costs: string[];
  held: boolean;
}

export interface BudgetOptions extends SessionPorts {
  dataDir: string;
  approval: Approval;
  squads: () => SquadBudgets;
  sessions: () => Iterable<CountedSession>;
  leads: () => Iterable<{ id: string; directory: string }>;
  ready: () => boolean;
  enforces: () => boolean;
  directoryOf: (sessionId: string) => Promise<string | null>;
  note: (owner: string, note: SquadNote) => Promise<boolean>;
  now?: () => number;
}

export const createBudgetRuntime = ({ dataDir, approval, squads, sessions, leads, ready, enforces, directoryOf, note, boardItems, landings, awaitsResult, halt, active, isUserTurn, post, tree, session, now = Date.now }: BudgetOptions) => {
  const store = createBudgetStore(dataDir);
  const projects = createProjects();
  const settings = createBudgetSettings({ store, approval, now });
  const daily = createDaily({ store, projects, sessions, now });
  const tellOwner = async (owner: string, message: SquadNote) => {
    if (await note(owner, message)) return;
    await post(owner, { id: createMessageId(now()), text: message.text, description: 'Budget', metadata: { source: BUDGET_SOURCE, item: message.squad }, delivery: 'steer', resume: true });
  };
  const caps = createCaps({ store, settings, daily, projects, leads, tellOwner, lifted: () => squads().wake(), now });
  const learned = new Map<string, { at: number; limitOf: LimitOf }>();
  const costs = new Map<string, { at: number; lines: string[] }>();
  const dirty = new Set<string>();

  const limitFor = (project: string, kind: Kind & { budget?: number | undefined }): Limit | null => {
    let known = learned.get(project);
    if (!known || now() - known.at > LEARN_MS) {
      known = { at: now(), limitOf: learnLimits(store.landed(project, LEARN_FROM * ENOUGH)) };
      learned.set(project, known);
    }
    return known.limitOf(kind, kind.budget);
  };

  const work = createSessionBudgets({ store, projects, caps, limitFor, tree, session, boardItems, landings, awaitsResult, halt, active, isUserTurn, post, tellOwner, now });
  const execute = createBudgetActions({
    store, settings, caps, daily, projects, sessions: work, directoryOf, now, setTaskBudget: (owner, item, budget) => squads().setBudget(owner, item, budget),
  });

  const checkSquads = async () => {
    const { running, readRemote, stop, warn } = squads();
    await readRemote();
    const tasks = running();
    for (const task of tasks) {
      const limit = limitFor(await projects.read(task.directory), task);
      if (!limit) continue;
      const { warnedAt, budget, spent } = task;
      const mayStop = budget !== undefined || (warnedAt !== undefined && now() - warnedAt >= WARNED_MS);
      if (limit.stop !== null && spent.tokens >= limit.stop && mayStop) stop(task, limit.stop);
      else if (warnedAt === undefined && spent.tokens >= limit.warn) warn(task, warning(spent, limit), now());
    }
    return tasks.flatMap(({ remote, directory }) => (remote ? [{ ...remote, directory }] : []));
  };

  let readAll = false;
  const saveSquads = async () => {
    if (!readAll) for (const id of squads().all()) dirty.add(id);
    readAll = true;
    for (const id of [...dirty]) {
      dirty.delete(id);
      const rows = squads().entries(id);
      if (!rows) continue;
      const saved = await Promise.all(rows.map(async (row) => ({ ...row, project: await projects.read(row.directory ?? '') })));
      store.replaceSquad(id.replace(/^pool_/, 'squad_'), saved);
      await new Promise((resolve) => { setImmediate(resolve); });
    }
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  let working: Promise<void> | undefined;
  let stopped = false;

  const tick = async () => {
    if (stopped || !store.exists() || !enforces() || !ready()) return;
    const failed = (what: string) => (error: Error) => {
      console.warn(`[budgets] could not ${what}:`, error.message);
      return [];
    };
    const assigned = work.assigned();
    const remote = await checkSquads().catch(failed('check squad tasks'));
    await work.check().catch(failed('check sessions'));
    await saveSquads().catch(failed('save what squad tasks cost'));
    await daily.count([...remote, ...work.remoteSpend()], assigned).catch(failed('count the day'));
    await caps.check().catch(failed('check the daily caps'));
  };

  const later = (delay: number) => {
    timer = setTimeout(() => {
      working = tick().catch((error: Error) => console.warn('[budgets] could not check spending:', error.message)).finally(() => { if (!stopped) later(TICK_MS); });
    }, delay);
    timer.unref?.();
  };

  const costOf = (project: string) => {
    const known = costs.get(project);
    if (known && now() - known.at < COSTS_MS) return known.lines;
    const lines = costLines(store.endedSince(project, now() - WEEK_MS), dayStart(now()));
    costs.set(project, { at: now(), lines });
    return lines;
  };

  const view = async (owner: string): Promise<BudgetView> => {
    if (!store.exists()) return { sessions: new Map(), limits: new Map(), cap: [], costs: [], held: false };
    const own = new Map(store.ofOwner(owner).map((entry) => [entry.item, entry]));
    const limits = new Map<string, number>();
    const show = (item: string, limit: Limit | null) => { if (limit?.stop) limits.set(item, limit.stop); };
    for (const entry of own.values()) if (entry.state === 'open') show(entry.item, limitFor(entry.project, entry));
    for (const task of squads().running()) if (task.owner === owner) show(task.item, limitFor(await projects.read(task.directory), task));
    const directory = await directoryOf(owner).catch(() => null);
    const project = directory && await projects.read(directory);
    return { sessions: own, limits, cap: project ? caps.line(project) : [], costs: project ? costOf(project) : [], held: Boolean(project && caps.refusal(project)) };
  };

  const refuseRun = async (directory: string | null | undefined) => (directory && store.exists() ? caps.refusal(await projects.read(directory)) : null);

  const dispatch = <T>(action: string, input: ControlInput, owner: string | null, resolve: (projectId: string) => Promise<string | null>, run: () => Promise<T>) =>
    work.dispatch(action, input, owner, () => (owner ? directoryOf(owner) : Promise.resolve(null)), resolve, run);

  return {
    start: () => { if (!timer && !stopped) later(FIRST_TICK_MS); },
    stop: async () => {
      stopped = true;
      clearTimeout(timer);
      await working;
      store.close();
    },
    tick, view, execute, refuseRun,
    mayStart: caps.mayStart, dispatch, stopNotice: work.stopNotice,
    squadChanged: (squad: string) => { dirty.add(squad); },
  };
};
export type BudgetRuntime = ReturnType<typeof createBudgetRuntime>;
