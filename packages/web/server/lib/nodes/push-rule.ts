import { z } from 'zod';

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

export const decideTurnPush = ({ side, via, ownServerId }: { side: 'hub' | 'machine'; via: Via | null; ownServerId: string | null }): PushDecision => {
  if (side === 'hub') return via !== null && ownServerId !== null && via.hub === ownServerId && via.notified === null ? 'send' : 'skip';
  if (via === null) return 'send';
  return via.notified === null ? 'wait' : 'skip';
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
  const hubSide = async (nodeId: string, sessionId: string) => {
    let via: Via | null;
    try {
      via = await readNodeVia(nodeId, sessionId);
    } catch {
      return null;
    }
    if (decideTurnPush({ side: 'hub', via, ownServerId: await ownServerId() }) !== 'send') return null;
    return () => markNode(nodeId, sessionId, 'hub').catch(quiet(logger, `could not mark a push for machine ${nodeId}`));
  };

  const machineSide = async (sessionId: string) => {
    const read = () => readLocalVia(sessionId).catch(() => null);
    const first = decideTurnPush({ side: 'machine', via: await read(), ownServerId: null });
    if (first === 'send') return async () => undefined;
    if (first === 'skip') return null;
    await wait(MACHINE_PUSH_WAIT_MS);
    if (decideTurnPush({ side: 'machine', via: await read(), ownServerId: null }) !== 'wait') return null;
    return () => markLocal(sessionId, 'machine').catch(quiet(logger, 'could not mark a push sent here'));
  };

  return async (sessionId: string, remoteKey: string | null) => {
    if (remoteKey === null) return machineSide(sessionId);
    if (remoteKey.startsWith(NODE_KEY_PREFIX)) return hubSide(remoteKey.slice(NODE_KEY_PREFIX.length), sessionId);
    return async () => undefined;
  };
}

const ADMISSION_ROUTES = Object.freeze([
  /^\/api\/session\/([^/]+)\/(?:prompt|command)$/,
  /^\/api\/message-queue\/sessions\/([^/]+)\/items$/,
]);

export const admittedSessionOf = (method: string, pathname: string) => {
  if (method.toUpperCase() !== 'POST') return null;
  for (const route of ADMISSION_ROUTES) {
    const sessionId = route.exec(pathname)?.[1];
    if (sessionId) return decodeURIComponent(sessionId);
  }
  return null;
};

const messageIdSchema = z.object({ messageID: z.string().min(1).optional(), messageId: z.string().min(1).optional() }).passthrough();

export function createViaRecorder({ writeVia, readVia, logger = console }: {
  writeVia: (sessionId: string, via: Via | null) => Promise<void>;
  readVia: (sessionId: string) => Promise<Via | null>;
  logger?: { warn?: (message: string) => void };
}): RequestHandler {
  return (req, res, next) => {
    const sessionId = admittedSessionOf(req.method ?? 'GET', req.path);
    if (sessionId === null) {
      next();
      return;
    }
    const hub = hubServerIdOfRequest(req);
    res.on('finish', () => {
      if (res.statusCode < 200 || res.statusCode >= 300) return;
      const body = messageIdSchema.safeParse(req.body);
      const messageId = body.success ? body.data.messageID ?? body.data.messageId ?? null : null;
      const record = hub
        ? writeVia(sessionId, { hub, messageId, notified: null })
        : readVia(sessionId).then((via) => (via === null ? undefined : writeVia(sessionId, null)));
      record.catch(quiet(logger, 'could not record who carried a prompt'));
    });
    next();
  };
}
