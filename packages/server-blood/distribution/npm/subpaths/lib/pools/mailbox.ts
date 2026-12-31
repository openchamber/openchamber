import { z } from 'zod';
import { binding } from '../../native.js';
import { createMessageId } from '../dispatch-results/message.js';
import { areRemoteMachineFilesBlocked } from '../enterprise-mode.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { sendSyntheticWithConflictRecovery, formatSyntheticConflictWarning } from '../opencode/synthetic-conflict.js';
import { knowledgeInput, readWorkerReport } from './contracts.js';
import { capturedArtifacts, captureArtifacts, discardStagedArtifacts } from './artifacts.js';
import type * as API from '../../../contracts/lib/pools/mailbox.js';
export type { Route } from '../../../contracts/lib/pools/mailbox.js';

const address = z.object({ fence: z.string().min(1), directory: z.string().min(1) });
const index = z.number().int().nonnegative();
const json = z.json();
const request = z.discriminatedUnion('kind', [
  address.extend({ kind: z.literal('pool-activity'), activity: z.enum(['active', 'idle', 'job']) }),
  address.extend({ kind: z.literal('pool-output'), jobId: z.string().min(1), at: index }),
  address.extend({ kind: z.literal('pool-knowledge'), input: knowledgeInput }),
  address.extend({
    kind: z.literal('pool-request'), input: json, captured: capturedArtifacts.optional(), reportId: z.string().max(512).optional(),
    action: z.enum(['squad.knowledge', 'squad.message', 'squad.messages', 'squad.status', 'squad.result', 'report.send']),
  }),
]);
export const reply: typeof API.reply = z.object({
  id: z.string(), directory: z.string(), page: json, error: z.string().optional(),
  chunk: z.object({ index, last: z.boolean(), text: z.string().max(120000) }).optional(),
});
export const workerNotice: typeof API.workerNotice = address.extend({
  runId: z.string(), agentKey: z.string(), sessionId: z.string(), id: z.string().regex(/^msg_[a-zA-Z0-9]{8,64}$/),
  kind: z.enum(['message', 'knowledge']), text: z.string().max(64000),
});
type Reply = z.infer<typeof reply>;
type Mailbox = ReturnType<typeof API.createPoolMailbox>;
type Claim = { route: API.Route; outbox: Parameters<Mailbox['bind']>[2] };
type Pending = { hub: string; session: string; chunks: string[]; resolve: (value: Reply | null) => void };
const matches = binding<(route: API.Route | undefined, hub: string, notice: z.infer<typeof workerNotice>) => boolean>('pools.claim');
const append = binding<(chunks: string[], part: NonNullable<Reply['chunk']>) => string | null | undefined>('pools.append');
const parts = binding<(page: Reply['page'], action: string, error?: string) => Omit<Reply, 'directory' | 'id'>[]>('pools.parts');
export const noticeBody: typeof API.noticeBody = binding<typeof API.noticeBody>('pools.notice');
const accepted = z.object({ accepted: z.literal(true) });
const missing = 'No current claim for this squad';
const membersOnly = 'Members do not message other squads. Tell your coordinator what you need from that squad; if you cannot go on without it, report state:"waiting" with that in the summary.';
type Update = { kind: 'pool-output'; jobId: string; at: number } | { kind: 'pool-activity'; activity: 'active' | 'idle' | 'job' };
function checkFiles() {
  if (areRemoteMachineFilesBlocked()) throw new Error('The administrator turned off sending files between machines');
}
function envelope(sessionId: string, route: API.Route, description: string, outcome: z.output<typeof request>) {
  const { hub, runId, agentKey } = route;
  return {
    hub, sessionId, description, id: createMessageId(Date.now()), recipient: { kind: 'workflow-agent' as const, runId, agentKey },
    metadata: { source: 'openchamber-session' as const, sessionID: sessionId, state: 'completed' as const, outcome },
    text: '', wake: false, at: new Date().toISOString(), acked: false,
  };
}
export const createPoolMailbox: typeof API.createPoolMailbox = (post, enabled) => {
  const claims = new Map<string, Claim>();
  const pending = new Map<string, Pending>();
  async function notify(runId: string, session: string, change: Update) {
    const claim = claims.get(session);
    if (claim?.route.runId !== runId || !claim.route.requestId || !await enabled()) return;
    const { directory, requestId: fence } = claim.route;
    const store = claim.outbox();
    if (!store) throw new Error('The machine outbox is unavailable');
    await store.write(envelope(session, claim.route, 'Squad activity', { ...change, directory, fence }));
  }
  return {
    active: session => claims.has(session),
    coordinating: session => claims.get(session)?.route.coordinator,
    poolOf: session => claims.get(session)?.route.runId,
    observe(session, activity) {
      const route = claims.get(session)?.route;
      if (route) return notify(route.runId, session, { kind: 'pool-activity', activity });
    },
    bind(session, route, outbox) {
      const claim = { route, outbox };
      claims.set(session, claim);
      return () => {
        if (claims.get(session) !== claim) return;
        claims.delete(session);
        for (const wait of pending.values()) if (wait.session === session) wait.resolve(null);
      };
    },
    answer(hub, value) {
      const wait = pending.get(value.id);
      if (!wait || wait.hub !== hub) return;
      if (!value.chunk) return wait.resolve(value);
      const body = append(wait.chunks, value.chunk);
      if (body === null) return wait.resolve(null);
      if (body !== undefined) wait.resolve({ ...value, page: json.parse(JSON.parse(body)) });
    },
    async notice(hub, input) {
      if (!await enabled()) throw new OpenChamberControlError('Squad control is off', 403);
      const { sessionId, runId } = input;
      const route = claims.get(sessionId)?.route;
      if (!matches(route, hub, input)) throw new OpenChamberControlError(missing, 403);
      const result = await sendSyntheticWithConflictRecovery(input.id, {
        isCurrent: () => claims.get(sessionId)?.route === route,
        send: id => post(sessionId, noticeBody({ ...input, id })),
        onConflict: event => console.warn(formatSyntheticConflictWarning('pools-mailbox', { sessionID: sessionId, entityId: runId }, event)),
      });
      if (result === 'aborted') throw new OpenChamberControlError(missing, 403);
    },
    recordOutput: (runId, session, jobId, at) => notify(runId, session, { kind: 'pool-output', jobId, at }),
    async exchange(session, pool, input, action, poolFence, reportId) {
      const claim = claims.get(session);
      if (!claim) throw new Error(missing);
      if (claim.route.runId !== pool) {
        if (action !== 'squad.message' || !claim.route.coordinator) throw new Error(membersOnly);
        input = { ...z.record(z.string(), json).parse(input), peer: pool };
      }
      const { hub, requestId: fence, directory } = claim.route;
      const store = claim.outbox();
      if (!store) throw new Error('The machine outbox is unavailable');
      if (!fence || fence !== poolFence) throw new Error(missing);
      const files = action === 'report.send' ? readWorkerReport(input).artifacts : undefined;
      if (files?.length) checkFiles();
      const captured = files?.length ? captureArtifacts(fence, files) : undefined;
      const outcome = request.parse(action === 'squad.knowledge'
        ? { kind: 'pool-knowledge', directory, fence, input }
        : { kind: 'pool-request', directory, fence, input, action, captured, reportId });
      const entry = envelope(session, claim.route, 'Squad request', outcome);
      const { id } = entry;
      const response = new Promise<Reply | null>(resolve => pending.set(id, { session, hub, resolve, chunks: [] }));
      const timer = setTimeout(() => pending.get(id)?.resolve(null), 45000);
      try {
        await store.write(entry);
        const result = await response;
        if (result?.error) throw new Error(result.error);
        if (!result?.page || claim !== claims.get(session)) throw new Error('No current squad answer from the hub. Check the claim and connection.');
        if (files?.length && accepted.safeParse(result.page).success) discardStagedArtifacts(fence, files);
        return result.page;
      } finally {
        clearTimeout(timer);
        pending.delete(id);
        if (action !== 'report.send' && action !== 'squad.message') await store.ack(hub, [id]).catch(() => undefined);
      }
    },
  };
};
export const receivePoolKnowledge: typeof API.receivePoolKnowledge = (fallback, pools, machines, enabled) => async (entry, node) => {
  const { recipient, sessionId, id } = entry;
  if (recipient.kind !== 'workflow-agent' || !recipient.runId.startsWith('pool_')) return fallback(entry, node);
  const data = request.safeParse(entry.metadata.outcome).data;
  if (!data || (data.kind === 'pool-activity' && !pools.observeRemote)) return fallback(entry, node);
  const port = machines();
  if (!port || !node.agents) return 'skipped';
  const { runId, agentKey: key } = recipient;
  const { directory, fence } = data;
  const nodeId = node.id;
  if (data.kind === 'pool-activity') {
    if (!await enabled()) return 'skipped';
    pools.observeRemote?.(runId, sessionId, data.activity, { key, nodeId, fence });
    return 'delivered';
  }
  if (data.kind === 'pool-output') {
    if (!await enabled()) return 'skipped';
    pools.recordOutput(runId, sessionId, data.jobId, data.at, { key, nodeId, fence });
    return 'delivered';
  }
  const query = data.kind === 'pool-request' ? data : undefined;
  const action = query?.action ?? 'squad.knowledge';
  let page: Reply['page'] = null;
  let error;
  if (await enabled()) {
    try {
      if (query?.captured) checkFiles();
      const result = await pools.workerAction(sessionId, runId, action, data.input, {
        nodeId, key, fence, captured: query?.captured, reportId: query?.reportId,
      });
      page = json.parse(JSON.parse(JSON.stringify(result)));
    } catch (cause) {
      if (cause instanceof Error && !(cause instanceof OpenChamberControlError && cause.statusCode === 403)) error = cause.message;
    }
  }
  for (const part of parts(page, action, error)) {
    await port.call(nodeId, { action: 'workflow-agent.pool-reply', input: { directory, id, ...part } });
  }
  return 'delivered';
};
