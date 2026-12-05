import { z } from 'zod';

import { isString } from '../event-stream/guards.js';
import type { RequestHandler } from '../shared/http-contracts.js';
import { hubServerIdOfRequest } from '../upstreams/own-origin.js';
import { turnMessageOfStamp } from './turn-messages.js';
import type { EnqueueWatch } from './turn-messages.js';

export const MACHINE_PUSH_WAIT_MS = 30_000;

export const MAX_TURN_MARKS = 20;

const markSchema = z.object({
  hub: z.string().min(1),
  notified: z.enum(['hub', 'machine']).nullish().catch(null),
  at: z.number().optional().catch(undefined),
});
const metadataSchema = z.object({
  openchamber: z.object({ via: z.record(z.string(), z.unknown()).nullish().catch(null) }).passthrough().nullish().catch(null),
}).passthrough();

export type Via = {
  hub: string;
  messageId: string;
  notified: 'hub' | 'machine' | null;
};

type MarkPatch = { hub?: string; notified?: 'hub' | 'machine' | null; at?: number } | null;
export type ViaPatch = { openchamber: { via: { [messageId: string]: MarkPatch } } };

const marksOf = <Metadata,>(metadata: Metadata) => {
  const parsed = metadataSchema.safeParse(metadata);
  return (parsed.success ? parsed.data.openchamber?.via : null) ?? {};
};

