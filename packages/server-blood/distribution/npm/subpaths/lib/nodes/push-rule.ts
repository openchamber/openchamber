import { z } from 'zod';
import { binding } from '../../native.js';
import { hubServerIdOfRequest } from '../upstreams/own-origin.js';
import { turnOfStamp } from './turn-messages.js';
import type * as API from '../../../contracts/lib/nodes/push-rule.js';
export type { Via, ViaPatch, TurnKind, TurnEnd, TurnPushGateOptions, TurnPush } from '../../../contracts/lib/nodes/push-rule.js';

export const MACHINE_PUSH_WAIT_MS = 30000;
export const MAX_TURN_MARKS = 20;
export const TURN_END_EVENT = 'openchamber:node.turn-end';
export const ADMISSION_WAIT_MS = 10000;
export const HUB_PUSH_DEADLINE_MS = 20000;
export const VIA_MESSAGE_HEADER = 'x-openchamber-via-message';
const id = z.string().min(1);
const mark = z.object({
  hub: id, notified: z.enum(['hub', 'machine']).nullish().catch(null),
  turn: z.string().nullish().catch(null), at: z.number().optional().catch(undefined),
});
const source = z.object({ openchamber: z.object({ via: z.record(z.string(), z.unknown()) }) });
const incoming = z.object({ hubTurn: z.object({ messageID: id, turnID: id, receivedAt: z.number(), announcedAt: z.number().optional() }) });
const message = z.object({ id: id.optional(), messageID: id.optional() });
const marks = <T>(metadata: T) => source.safeParse(metadata).data?.openchamber.via ?? {};
const eligible = binding<(via: API.Via | null, turn: string, operation: 'new' | 'ack' | 'remote',
  hub?: string | null) => boolean>('spaces.turnEligible');
const admitPatch = binding<(older: { id: string; at: number }[], key: string, hub: string, now: number,
  limit: number) => API.ViaPatch>('spaces.turnAdmission');
export const viaOf: typeof API.viaOf = (metadata, messageId) => {
  const entry = mark.safeParse(marks(metadata)[messageId]).data;
  return entry ? { hub: entry.hub, messageId, notified: entry.notified ?? null, turn: entry.turn ?? null } : null;
};
export const admissionPatch: typeof API.admissionPatch = (metadata, messageId, hub, now) => {
  const older = Object.entries(marks(metadata)).filter(([key]) => key !== messageId)
    .map(([key, value]) => ({ id: key, at: mark.safeParse(value).data?.at ?? 0 })).sort((a, b) => b.at - a.at);
  return admitPatch(older, messageId, hub, now, MAX_TURN_MARKS);
};
export const deliveryPatch: typeof API.deliveryPatch = (key, notified, turn) =>
  ({ openchamber: { via: { [key]: { notified, turn } } } });
export const deliverOnce: typeof API.deliverOnce = (key, notified, turn) => metadata =>
  eligible(viaOf(metadata, key), turn, 'new') ? deliveryPatch(key, notified, turn) : null;
export const isAcknowledged: typeof API.isAcknowledged = (via, turn) => eligible(via, turn, 'ack');
export const deliverOnRemote: typeof API.deliverOnRemote = async ({ messageId, turnId, hub, read, compareAndSet }) => {
  for (let tries = 3; tries > 0; tries--) {
    const before = await read();
    if (!eligible(viaOf(before, messageId), turnId, 'remote', hub)) return;
    const result = await compareAndSet(before, deliveryPatch(messageId, 'hub', turnId));
    if (!result.conflict) return;
  }
  throw new Error('the mark kept changing');
};
const warn = (logger: API.TurnPushGateOptions['logger'], action: string) => <T>(cause: T) => {
  logger?.warn?.(`[nodes] ${action}: ${cause instanceof Error ? cause.message : 'error'}`);
};
export const pushNow: API.TurnPush = { confirm: async () => true, settled: async () => undefined };
export const createTurnPushGate: typeof API.createTurnPushGate = ({
  whenAdmitted, wait, readLocalVia, markLocal, markNode, readNodeVia, announce, ownServerId, now = Date.now, logger = console,
}) => async (sessionId, key, stamp, kind, replyId) => {
  if (key === null) {
    await Promise.race([whenAdmitted(sessionId), wait(ADMISSION_WAIT_MS)]);
    const turn = turnOfStamp(stamp);
    if (!turn || turn.messageId === null) return pushNow;
    const { messageId, turnId } = turn;
    const read = () => readLocalVia(sessionId, messageId).catch(() => null);
    const via = await read();
    if (!via) return pushNow;
    announce({ sessionId, messageId, turnId, kind, hub: via.hub, replyId, announcedAt: now() });
    await wait(MACHINE_PUSH_WAIT_MS);
    if (isAcknowledged(await read(), turnId)) return null;
    return {
      confirm: async () => true,
      settled: () => markLocal(sessionId, messageId, turnId).catch(warn(logger, 'could not mark a push sent here')),
    };
  }
  if (!key.startsWith('node:')) return pushNow;
  const node = key.slice(5);
  const hub = incoming.safeParse(stamp).data?.hubTurn;
  if (!hub) return null;
  const { receivedAt, announcedAt, messageID, turnID } = hub;
  const start = Math.min(receivedAt, announcedAt ?? receivedAt);
  const valid = () => now() - start <= HUB_PUSH_DEADLINE_MS;
  async function confirm() {
    if (!valid()) return false;
    const via = await readNodeVia(node, sessionId, messageID).catch(() => null);
    return eligible(via, turnID, 'remote', await ownServerId()) && valid();
  }
  if (!await confirm()) return null;
  return {
    confirm, deadlineAt: start + HUB_PUSH_DEADLINE_MS,
    settled: () => markNode(node, sessionId, messageID, turnID)
      .catch(warn(logger, `could not tell machine ${node} that its turn was pushed`)),
  };
};
export const admittedSessionOf: typeof API.admittedSessionOf = (method, path) => {
  if (method.toUpperCase() !== 'POST') return null;
  const key = /^\/api\/session\/([^/]+)\/(?:prompt|command)$/.exec(path)?.[1];
  if (!key) return null;
  try { return decodeURIComponent(key); }
  catch { return null; }
};
export const promptMessageIdOf: typeof API.promptMessageIdOf = body => {
  const data = message.safeParse(body).data;
  return data?.id ?? data?.messageID ?? null;
};
export const createViaRecorder: typeof API.createViaRecorder = ({ writeVia, watchEnqueued, admit, logger = console }) =>
  (req, res, next) => {
    const session = admittedSessionOf(req.method ?? 'GET', req.path);
    const hub = session === null ? null : hubServerIdOfRequest(req);
    if (session === null || hub === null) { next(); return; }
    const header = req.headers[VIA_MESSAGE_HEADER];
    const named = id.safeParse(header).data ?? promptMessageIdOf(req.body);
    const pending = admit(session);
    const watch = named === null ? watchEnqueued(session) : null;
    const cancel = () => { watch?.cancel(); pending.done(); };
    const save = async (messageId: string | null) => {
      if (messageId !== null) await writeVia(session, { hub, messageId })
        .catch(warn(logger, 'could not record who carried a prompt'));
    };
    let finished = false;
    res.on('finish', () => {
      finished = true;
      if (res.statusCode < 200 || res.statusCode >= 300) return cancel();
      const saved = watch ? watch.settle().then(save) : save(named);
      void saved.finally(pending.done);
    });
    res.on('close', () => { if (!finished) cancel(); });
    next();
  };
