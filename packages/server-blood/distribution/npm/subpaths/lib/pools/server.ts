import { z } from 'zod';
import { machineAgentPort, workflowAgentResults } from '../nodes/workflow-agents.js';
import { isRecord } from '../shared/object-guards.js';
import { unanswered } from '../watch/provider.js';
import { createPoolMailbox, receivePoolKnowledge } from './mailbox.js';
import { storedId } from './names.js';
import { createPoolRuntime } from './runtime.js';
import { workerLink } from './worker-policy.js';
import type * as API from '../../../contracts/lib/pools/server.js';

const text = z.string();
const optional = text.optional();
const waiting = z.object({ state: z.literal('waiting'), waitingOn: z.array(text.trim()).optional() });
const members = z.object({ tasks: z.array(z.object({ key: text, sessionId: optional })) });

export const createPoolServer: typeof API.createPoolServer = (
  dataDir, local, workflows, client, settings, changed, indexed = () => null, events, collect, team,
) => {
  const enabled = async () => (await settings()).agentControlToolEnabled !== false;
  const mailbox = createPoolMailbox(local.postSynthetic, enabled);
  const { shutdown, executeAction, ...pools } = createPoolRuntime({
    dataDir, local, changed, enabled, events, collect, team, machines: machineAgentPort, postSynthetic: local.postSynthetic,
    ownerBusy: async owner => Boolean((await client().session.active({ signal: AbortSignal.timeout(10_000) }))[owner]),
    unanswered: session => unanswered(client(), session, Date.now()),
    usageOf(id, node) {
      const entry = node ? null : indexed(id);
      return entry ? { tokens: entry.tokens, cost: entry.cost, updatedAt: entry.updated } : null;
    },
    async ownerDirectory(sessionID) {
      const owner = await client().session.get({ sessionID });
      const link = owner.metadata?.openchamber;
      if (owner.parentID || (isRecord(link) && link.kind === 'workflow-agent')) throw new Error('Only a primary session can own a squad');
      return owner.location.directory;
    },
  });
  const turns = workflowAgentResults(turn => turn.runId.startsWith('pool_') ? pools.receiveAgentTurn(turn) : workflows.receiveAgentTurn(turn));

  async function checkWaiting(session: string, input: Parameters<typeof executeAction>[1]) {
    const ids = waiting.safeParse(input.squad).data?.waitingOn;
    const remote = mailbox.active(session);
    if (!ids?.length || (remote ? mailbox.coordinating(session) : pools.coordinating(storedId(text.parse(input.squadId)), session))) return;
    const jobs = await local.runningJobs?.(session);
    if (ids.every(id => jobs?.some(job => job.id === id || job.childSessionID === id))) return;
    const id = storedId(text.parse(input.squadId));
    const fence = text.parse(input.poolFence);
    const status = remote ? await mailbox.exchange(session, id, {}, 'squad.status', fence) : pools.workerAction(session, id, 'squad.status', {}, undefined, fence);
    const { tasks } = members.parse(status);
    const bad = ids.find(key => key === 'coordinator' || !tasks.some(task => task.key === key && task.sessionId !== session));
    if (bad) throw new Error(`"${bad}" is neither a teammate's task nor a running background job of this session. Report state:"waiting" with summary and omit waitingOn to wait for a message.`);
  }
  async function bindClaim(session: string, action: string, input: Parameters<typeof executeAction>[1]) {
    const link = workerLink((await client().session.get({ sessionID: session })).metadata);
    if (!link || link.poolFence !== input.poolFence) throw new Error('This squad claim is no longer current');
    if (action === 'squad.message' && input.squadId && storedId(text.parse(input.squadId)) !== link.poolId) {
      input.squad = { ...z.record(text, z.json()).parse(input.squad), peer: input.squadId };
    }
    input.squadId = link.poolId;
  }
  return {
    ...pools, mailbox,
    async recordLocalOutput(id, session, jobId, at) {
      if (mailbox.active(session)) return mailbox.recordOutput(id, session, jobId, at);
      pools.recordOutput(id, session, jobId, at);
    },
    readCaller: sessionID => client().session.get({ sessionID }),
    async executeAction(...args) {
      const [action, input, session] = args;
      if (session && action === 'report.send') await checkWaiting(session, input);
      if (session && input.poolFence && action.startsWith('squad.') && !mailbox.active(session) && (!input.squadId || action === 'squad.message')) {
        await bindClaim(session, action, input);
      }
      if (session && mailbox.active(session) && await enabled()) {
        return mailbox.exchange(session, storedId(text.min(1).parse(input.squadId ?? mailbox.poolOf(session))), z.json().parse(input.squad ?? {}),
          action, optional.parse(input.poolFence), optional.parse(input.poolReportId));
      }
      return executeAction(...args);
    },
    receive: receivePoolKnowledge(turns, pools, machineAgentPort, enabled),
    pendingWorkflowNodes: async () => new Set([...await workflows.pendingWorkflowNodes(), ...pools.nodes()]),
    shutdown() {
      shutdown();
      return workflows.shutdown();
    },
  };
};