export const viaOf = <Metadata,>(metadata: Metadata, messageId: string): Via | null => {
  const mark = markSchema.safeParse(marksOf(metadata)[messageId]);
  return mark.success ? { hub: mark.data.hub, messageId, notified: mark.data.notified ?? null } : null;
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

export const deliveryPatch = (messageId: string, notified: 'hub' | 'machine'): ViaPatch => ({ openchamber: { via: { [messageId]: { notified } } } });

export const isUndelivered = <Metadata,>(metadata: Metadata, messageId: string) => viaOf(metadata, messageId)?.notified === null;

export const deliverOnce = (messageId: string, notified: 'hub' | 'machine') => <Metadata,>(current: Metadata): ViaPatch | null => (
  isUndelivered(current, messageId) ? deliveryPatch(messageId, notified) : null
);

const DELIVERY_ATTEMPTS = 3;

export const deliverOnRemote = async <Metadata,>({ messageId, read, compareAndSet }: {
  messageId: string;
  read: () => Promise<Metadata>;
  compareAndSet: (expected: Metadata, patch: ViaPatch) => Promise<{ conflict: boolean }>;
}) => {
  for (let attempt = 0; attempt < DELIVERY_ATTEMPTS; attempt += 1) {
    const current = await read();
    if (!isUndelivered(current, messageId)) return;
    if (!(await compareAndSet(current, deliveryPatch(messageId, 'hub'))).conflict) return;
  }
  throw new Error('the mark kept changing');
};

export type PushDecision = 'send' | 'skip' | 'wait';

export const decideTurnPush = ({ side, via, ownServerId }: { side: 'hub' | 'machine'; via: Via | null; ownServerId: string | null }): PushDecision => {
  if (side === 'hub') return via !== null && ownServerId !== null && via.hub === ownServerId && via.notified === null ? 'send' : 'skip';
  if (via === null) return 'send';
  return via.notified === null ? 'wait' : 'skip';
};

const NODE_KEY_PREFIX = 'node:';

export interface TurnPushGateOptions {
  ownServerId: () => Promise<string | null>;
  readLocalVia: (sessionId: string, messageId: string) => Promise<Via | null>;
  markLocal: (sessionId: string, messageId: string) => Promise<void>;
  readNodeVia: (nodeId: string, sessionId: string, messageId: string) => Promise<Via | null>;
  markNode: (nodeId: string, sessionId: string, messageId: string) => Promise<void>;
  recoverTurnMessage: (sessionId: string, nodeId: string | null) => Promise<string | null>;
  wait: (ms: number) => Promise<void>;
  logger?: { warn?: (message: string) => void };
}

const quiet = (logger: TurnPushGateOptions['logger'], what: string) => <Failure,>(error: Failure) => {
  logger?.warn?.(`[nodes] ${what}: ${error instanceof Error ? error.message : 'error'}`);
};

export function createTurnPushGate({ ownServerId, readLocalVia, markLocal, readNodeVia, markNode, recoverTurnMessage, wait, logger = console }: TurnPushGateOptions) {
  const hubSide = async (nodeId: string, sessionId: string, messageId: string) => {
    let via: Via | null;
    try {
      via = await readNodeVia(nodeId, sessionId, messageId);
    } catch {
      return null;
    }
    if (decideTurnPush({ side: 'hub', via, ownServerId: await ownServerId() }) !== 'send') return null;
    return () => markNode(nodeId, sessionId, messageId).catch(quiet(logger, `could not mark a push for machine ${nodeId}`));
  };

  const machineSide = async (sessionId: string, messageId: string) => {
    const decide = async () => decideTurnPush({ side: 'machine', via: await readLocalVia(sessionId, messageId).catch(() => null), ownServerId: null });
    const first = await decide();
    if (first === 'send') return async () => undefined;
    if (first === 'skip') return null;
    await wait(MACHINE_PUSH_WAIT_MS);
    if (await decide() === 'skip') return null;
    return () => markLocal(sessionId, messageId).catch(quiet(logger, 'could not mark a push sent here'));
  };

  const turnMessageOf = async <Stamp,>(sessionId: string, nodeId: string | null, stamp: Stamp) => {
    const turn = turnMessageOfStamp(stamp);
    return turn.known ? turn.messageId : recoverTurnMessage(sessionId, nodeId).catch(() => null);
  };

  return async <Stamp,>(sessionId: string, remoteKey: string | null, stamp: Stamp) => {
    if (remoteKey !== null && !remoteKey.startsWith(NODE_KEY_PREFIX)) return async () => undefined;
    const nodeId = remoteKey === null ? null : remoteKey.slice(NODE_KEY_PREFIX.length);
    const turnMessageId = await turnMessageOf(sessionId, nodeId, stamp);
    if (nodeId === null) return turnMessageId === null ? async () => undefined : machineSide(sessionId, turnMessageId);
    return turnMessageId === null ? null : hubSide(nodeId, sessionId, turnMessageId);
  };
}

const PROMPT_ROUTE = /^\/api\/session\/([^/]+)\/(?:prompt|command)$/;

export const admittedSessionOf = (method: string, pathname: string) => {
  if (method.toUpperCase() !== 'POST') return null;
  const sessionId = PROMPT_ROUTE.exec(pathname)?.[1];
  return sessionId ? decodeURIComponent(sessionId) : null;
};

export const VIA_MESSAGE_HEADER = 'x-openchamber-via-message';

const messageIdSchema = z.object({ id: z.string().min(1).optional(), messageID: z.string().min(1).optional() }).passthrough();

export const promptMessageIdOf = <Body,>(body: Body) => {
  const parsed = messageIdSchema.safeParse(body);
  return parsed.success ? parsed.data.id ?? parsed.data.messageID ?? null : null;
};

export function createViaRecorder({ writeVia, watchEnqueued, logger = console }: {
  writeVia: (sessionId: string, via: Via) => Promise<void>;
  watchEnqueued: (sessionId: string) => EnqueueWatch;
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
    const watch = named === null ? watchEnqueued(sessionId) : null;
    const record = (messageId: string | null) => {
      if (messageId === null) return;
      writeVia(sessionId, { hub, messageId, notified: null }).catch(quiet(logger, 'could not record who carried a prompt'));
    };
    let finished = false;
    res.on('finish', () => {
      finished = true;
      if (res.statusCode < 200 || res.statusCode >= 300) {
        watch?.cancel();
        return;
      }
      if (watch === null) record(named);
      else void watch.settle().then(record);
    });
    res.on('close', () => { if (!finished) watch?.cancel(); });
    next();
  };
}
