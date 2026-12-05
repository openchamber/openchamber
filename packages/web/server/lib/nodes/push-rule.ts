import { z } from 'zod';

import { isString } from '../event-stream/guards.js';
import type { RequestHandler } from '../shared/http-contracts.js';
import { hubServerIdOfRequest } from '../upstreams/own-origin.js';

export const MACHINE_PUSH_WAIT_MS = 30_000;

const viaSchema = z.object({
  hub: z.string().min(1),
  messageId: z.string().nullish().catch(null),
  notified: z.enum(['hub', 'machine']).nullish().catch(null),
});
const metadataSchema = z.object({ openchamber: z.object({ via: viaSchema.nullish().catch(null) }).passthrough().nullish().catch(null) }).passthrough();

export type Via = {
  hub: string;
  messageId: string | null;
  notified: 'hub' | 'machine' | null;
};

export const viaOf = <Metadata,>(metadata: Metadata): Via | null => {
  const parsed = metadataSchema.safeParse(metadata);
  const via = parsed.success ? parsed.data.openchamber?.via : null;
  return via ? { hub: via.hub, messageId: via.messageId ?? null, notified: via.notified ?? null } : null;
};

export type PushDecision = 'send' | 'skip' | 'wait';

export const decideTurnPush = ({ side, via, ownServerId, turnMessageId }: { side: 'hub' | 'machine'; via: Via | null; ownServerId: string | null; turnMessageId: string | null }): PushDecision => {
  const carried = via !== null && via.messageId !== null && via.messageId === turnMessageId ? via : null;
  if (side === 'hub') return carried !== null && ownServerId !== null && carried.hub === ownServerId && carried.notified === null ? 'send' : 'skip';
  if (carried === null) return 'send';
  return carried.notified === null ? 'wait' : 'skip';
};

const NODE_KEY_PREFIX = 'node:';

export interface TurnPushGateOptions {
  ownServerId: () => Promise<string | null>;
  readLocalVia: (sessionId: string) => Promise<Via | null>;
  markLocal: (sessionId: string, notified: 'machine') => Promise<void>;
  readNodeVia: (nodeId: string, sessionId: string) => Promise<Via | null>;
  markNode: (nodeId: string, sessionId: string, notified: 'hub') => Promise<void>;
  wait: (ms: number) => Promise<void>;
  logger?: { warn?: (message: string) => void };
}

const quiet = (logger: TurnPushGateOptions['logger'], what: string) => <Failure,>(error: Failure) => {
  logger?.warn?.(`[nodes] ${what}: ${error instanceof Error ? error.message : 'error'}`);
};

export function createTurnPushGate({ ownServerId, readLocalVia, markLocal, readNodeVia, markNode, wait, logger = console }: TurnPushGateOptions) {
  const hubSide = async (nodeId: string, sessionId: string, turnMessageId: string | null) => {
    let via: Via | null;
    try {
      via = await readNodeVia(nodeId, sessionId);
    } catch {
      return null;
    }
    if (decideTurnPush({ side: 'hub', via, ownServerId: await ownServerId(), turnMessageId }) !== 'send') return null;
    return () => markNode(nodeId, sessionId, 'hub').catch(quiet(logger, `could not mark a push for machine ${nodeId}`));
  };

  const machineSide = async (sessionId: string, turnMessageId: string | null) => {
    const decide = async () => decideTurnPush({ side: 'machine', via: await readLocalVia(sessionId).catch(() => null), ownServerId: null, turnMessageId });
    const first = await decide();
    if (first === 'send') return async () => undefined;
    if (first === 'skip') return null;
    await wait(MACHINE_PUSH_WAIT_MS);
    if (await decide() !== 'wait') return null;
    return () => markLocal(sessionId, 'machine').catch(quiet(logger, 'could not mark a push sent here'));
  };

  return async (sessionId: string, remoteKey: string | null, turnMessageId: string | null) => {
    if (remoteKey === null) return machineSide(sessionId, turnMessageId);
    if (remoteKey.startsWith(NODE_KEY_PREFIX)) return hubSide(remoteKey.slice(NODE_KEY_PREFIX.length), sessionId, turnMessageId);
    return async () => undefined;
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

export function createViaRecorder({ writeVia, logger = console }: {
  writeVia: (sessionId: string, via: Via) => Promise<void>;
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
    const messageId = isString(header) && header.length > 0 ? header : promptMessageIdOf(req.body);
    res.on('finish', () => {
      if (res.statusCode < 200 || res.statusCode >= 300 || messageId === null) return;
      writeVia(sessionId, { hub, messageId, notified: null }).catch(quiet(logger, 'could not record who carried a prompt'));
    });
    next();
  };
}
