import type { ControlInput } from '../openchamber-control/contracts.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { BUDGET_EXAMPLE, budgetInput, CAP_CARD, CAP_EXAMPLE, capInput, capText, spendText } from './contracts.js';
import type { Caps } from './caps.js';
import { costTable } from './costs.js';
import type { Daily } from './daily.js';
import type { Projects } from './projects.js';
import type { SessionBudgets } from './sessions.js';
import type { BudgetSettings } from './settings.js';
import type { BudgetStore } from './store.js';

const WEEK_MS = 7 * 24 * 60 * 60_000;
const EXAMPLES = `Read with no parameters. Ask for a cap on one day with ${CAP_EXAMPLE}. Set the budget of open work with item:"squad_…/task-key" or "ses_…" and ${BUDGET_EXAMPLE}.`;

type Input = Pick<ControlInput, 'cap' | 'item' | 'budget'>;
interface Options {
  store: BudgetStore;
  settings: BudgetSettings;
  caps: Caps;
  daily: Daily;
  projects: Projects;
  sessions: Pick<SessionBudgets, 'setBudget'>;
  setTaskBudget: (owner: string, item: string, budget: number) => string | null;
  directoryOf: (sessionId: string) => Promise<string | null>;
  now: () => number;
}

export const createBudgetActions = ({ store, settings, caps, daily, projects, sessions, setTaskBudget, directoryOf, now }: Options) => {
  const read = async (project: string) => {
    const { pending } = await settings.resolve(project);
    const rows = store.endedSince(project, now() - WEEK_MS);
    const cap = caps.line(project);
    return [
      ...(cap.length ? cap : [`${project} has no daily cap. Agents have spent ${spendText(daily.today(project))} there today.`]),
      ...(pending ? [`Waits for the user: ${pending.cap ? capText(pending.cap) : 'no cap'}. They press "Run workflow" on the card "${CAP_CARD}" in the chat of ${pending.by}.`] : []),
      rows.length ? [`Finished items of the last 7 days, by kind and model:`, ...costTable(rows)].join('\n') : 'No finished items in the last 7 days.',
      EXAMPLES,
    ].join('\n\n');
  };

  return async (session: string, input: Input) => {
    if (input.item !== undefined || input.budget !== undefined) {
      const budget = budgetInput.safeParse(input.budget);
      if (!input.item || !budget.success || input.cap !== undefined) throw new OpenChamberControlError(`To change the budget of one item send item and budget, nothing else. ${EXAMPLES}`, 400);
      const item = String(input.item).trim();
      const refusal = item.startsWith('ses_') ? sessions.setBudget(session, item, budget.data) : setTaskBudget(session, item, budget.data);
      if (refusal) throw new OpenChamberControlError(refusal, 409);
      return { budget: `${item} may take ${spendText({ tokens: budget.data, cost: 0 })}. It stops there and waits for your decision.` };
    }
    const directory = await directoryOf(session);
    if (!directory) throw new OpenChamberControlError('This session has no directory on this machine, so it has no project with a cap.', 400);
    const project = await projects.read(directory);
    if (input.cap === undefined) return { budget: await read(project) };
    const { text, ...rest } = await settings.propose(capInput.safeParse(input.cap), { id: session, directory }, project);
    return { ...('runId' in rest && { runId: rest.runId }), budget: text };
  };
};
