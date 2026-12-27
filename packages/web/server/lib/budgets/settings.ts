import { z } from 'zod';
import { switchedOff, type Approval } from '../landing/settings.js';
import { MAX_DESCRIPTION_LENGTH } from '../workflows/script.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { capText, CAP_CARD, CAP_EXAMPLE, type Cap, type CapInput, type capInput, type ProjectBudget } from './contracts.js';
import type { BudgetStore } from './store.js';

const gone = z.object({ statusCode: z.literal(404) });
const DECIDED_WITHOUT_START = ['declined', 'stopped'];
const NO_CARD = 'The user sets the daily cap with a workflow card, and workflows are off in OpenChamber. Only the user can switch them on: Settings, General, OpenChamber Tools, "Workflow tool". Ask them to, then ask for the cap again.';
const least = (value: number | undefined) => value ?? Number.POSITIVE_INFINITY;
export const isLower = (next: Cap, current: Cap) => least(next.tokens) <= least(current.tokens) && least(next.dollars) <= least(current.dollars);

const describe = (project: string, cap: Cap | null, current: Cap | undefined) => [
  cap ? `Agents working on ${project} may spend at most ${capText(cap)} a day. At the cap nothing new starts until midnight; running work goes on. Your own chats do not count.`
    : `Remove the daily cap of agents working on ${project}. They start new work without a limit.`,
  ...(current ? [`Now: ${capText(current)}.`] : []),
].join(' ');

const scriptFor = (project: string, description: string, cap: Cap | null) => [
  `export const meta = { name: '${CAP_CARD}', description: ${JSON.stringify(description)} };`,
  `return ${JSON.stringify(cap ? `The user set the daily cap of ${project}: ${capText(cap)}.` : `The user removed the daily cap of ${project}.`)};`,
].join('\n');

export const createBudgetSettings = ({ store, approval, now }: { store: BudgetStore; approval: Approval; now: () => number }) => {
  const resolve = async (project: string): Promise<ProjectBudget> => {
    const saved = store.project(project);
    const { pending } = saved;
    if (!pending) return saved;
    const run = await approval.status({ runId: pending.runId }).catch((error) => (gone.safeParse(error).success ? null : undefined));
    if (run === undefined) return saved;
    const { pending: _, ...rest } = saved;
    const accepted: ProjectBudget = pending.cap ? { approved: { cap: pending.cap, at: now(), by: pending.by } } : {};
    const next = run && run.attempt > 0 ? accepted : !run || DECIDED_WITHOUT_START.includes(run.state) ? rest : saved;
    if (next !== saved && store.project(project).pending?.runId === pending.runId) store.saveProject(project, next);
    return next;
  };

  const withdraw = async (pending: ProjectBudget['pending']) => {
    if (pending) await approval.withdraw({ runId: pending.runId }).catch(() => undefined);
  };

  const propose = async (given: ReturnType<typeof capInput.safeParse>, session: { id: string; directory: string }, project: string) => {
    if (!given.success) throw new OpenChamberControlError(`cap is not right: ${given.error.issues[0]?.message ?? 'unreadable'}. It is what agents may spend in one day, for example ${CAP_EXAMPLE}.`, 400);
    const { off, ...asked } = given.data;
    const cap = off ? null : asked;
    const { approved, pending } = await resolve(project);
    if (!cap && !approved) {
      store.saveProject(project, {});
      await withdraw(pending);
      return { asked: false as const, text: `${project} has no daily cap.` };
    }
    if (cap && approved && isLower(cap, approved.cap)) {
      store.saveProject(project, { approved: { cap, at: now(), by: session.id } });
      await withdraw(pending);
      return { asked: false as const, text: `The daily cap of ${project} is now ${capText(cap)}. Raising it again takes the user.` };
    }
    const description = describe(project, cap, approved?.cap);
    if (description.length > MAX_DESCRIPTION_LENGTH) throw new OpenChamberControlError(`The path ${project} is too long to show on the card where the user decides.`, 400);
    const { runId } = await approval.propose({ script: scriptFor(project, description, cap) }, { sessionId: session.id, directory: session.directory })
      .catch((error) => { throw switchedOff.safeParse(error).success ? new OpenChamberControlError(NO_CARD, 403) : error; });
    store.saveProject(project, { ...store.project(project), pending: { cap, at: now(), by: session.id, runId } });
    await withdraw(pending);
    return { asked: true as const, runId, text: `Asked the user: ${description} It is not in force yet. They press "Run workflow" on the card "${CAP_CARD}" in this chat, or Decline. Do not wait for it: end your turn or carry on.` };
  };

  const decide = async (project: string, given: CapInput) => {
    const { off, ...cap } = given;
    const { pending } = store.project(project);
    store.saveProject(project, off ? {} : { approved: { cap, at: now(), by: 'user' } });
    await withdraw(pending);
  };

  return { resolve, propose, decide };
};
export type BudgetSettings = ReturnType<typeof createBudgetSettings>;
