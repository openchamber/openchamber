import { z } from 'zod';

import { isString } from '../event-stream/guards.js';
import type { RequestHandler } from '../shared/http-contracts.js';
import { hubServerIdOfRequest } from '../upstreams/own-origin.js';
import { turnOfStamp } from './turn-messages.js';
import type { Admission, EnqueueWatch } from './turn-messages.js';

export const MACHINE_PUSH_WAIT_MS = 30_000;

export const MAX_TURN_MARKS = 20;

const markSchema = z.object({
  hub: z.string().min(1),
  notified: z.enum(['hub', 'machine']).nullish().catch(null),
  turn: z.string().nullish().catch(null),
  at: z.number().optional().catch(undefined),
});
const metadataSchema = z.object({
  openchamber: z.object({ via: z.record(z.string(), z.unknown()).nullish().catch(null) }).passthrough().nullish().catch(null),
}).passthrough();
const hubTurnSchema = z.object({ hubTurn: z.object({ messageID: z.string().min(1), turnID: z.string().min(1), receivedAt: z.number(), announcedAt: z.number().optional() }) });

export type Via = {
  hub: string;
  messageId: string;
  notified: 'hub' | 'machine' | null;
  turn: string | null;
};

type MarkPatch = { hub?: string; notified?: 'hub' | 'machine' | null; turn?: string; at?: number } | null;
export type ViaPatch = { openchamber: { via: { [messageId: string]: MarkPatch } } };

const marksOf = <Metadata,>(metadata: Metadata) => {
  const parsed = metadataSchema.safeParse(metadata);
  return (parsed.success ? parsed.data.openchamber?.via : null) ?? {};
};

export const viaOf = <Metadata,>(metadata: Metadata, messageId: string): Via | null => {
  const mark = markSchema.safeParse(marksOf(metadata)[messageId]);
  return mark.success ? { hub: mark.data.hub, messageId, notified: mark.data.notified ?? null, turn: mark.data.turn ?? null } : null;
};

export const admissionPatch = <Metadata,>(metadata: Metadata, messageId: string, hub: string, now: number): ViaPatch => {
  const via: ViaPatch['openchamber']['via'] = {};
  const older = Object.entries(marksOf(metadata))
    .filter(([id]) => id !== messageId)
    .map(([id, mark]) => ({ id, at: markSchema.safeParse(mark).data?.at ?? 0 }))
    .sort((left, right) => right.at - left.at);
  for (const { id } of older.slice(MAX_TURN_MARKS - 1)) via[id] = null;
  via[messageId] = { hub, notified: null, at: now };
  return { openchamber: { via } };
};

export const deliveryPatch = (messageId: string, notified: 'hub' | 'machine', turnId: string): ViaPatch => ({ openchamber: { via: { [messageId]: { notified, turn: turnId } } } });

export const deliverOnce = (messageId: string, notified: 'hub' | 'machine', turnId: string) => <Metadata,>(current: Metadata): ViaPatch | null => {
  const via = viaOf(current, messageId);
  return via !== null && via.turn !== turnId ? deliveryPatch(messageId, notified, turnId) : null;
};

export const isAcknowledged = (via: Via | null, turnId: string) => via !== null && via.notified === 'hub' && via.turn === turnId;

const DELIVERY_ATTEMPTS = 3;

export const deliverOnRemote = async <Metadata,>({ messageId, turnId, hub, read, compareAndSet }: {
  messageId: string;
  turnId: string;
  hub: string;
  read: () => Promise<Metadata>;
  compareAndSet: (expected: Metadata, patch: ViaPatch) => Promise<{ conflict: boolean }>;
}) => {
  for (let attempt = 0; attempt < DELIVERY_ATTEMPTS; attempt += 1) {
    const current = await read();
    const via = viaOf(current, messageId);
    if (via === null || via.hub !== hub || via.turn === turnId) return;
    if (!(await compareAndSet(current, deliveryPatch(messageId, 'hub', turnId))).conflict) return;
  }
  throw new Error('the mark kept changing');
};

export type TurnKind = 'ready' | 'error';

export interface TurnEnd {
  sessionId: string;
  messageId: string;
  turnId: string;
  kind: TurnKind;
  hub: string;
  replyId: string | null;
  announcedAt: number | null;
}

export const TURN_END_EVENT = 'openchamber:node.turn-end';
export const ADMISSION_WAIT_MS = 10_000;
export const HUB_PUSH_DEADLINE_MS = 20_000;

const NODE_KEY_PREFIX = 'node:';

export interface TurnPushGateOptions {
  ownServerId: () => Promise<string | null>;
  readLocalVia: (sessionId: string, messageId: string) => Promise<Via | null>;
  markLocal: (sessionId: string, messageId: string, turnId: string) => Promise<void>;
  readNodeVia: (nodeId: string, sessionId: string, messageId: string) => Promise<Via | null>;
  markNode: (nodeId: string, sessionId: string, messageId: string, turnId: string) => Promise<void>;
  whenAdmitted: (sessionId: string) => Promise<void>;
  announce: (turnEnd: TurnEnd) => void;
  wait: (ms: number) => Promise<void>;
  now?: () => number;
  logger?: { warn?: (message: string) => void };
}

const quiet = (logger: TurnPushGateOptions['logger'], what: string) => <Failure,>(error: Failure) => {
  logger?.warn?.(`[nodes] ${what}: ${error instanceof Error ? error.message : 'error'}`);
};

