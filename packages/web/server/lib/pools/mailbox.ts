import { z } from 'zod';
import { createMessageId } from '../dispatch-results/message.js';
import type { DispatchOutboxStore } from '../node-self/outbox.js';
import type { WorkflowAgentResults } from '../nodes/result-delivery.js';
import type { MachineAgentPort } from '../workflows/machine-agents.js';
import type { SyntheticMessage } from '../workflows/contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import { areRemoteMachineFilesBlocked } from '../enterprise-mode.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import { knowledgeInput, readWorkerReport } from './contracts.js';
import { storedId } from './names.js';
import { captureArtifacts, capturedArtifacts, discardStagedArtifacts } from './artifacts.js';
import type { createPoolRuntime } from './runtime.js';

const actionName = z.enum(['squad.knowledge', 'squad.message', 'squad.messages', 'squad.status', 'squad.result', 'report.send']);
const address = z.object({ fence: z.string().min(1), directory: z.string().min(1) });
const request = z.discriminatedUnion('kind', [
  address.extend({ kind: z.literal('pool-activity'), activity: z.enum(['active', 'idle', 'job']) }),
  address.extend({ kind: z.literal('pool-output'), jobId: z.string().min(1), at: z.number().int().nonnegative() }),
  address.extend({ kind: z.literal('pool-knowledge'), input: knowledgeInput }),
  address.extend({ kind: z.literal('pool-request'), action: actionName, input: z.json(), captured: capturedArtifacts.optional(), reportId: z.string().max(512).optional() }),
]);
export const reply = z.object({
  id: z.string(), directory: z.string(), page: z.json(), error: z.string().optional(),
  chunk: z.object({ index: z.number().int().nonnegative(), last: z.boolean(), text: z.string().max(120000) }).optional(),
});
export const workerNotice = address.extend({
  peerRequest: z.string().optional(),
  runId: z.string(), agentKey: z.string(), sessionId: z.string(),
  id: z.string().regex(/^msg_[a-zA-Z0-9]{8,64}$/), kind: z.enum(['message', 'knowledge']), text: z.string().max(64000),
});
export function noticeBody({ id, text, kind, runId }: z.infer<typeof workerNotice>): SyntheticMessage {
  return { id, text, description: 'Squad', metadata: { source: 'openchamber-pool', poolId: runId, kind },
    delivery: 'steer', resume: kind === 'message' };
}
export interface Route {
  peerRequests?: string[];
  coordinator?: boolean | undefined;
  runId: string;
  agentKey: string;
  hub: string;
  directory: string;
  requestId?: string | undefined;
}

