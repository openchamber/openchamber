import type { createOpenCodeClient } from '../openchamber-sessions/opencode-client.js';
import type { SessionIndex } from '../session-index/index.js';
import type { createWorkflowServices } from '../workflows/services.js';
import type { Entry } from './contracts.js';
import { createBudgetRuntime, type BudgetOptions } from './runtime.js';

const TIMEOUT_MS = 10_000;

interface Options extends Pick<BudgetOptions, 'dataDir' | 'squads' | 'boardItems' | 'landings' | 'note' | 'post' | 'directoryOf' | 'enforces'> {
  workflows: Pick<ReturnType<typeof createWorkflowServices>, 'proposeToUser' | 'status' | 'withdraw'>;
  index: () => Pick<SessionIndex, 'entries' | 'leads' | 'tree' | 'get' | 'state'>;
  client: () => ReturnType<typeof createOpenCodeClient>;
}

export const createBudgetServer = ({ workflows, index, client, ...options }: Options) => {
  const active = async (sessions: ReadonlySet<string>) => Object.keys(await client().session.active({ signal: AbortSignal.timeout(TIMEOUT_MS) })).filter((id) => sessions.has(id));

  const halt = async ({ item, machine, directory = '' }: Entry, sessions: ReadonlySet<string>) => {
    if (machine) return options.squads().interrupt(directory, item);
    const openCode = client();
    const running = await openCode.experimental.job.list({ status: 'running' });
    await Promise.all(running.filter(({ sessionID }) => sessions.has(sessionID)).map(({ id, kind }) => openCode.experimental.job.cancel({ id, quiet: true })
      .catch((error: Error) => (kind === 'shell' ? openCode.shell.remove({ id }) : Promise.reject(error)))
      .catch((error: Error) => console.warn(`[budgets] could not stop background job ${id}:`, error.message))));
    await Promise.all((await active(sessions)).map((sessionID) => openCode.session.interrupt({ sessionID })));
  };

  return createBudgetRuntime({
    ...options, halt,
    approval: { propose: workflows.proposeToUser, status: workflows.status, withdraw: workflows.withdraw },
    sessions: () => index().entries(), leads: () => index().leads(), tree: (id) => index().tree(id), session: (id) => index().get(id),
    ready: () => index().state() === 'ready',
    isBusy: async (sessions) => (await active(sessions)).length > 0,
  });
};
