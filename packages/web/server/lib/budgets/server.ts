import type { createOpenCodeClient } from '../openchamber-sessions/opencode-client.js';
import type { createDispatchResultsRuntime } from '../dispatch-results/runtime.js';
import type { SessionIndex } from '../session-index/index.js';
import type { createWorkflowServices } from '../workflows/services.js';
import { createBudgetRuntime, type BudgetOptions } from './runtime.js';
import { readUserTurn } from './user-turn.js';

const TIMEOUT_MS = 10_000;

interface Options extends Pick<BudgetOptions, 'dataDir' | 'squads' | 'boardItems' | 'landings' | 'note' | 'changed' | 'post' | 'directoryOf' | 'enforces'> {
  workflows: Pick<ReturnType<typeof createWorkflowServices>, 'proposeToUser' | 'status' | 'withdraw'>;
  index: () => Pick<SessionIndex, 'entries' | 'leads' | 'tree' | 'get' | 'state'>;
  client: () => ReturnType<typeof createOpenCodeClient>;
  results: Pick<ReturnType<typeof createDispatchResultsRuntime>, 'load' | 'pending'>;
}

export const createBudgetServer = ({ workflows, index, client, results, ...options }: Options) => {
  const active = async (sessions: ReadonlySet<string>) => Object.keys(await client().session.active({ signal: AbortSignal.timeout(TIMEOUT_MS) })).filter((id) => sessions.has(id));

  const halt = async (sessions: ReadonlySet<string>) => {
    const openCode = client();
    const running = await openCode.experimental.job.list({ status: 'running' });
    await Promise.all(running.filter(({ sessionID }) => sessions.has(sessionID)).map(({ id, kind }) => openCode.experimental.job.cancel({ id, quiet: true })
      .catch((error: Error) => (kind === 'shell' ? openCode.shell.remove({ id }) : Promise.reject(error)))
      .catch((error: Error) => console.warn(`[budgets] could not stop background job ${id}:`, error.message))));
    await Promise.all((await active(sessions)).map((sessionID) => openCode.session.interrupt({ sessionID })));
  };

  const awaitsResult = async (sessionId: string, owner: string) => {
    await results.load();
    return results.pending().some((entry) => entry.sessionId === sessionId && entry.parentSessionId === owner && !entry.remoteOwner);
  };

  const isUserTurn = async (sessionID: string) => {
    const openCode = client();
    if ((await active(new Set([sessionID]))).length) return readUserTurn(openCode, sessionID);
    const jobs = (await openCode.experimental.job.list({ status: 'running' })).filter((job) => job.sessionID === sessionID);
    for (const { id } of jobs) if (await readUserTurn(openCode, sessionID, id)) return true;
    return false;
  };

  return createBudgetRuntime({
    ...options, awaitsResult, halt, active, isUserTurn,
    approval: { propose: workflows.proposeToUser, status: workflows.status, withdraw: workflows.withdraw },
    sessions: () => index().entries(), leads: () => index().leads(), tree: (id) => index().tree(id), session: (id) => index().get(id),
    ready: () => index().state() === 'ready',
  });
};
