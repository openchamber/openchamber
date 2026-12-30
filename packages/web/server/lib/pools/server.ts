import { z } from 'zod';
import type { GlobalMessageStreamHub } from '../event-stream/global-hub.js';
import { machineAgentPort, workflowAgentResults } from '../nodes/workflow-agents.js';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { IndexedSession } from '../session-index/index.js';
import type { SettingsDocument } from '../settings/settings-helpers.js';
import { isRecord } from '../shared/object-guards.js';
import type { createWorkflowAgentSessions } from '../workflows/agent-session.js';
import type { createWorkflowServices } from '../workflows/services.js';
import { createPoolRuntime } from './runtime.js';
import { createPoolMailbox, receivePoolKnowledge } from './mailbox.js';
import { storedId } from './names.js';
import { workerLink } from './worker-policy.js';
import { unanswered } from '../watch/provider.js';

export function createPoolServer(
  dataDir: string,
  local: ReturnType<typeof createWorkflowAgentSessions>,
  workflows: ReturnType<typeof createWorkflowServices>,
  client: () => SessionClient,
  settings: () => Promise<SettingsDocument>,
  changed: Parameters<typeof createPoolRuntime>[0]['changed'],
  indexed: (sessionId: string) => Pick<IndexedSession, 'tokens' | 'cost' | 'updated'> | null | undefined = () => null,
  events?: Pick<GlobalMessageStreamHub, 'subscribeEvent'>,
  collect?: Parameters<typeof createPoolRuntime>[0]['collect'],
  team?: Parameters<typeof createPoolRuntime>[0]['team'],
) {
  const enabled = async () => (await settings()).agentControlToolEnabled !== false;
  const mailbox = createPoolMailbox(local.postSynthetic, enabled);
  const pools = createPoolRuntime({
    ownerBusy: async owner => Boolean((await client().session.active({ signal: AbortSignal.timeout(10_000) }))[owner]),
    unanswered: session => unanswered(client(), session, Date.now()),
    dataDir, local, machines: machineAgentPort, postSynthetic: local.postSynthetic, changed, enabled, events, collect, team,
    usageOf: (id, nodeId) => {
      const entry = nodeId ? null : indexed(id);
      return entry ? { tokens: entry.tokens, cost: entry.cost, updatedAt: entry.updated } : null;
    },
    ownerDirectory: async (sessionID) => {
      const owner = await client().session.get({ sessionID });
      const link = owner.metadata?.openchamber;
      if (owner.parentID || (isRecord(link) && link.kind === 'workflow-agent')) throw new Error('Only a primary session can own a squad');
      return owner.location.directory;
    },
  });
  const turns = workflowAgentResults(turn => turn.runId.startsWith('pool_')
    ? pools.receiveAgentTurn(turn) : workflows.receiveAgentTurn(turn));
  return {
    ...pools, mailbox,
    async recordLocalOutput(id: string, session: string, jobId: string, at: number) {
      if (mailbox.active(session)) return mailbox.recordOutput(id, session, jobId, at);
      pools.recordOutput(id, session, jobId, at);
    },
    readCaller: (sessionID: string) => client().session.get({ sessionID }),
    async executeAction(...args: Parameters<typeof pools.executeAction>) {
      const [action, input, session] = args;
      if (session && action === 'report.send') {
        const wait = z.object({ state: z.literal('waiting'), waitingOn: z.array(z.string().trim()).optional() }).safeParse(input.squad);
        if (wait.success && !(mailbox.active(session) ? mailbox.coordinating(session) : pools.coordinating(storedId(z.string().parse(input.squadId)), session))) {
          const jobs = await local.runningJobs(session);
          if (!jobs) throw new Error('Cannot check background jobs right now. Retry the report.');
          if (!jobs.length || wait.data.waitingOn?.some(id => !jobs.some(job => job.id === id || job.childSessionID === id))) {
            throw new Error('waitingOn must name a running background job of this session (job ID or child session ID). For a helper use needs-decision with help:{task,title,reason}.');
          }
        }
      }
      if (session && input.poolFence && action.startsWith('squad.') && !mailbox.active(session) && !input.squadId) {
        const link = workerLink((await client().session.get({ sessionID: session })).metadata);
        if (!link || link.poolFence !== input.poolFence) throw new Error('This squad claim is no longer current');
        input.squadId = link.poolId;
      }
      if (session && mailbox.active(session) && await enabled()) {
        return mailbox.exchange(session, storedId(z.string().min(1).parse(input.squadId ?? mailbox.poolOf(session))), z.json().parse(input.squad ?? {}),
          action, z.string().optional().parse(input.poolFence), z.string().optional().parse(input.poolReportId));
      }
      return pools.executeAction(...args);
    },
    receive: receivePoolKnowledge(turns, pools, machineAgentPort, enabled),
    pendingWorkflowNodes: async () => new Set([...await workflows.pendingWorkflowNodes(), ...pools.nodes()]),
    shutdown() {
      pools.shutdown();
      return workflows.shutdown();
    },
  };
}