export function createPoolMailbox(post: (session: string, message: SyntheticMessage) => Promise<void>, enabled: () => Promise<boolean>) {
  const claims = new Map<string, { route: Route; outbox: () => DispatchOutboxStore | null }>();
  type Reply = z.infer<typeof reply>;
  const pending = new Map<string, { hub: string; session: string; chunks: string[]; resolve: (page: Reply | null) => void }>();

  function bind(session: string, route: Route, outbox: () => DispatchOutboxStore | null) {
    const entry = { route, outbox };
    claims.set(session, entry);
    return () => {
      if (claims.get(session) !== entry) return;
      claims.delete(session);
      for (const wait of pending.values()) if (wait.session === session) wait.resolve(null);
    };
  }
  async function notice(hub: string, input: z.infer<typeof workerNotice>) {
    if (!await enabled()) throw new OpenChamberControlError('Squad control is off', 403);
    const route = claims.get(input.sessionId)?.route;
    if (!route || route.hub !== hub || route.runId !== input.runId || route.agentKey !== input.agentKey ||
      route.directory !== input.directory || route.requestId !== input.fence) throw new OpenChamberControlError('No current claim for this squad', 403);
    const outcome = await sendSyntheticWithConflictRecovery(input.id, {
      isCurrent: () => claims.get(input.sessionId)?.route === route,
      send: (messageId) => post(input.sessionId, noticeBody({ ...input, id: messageId })),
      onConflict: (event) => console.warn(formatSyntheticConflictWarning('pools-mailbox', { sessionID: input.sessionId, entityId: input.runId }, event)),
    });
    if (outcome === 'aborted') throw new OpenChamberControlError('No current claim for this squad', 403);
    if (input.peerRequest) (route.peerRequests ??= []).push(input.peerRequest);
  }
  async function exchange(session: string, poolId: string, input: JsonValue, action: string, poolFence?: string, reportId?: string) {
    const claim = claims.get(session);
    if (!claim) throw new Error('No current claim for this squad');
    const peer = claim.route.runId !== poolId;
    if (peer) {
      if (action !== 'squad.message' || !claim.route.coordinator) throw new Error('Members do not message other squads. Tell your coordinator what you need from that squad; if you cannot go on without it, report state:"waiting" with that in the summary.');
      input = { ...z.record(z.string(), z.json()).parse(input), peer: poolId };
    }
    const { hub, runId, agentKey, requestId, directory } = claim.route;
    const store = claim.outbox();
    if (!store) throw new Error('The machine outbox is unavailable');
    if (!requestId || poolFence !== requestId) throw new Error('No current claim for this squad');
    const report = action === 'report.send' ? readWorkerReport(input) : undefined;
    if (report?.artifacts?.length && areRemoteMachineFilesBlocked()) throw new Error('The administrator turned off sending files between machines');
    const captured = report?.artifacts?.length ? captureArtifacts(requestId, report.artifacts) : undefined;
    const outcome = request.parse(action === 'squad.knowledge'
      ? { kind: 'pool-knowledge', fence: requestId, directory, input }
      : { kind: 'pool-request', fence: requestId, directory, action, input, captured, reportId });
    const id = createMessageId(Date.now());
    const response = new Promise<Reply | null>(resolve => pending.set(id, { hub, session, chunks: [], resolve }));
    const timeout = setTimeout(() => pending.get(id)?.resolve(null), 45000);
    try {
      await store.write({
        id, hub, sessionId: session, recipient: { kind: 'workflow-agent', runId, agentKey },
        metadata: { source: 'openchamber-session', sessionID: session, state: 'completed', outcome },
        text: '', description: 'Squad request', wake: false, at: new Date().toISOString(), acked: false,
      });
      const result = await response;
      if (result?.error) throw new Error(result.error);
      if (!result?.page || claims.get(session) !== claim) throw new Error('No current squad answer from the hub. Check the claim and connection.');
      if (report?.artifacts?.length && z.object({ accepted: z.literal(true) }).safeParse(result.page).success) {
        discardStagedArtifacts(requestId, report.artifacts);
      }
      if (peer && claim.route.peerRequests) claim.route.peerRequests = claim.route.peerRequests.filter(id => storedId(id) !== poolId);
      return result.page;
    } finally {
      clearTimeout(timeout);
      pending.delete(id);
      if (action !== 'report.send' && action !== 'squad.message') await store.ack(hub, [id]).catch(() => undefined);
    }
  }
  function answer(hub: string, input: z.infer<typeof reply>) {
    const wait = pending.get(input.id);
    if (wait?.hub !== hub) return;
    if (!input.chunk) return wait.resolve(input);
    const { index, text, last } = input.chunk;
    if (index === 0) wait.chunks = [];
    if (index !== wait.chunks.length || index >= 256) return wait.resolve(null);
    wait.chunks.push(text);
    if (last) wait.resolve({ ...input, page: z.json().parse(JSON.parse(wait.chunks.join(''))) });
  }
  async function notify(runId: string, sessionId: string, update: { kind: 'pool-output'; jobId: string; at: number } | { kind: 'pool-activity'; activity: 'active' | 'idle' | 'job' }) {
    const claim = claims.get(sessionId);
    if (!claim || claim.route.runId !== runId || !claim.route.requestId || !await enabled()) return;
    const { hub, agentKey, directory, requestId: fence } = claim.route;
    const store = claim.outbox();
    if (!store) throw new Error('The machine outbox is unavailable');
    await store.write({
      id: createMessageId(Date.now()), hub, sessionId, recipient: { kind: 'workflow-agent', runId, agentKey },
      metadata: { source: 'openchamber-session', sessionID: sessionId, state: 'completed', outcome: { ...update, directory, fence } },
      text: '', description: 'Squad activity', wake: false, at: new Date().toISOString(), acked: false,
    });
  }
  function observe(session: string, activity: 'active' | 'idle' | 'job') {
    const route = claims.get(session)?.route;
    if (route) return notify(route.runId, session, { kind: 'pool-activity', activity });
  }
  function recordOutput(runId: string, session: string, jobId: string, at: number) {
    return notify(runId, session, { kind: 'pool-output', jobId, at });
  }
  return { bind, exchange, answer, notice, recordOutput, observe, active: (session: string) => claims.has(session),
    coordinating: (session: string) => claims.get(session)?.route.coordinator,
    poolOf: (session: string) => claims.get(session)?.route.runId };
}