export interface TurnPush {
  confirm(): Promise<boolean>;
  settled(): Promise<void>;
  deadlineAt?: number;
}

export const pushNow: TurnPush = { confirm: async () => true, settled: async () => undefined };

export function createTurnPushGate({ ownServerId, readLocalVia, markLocal, readNodeVia, markNode, whenAdmitted, announce, wait, now = Date.now, logger = console }: TurnPushGateOptions) {
  const ownTurn = async <Stamp,>(sessionId: string, stamp: Stamp, kind: TurnKind, replyId: string | null): Promise<TurnPush | null> => {
    await Promise.race([whenAdmitted(sessionId), wait(ADMISSION_WAIT_MS)]);
    const turn = turnOfStamp(stamp);
    if (turn === null || turn.messageId === null) return pushNow;
    const { messageId, turnId } = turn;
    const via = await readLocalVia(sessionId, messageId).catch(() => null);
    if (via === null) return pushNow;
    announce({ sessionId, messageId, turnId, kind, hub: via.hub, replyId, announcedAt: now() });
    await wait(MACHINE_PUSH_WAIT_MS);
    if (isAcknowledged(await readLocalVia(sessionId, messageId).catch(() => null), turnId)) return null;
    return { confirm: async () => true, settled: () => markLocal(sessionId, messageId, turnId).catch(quiet(logger, 'could not mark a push sent here')) };
  };

  const hubTurn = async <Stamp,>(nodeId: string, sessionId: string, stamp: Stamp): Promise<TurnPush | null> => {
    const parsed = hubTurnSchema.safeParse(stamp);
    if (!parsed.success) return null;
    const { messageID, turnID, receivedAt, announcedAt } = parsed.data.hubTurn;
    const startedAt = Math.min(receivedAt, announcedAt ?? receivedAt);
    const inTime = () => now() - startedAt <= HUB_PUSH_DEADLINE_MS;
    const eligible = async () => {
      if (!inTime()) return false;
      const via = await readNodeVia(nodeId, sessionId, messageID).catch(() => null);
      const own = await ownServerId();
      return via !== null && own !== null && via.hub === own && via.turn !== turnID && inTime();
    };
    if (!await eligible()) return null;
    return { confirm: eligible, deadlineAt: startedAt + HUB_PUSH_DEADLINE_MS, settled: () => markNode(nodeId, sessionId, messageID, turnID).catch(quiet(logger, `could not tell machine ${nodeId} that its turn was pushed`)) };
  };

  return async <Stamp,>(sessionId: string, remoteKey: string | null, stamp: Stamp, kind: TurnKind, replyId: string | null): Promise<TurnPush | null> => {
    if (remoteKey === null) return ownTurn(sessionId, stamp, kind, replyId);
    if (remoteKey.startsWith(NODE_KEY_PREFIX)) return hubTurn(remoteKey.slice(NODE_KEY_PREFIX.length), sessionId, stamp);
    return pushNow;
  };
}

const PROMPT_ROUTE = /^\/api\/session\/([^/]+)\/(?:prompt|command)$/;

export const admittedSessionOf = (method: string, pathname: string) => {
  if (method.toUpperCase() !== 'POST') return null;
  const sessionId = PROMPT_ROUTE.exec(pathname)?.[1];
  if (!sessionId) return null;
  try {
    return decodeURIComponent(sessionId);
  } catch {
    return null;
  }
};

export const VIA_MESSAGE_HEADER = 'x-openchamber-via-message';

const messageIdSchema = z.object({ id: z.string().min(1).optional(), messageID: z.string().min(1).optional() }).passthrough();

export const promptMessageIdOf = <Body,>(body: Body) => {
  const parsed = messageIdSchema.safeParse(body);
  return parsed.success ? parsed.data.id ?? parsed.data.messageID ?? null : null;
};

export function createViaRecorder({ writeVia, watchEnqueued, admit, logger = console }: {
  writeVia: (sessionId: string, via: { hub: string; messageId: string }) => Promise<void>;
  watchEnqueued: (sessionId: string) => EnqueueWatch;
  admit: (sessionId: string) => Admission;
  logger?: { warn?: (message: string) => void };
}): RequestHandler {
  return (req, res, next) => {
    const sessionId = admittedSessionOf(req.method ?? 'GET', req.path);
    const hub = sessionId === null ? null : hubServerIdOfRequest(req);
    if (sessionId === null || hub === null) {
      next();
      return;
    }
    const header = req.headers[VIA_MESSAGE_HEADER];
    const named = isString(header) && header.length > 0 ? header : promptMessageIdOf(req.body);
    const admission = admit(sessionId);
    const watch = named === null ? watchEnqueued(sessionId) : null;
    const record = async (messageId: string | null) => {
      if (messageId !== null) await writeVia(sessionId, { hub, messageId }).catch(quiet(logger, 'could not record who carried a prompt'));
    };
    let finished = false;
    res.on('finish', () => {
      finished = true;
      if (res.statusCode < 200 || res.statusCode >= 300) {
        watch?.cancel();
        admission.done();
        return;
      }
      const recorded = watch === null ? record(named) : watch.settle().then(record);
      void recorded.finally(admission.done);
    });
    res.on('close', () => {
      if (finished) return;
      watch?.cancel();
      admission.done();
    });
    next();
  };
}
