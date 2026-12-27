import type { SquadNote } from '../watch/contracts.js';
import { capText, spendText, type Cap, type Spend } from './contracts.js';
import { dayOf, nextDay, type Daily } from './daily.js';
import type { Projects } from './projects.js';
import type { BudgetSettings } from './settings.js';
import type { BudgetStore } from './store.js';

const TOLD_AT = 80;

interface Options {
  store: BudgetStore;
  settings: BudgetSettings;
  daily: Daily;
  projects: Projects;
  leads: () => Iterable<{ id: string; directory: string }>;
  tellOwner: (owner: string, message: SquadNote) => Promise<void>;
  lifted: () => void;
  now: () => number;
}

const percentOf = ({ tokens, cost }: Spend, cap: Cap) => Math.floor(Math.max(cap.tokens ? tokens / cap.tokens : 0, cap.dollars ? cost / cap.dollars : 0) * 100);

export const createCaps = ({ store, settings, daily, projects, leads, tellOwner, lifted, now }: Options) => {
  const held = new Set<string>();
  const resets = () => {
    const at = nextDay(now());
    return `until midnight, in ${Math.max(1, Math.ceil((at - now()) / 3_600_000))} h`;
  };

  const read = (project: string) => {
    const cap = store.exists() ? store.project(project).approved?.cap : undefined;
    if (!cap) return null;
    const spent = daily.today(project);
    return { cap, spent, percent: percentOf(spent, cap) };
  };

  const refusal = (project: string) => {
    const state = read(project);
    if (!state || state.percent < 100) return null;
    return `The daily cap of ${project} is used up: ${spendText(state.spent)} today, the cap is ${capText(state.cap)}. Nothing new starts ${resets()}. Running work, answers to it and landing go on. Only the user raises the cap: lead.budget with cap asks them.`;
  };

  const mayStart = (directory: string) => {
    if (!store.exists()) return true;
    const project = projects.now(directory);
    if (project === null) {
      held.add(directory);
      void projects.read(directory).then(lifted);
      return false;
    }
    held.delete(directory);
    if (!refusal(project)) return true;
    held.add(directory);
    return false;
  };

  const line = (project: string) => {
    const state = read(project);
    if (!state) return [];
    const used = `Daily cap of agents here: ${spendText(state.spent)} of ${capText(state.cap)} used today, ${state.percent}%.`;
    return [state.percent < 100 ? used : `${used} Nothing new starts ${resets()}; running work goes on. Only the user raises it: lead.budget with cap asks them.`];
  };

  const tell = async (project: string) => {
    const { told } = await settings.resolve(project);
    const state = read(project);
    if (!state || state.percent < TOLD_AT) return;
    const day = dayOf(now());
    const percent = state.percent >= 100 ? 100 : TOLD_AT;
    if (told?.day === day && told.percent >= percent) return;
    const text = percent === 100 ? refusal(project) : `Agents on ${project} have used ${state.percent}% of today's cap: ${spendText(state.spent)} of ${capText(state.cap)}. At 100% nothing new starts ${resets()}. Finish what runs first and start only what has to be done today.`;
    for (const { id, directory } of leads()) {
      if (text && await projects.read(directory) === project) await tellOwner(id, { id: `cap_${project}_${day}_${percent}_${store.project(project).approved?.at}`, squad: project, kind: 'limit', text })
        .catch((error: Error) => console.warn(`[budgets] could not tell ${id} about the daily cap:`, error.message));
    }
    store.saveProject(project, { ...store.project(project), told: { day, percent } });
  };

  const check = async () => {
    for (const { project } of store.projects()) await tell(project);
    if (![...held].some((directory) => {
      const project = projects.now(directory);
      return project !== null && !refusal(project);
    })) return;
    held.clear();
    lifted();
  };

  return { read, refusal, mayStart, line, check };
};
export type Caps = ReturnType<typeof createCaps>;