export function receivePoolKnowledge(
  fallback: WorkflowAgentResults, pools: ReturnType<typeof createPoolRuntime>,
  machines: () => MachineAgentPort | null, enabled: () => Promise<boolean>,
): WorkflowAgentResults {
  return async (entry, node) => {
    const { recipient } = entry;
    if (recipient.kind !== 'workflow-agent' || !recipient.runId.startsWith('pool_')) return fallback(entry, node);
    const data = request.safeParse(entry.metadata.outcome);
    if (!data.success) return fallback(entry, node);
    const port = machines();
    if (!port || !node.agents) return 'skipped';
    if (data.data.kind === 'pool-activity') {
      if (!await enabled()) return 'skipped';
      pools.observeRemote(recipient.runId, entry.sessionId, data.data.activity, { key: recipient.agentKey, nodeId: node.id, fence: data.data.fence });
      return 'delivered';
    }
    if (data.data.kind === 'pool-output') {
      if (!await enabled()) return 'skipped';
      const { jobId, at, fence } = data.data;
      pools.recordOutput(recipient.runId, entry.sessionId, jobId, at, { key: recipient.agentKey, nodeId: node.id, fence });
      return 'delivered';
    }
    const { input, fence, directory } = data.data;
    const action = data.data.kind === 'pool-request' ? data.data.action : 'squad.knowledge';
    const captured = data.data.kind === 'pool-request' ? data.data.captured : undefined;
    let page: z.infer<typeof reply>['page'] = null;
    let error: string | undefined;
    if (await enabled()) {
      try {
        if (captured && areRemoteMachineFilesBlocked()) throw new Error('The administrator turned off sending files between machines');
        const reportId = data.data.kind === 'pool-request' ? data.data.reportId : undefined;
        const result = await pools.workerAction(entry.sessionId, recipient.runId, action, input, { nodeId: node.id, key: recipient.agentKey, fence, captured, reportId });
        page = z.json().parse(JSON.parse(JSON.stringify(result)));
      } catch (cause) {
        if (cause instanceof Error && !(cause instanceof OpenChamberControlError && cause.statusCode === 403)) error = cause.message;
      }
    }
    const send = (input: z.infer<typeof reply>) => port.call(node.id, { action: 'workflow-agent.pool-reply', input });
    const body = JSON.stringify(page);
    const base = { directory, id: entry.id, page: null };
    if (body.length <= 120000 || action === 'squad.knowledge') await send({ ...base, page, error });
    else if (body.length > 256 * 120000) await send({ ...base, error: 'Squad response too large. Request fewer tasks.' });
    else for (let offset = 0; offset < body.length; offset += 120000) {
      await send({ ...base, chunk: { index: offset / 120000, text: body.slice(offset, offset + 120000), last: offset + 120000 >= body.length } });
    }
    return 'delivered';
  };
}
