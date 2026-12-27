import type { IndexedSession } from '../session-index/index.js';
import { OPERATOR_CHILD_KIND } from '../session-lineage.js';
import { minus, NOTHING, plus, type Spend } from './contracts.js';
import type { Projects } from './projects.js';
import type { BudgetStore } from './store.js';

const KEEP_MS = 3 * 24 * 60 * 60_000;
const AGENT_KINDS = [OPERATOR_CHILD_KIND, 'workflow-agent'];

const pad = (value: number) => String(value).padStart(2, '0');
export const dayOf = (at: number) => {
  const date = new Date(at);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
export const dayStart = (at: number) => new Date(at).setHours(0, 0, 0, 0);
export const nextDay = (at: number) => {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
};

export type CountedSession = Pick<IndexedSession, 'id' | 'parentID' | 'kind' | 'directory' | 'leadDirectory' | 'created' | 'tokens' | 'cost'>;
export interface RemoteSpend {
  id: string;
  directory: string;
  total: Spend;
  startedAt: number;
  base?: Spend | undefined;
}
interface Options {
  store: BudgetStore;
  projects: Projects;
  sessions: () => Iterable<CountedSession>;
  now: () => number;
}

export const createDaily = ({ store, projects, sessions, now }: Options) => {
  let seen: Map<string, Spend> | undefined;
  let day = '';

  const count = async (remote: readonly RemoteSpend[], assigned: ReadonlySet<string>) => {
    const at = now();
    const today = dayOf(at);
    if (today !== day) {
      store.forgetSessions(at - KEEP_MS);
      day = today;
    }
    seen ??= store.sessions();
    const byId = new Map(Array.from(sessions(), (entry) => [entry.id, entry]));
    const works = new Map<string, boolean>();
    const byAgents = (id: string): boolean => {
      const known = works.get(id);
      if (known !== undefined) return known;
      works.set(id, false);
      const entry = byId.get(id);
      const result = Boolean(entry && (assigned.has(id) || entry.leadDirectory || AGENT_KINDS.includes(entry.kind ?? '') || (entry.parentID && byAgents(entry.parentID))));
      works.set(id, result);
      return result;
    };
    const added = new Map<string, Spend>();
    const totals = new Map<string, Spend>();
    const take = async (id: string, total: Spend, from: Spend | null, directory: string | null) => {
      const before = seen?.get(id);
      if (before?.tokens === total.tokens && before.cost === total.cost) return;
      const change = minus(total, before ?? from ?? total);
      if (directory !== null && (change.tokens || change.cost)) {
        const project = await projects.read(directory);
        added.set(project, plus(added.get(project) ?? NOTHING, change));
      }
      if (before || from) totals.set(id, total);
      seen?.set(id, total);
    };
    const start = dayStart(at);
    for (const { id, created, tokens = 0, cost = 0, directory } of byId.values()) {
      await take(id, { tokens, cost }, created >= start ? NOTHING : null, byAgents(id) ? directory : null);
    }
    for (const { id, total, directory, startedAt, base } of remote) await take(id, total, startedAt >= start ? base ?? null : null, directory);
    if (added.size || totals.size) store.count(today, added, totals, at);
    return [...added.keys()];
  };

  return { count, today: (project: string) => store.day(project, dayOf(now())) };
};
export type Daily = ReturnType<typeof createDaily>;
