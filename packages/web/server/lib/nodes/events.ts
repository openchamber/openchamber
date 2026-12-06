import { z } from 'zod';

import type { JsonValue, TimeoutMs } from '../event-stream/contracts.js';
import { isJsonObject, isString } from '../event-stream/guards.js';
import type { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import { UPSTREAM_STALL_TIMEOUT_CONCURRENT_MS } from '../event-stream/upstream-reader.js';
import { autoReviewUpdateSchema, queueUpdateSchema } from '../spaces/space-events.js';
import { createUpstreamEventSources } from '../upstreams/event-sources.js';
import type { UpstreamPending } from '../upstreams/event-sources.js';
import { failureCode } from './errors.js';
import type { NodeReach } from './host.js';
import { adaptEventPayload, eventDirectoryOf, nodeKeyOf } from './paths.js';
import { TURN_END_EVENT } from './push-rule.js';
import type { TurnEnd } from './push-rule.js';
import type { NodeRecord, NodeRoute } from './registry.js';
import type { NodeSessions } from './sessions.js';
import { upstreamKeyOfNode } from './sessions.js';
import type { StreamAnswer, StreamRequest } from './transport.js';

export const NODE_EVENT_PATH = '/api/event?origin=own';
export const NODE_CONTROL_PATH = '/api/openchamber/events?origin=own';
const STATUS_PATH = '/api/sessions/status?origin=own';

export const NODE_STATUS_EVENT = 'openchamber:node.status';
export const DISPATCH_OUTBOX_EVENT = 'openchamber:dispatch.outbox';
const QUEUE_UPDATED = 'openchamber:message-queue.updated';
const AUTO_REVIEW_UPDATED = 'openchamber:auto-review.updated';

const SYNC_INTERVAL_MS = 15_000;

const typeOf = (payload: JsonValue) => (isJsonObject(payload) && isString(payload.type) ? payload.type : null);
const statusEventSchema = z.object({ type: z.literal(NODE_STATUS_EVENT), properties: z.unknown() });
const turnEndEventSchema = z.object({
  type: z.literal(TURN_END_EVENT),
  properties: z.object({ sessionID: z.string().min(1), messageID: z.string().min(1), turnID: z.string().min(1), kind: z.enum(['ready', 'error']), hub: z.string().min(1), replyID: z.string().min(1).nullish().catch(null), announcedAt: z.number().nullish().catch(null) }),
});

export interface NodeEventsHost {
  known(): Promise<NodeRecord[]>;
  liveOf(nodeId: string): { reach: NodeReach; route: NodeRoute['kind'] | null };
  isWanted(nodeId: string): boolean;
  request(nodeId: string, request: StreamRequest): Promise<StreamAnswer>;
  setControlConnected(nodeId: string, connected: boolean): void;
  acceptStatus<Status>(nodeId: string, status: Status): boolean;
  onChange(listener: (nodeId: string) => void): () => void;
  isBlocked(): boolean;
}

export interface NodeUiEvent {
  type: string;
  properties: { [key: string]: JsonValue };
}

export function createNodeEventSources({ host, sessions, hub, broadcastUiEvent, project = (_nodeId, payload) => payload, seedPending = () => undefined, onOutbox = () => undefined, onTurnEnd = () => undefined, logger = console, now = Date.now, stallTimeoutMs, stateStallTimeoutMs = UPSTREAM_STALL_TIMEOUT_CONCURRENT_MS, setTimer = setInterval, clearTimer = clearInterval }: {
  host: NodeEventsHost;
  sessions: Pick<NodeSessions, 'index' | 'forget'>;
  hub: Pick<ReturnType<typeof createGlobalMessageStreamHub>, 'injectEvent' | 'subscribeEvent'>;
  broadcastUiEvent: (event: NodeUiEvent) => void;
  project?: (nodeId: string, payload: JsonValue) => JsonValue;
  seedPending?: (nodeId: string, pending: UpstreamPending, readStartedAt: number) => void;
  onOutbox?: (nodeId: string) => void;
  onTurnEnd?: (nodeId: string, turnEnd: TurnEnd) => void | Promise<void>;
  logger?: { warn?: (message: string) => void };
  now?: () => number;
  stallTimeoutMs?: TimeoutMs | undefined;
  stateStallTimeoutMs?: TimeoutMs | undefined;
  setTimer?: (callback: () => void, milliseconds: number) => ReturnType<typeof setInterval>;
  clearTimer?: (timer: ReturnType<typeof setInterval>) => void;
}) {
  const { index } = sessions;
  const keyOf = upstreamKeyOfNode;

  const inject = (nodeId: string, payload: JsonValue, directory: string) => hub.injectEvent({ payload, directory, nodeId });

  const announce = (nodeId: string, state: 'connected' | 'disconnected', wasReady: boolean) => {
    inject(nodeId, { type: 'openchamber:node-stream', properties: { nodeId, state, wasReady, timestamp: now() } }, 'global');
  };

  const directoryKeyOf = (nodeId: string, machinePath: string) => {
    if (!machinePath) return '';
    try {
      return nodeKeyOf(nodeId, machinePath);
    } catch {
      return '';
    }
  };

  const speaksFor = (nodeId: string, what: string, sessionId: string, directory: string | null) => {
    const code = index.sessionDropCode(keyOf(nodeId), sessionId, directory);
    if (code !== null) logger.warn?.(`[nodes] dropped ${what} of machine ${nodeId}: ${code}`);
    return code === null;
  };

  const forwardQueueUpdate = (nodeId: string, payload: JsonValue) => {
    const parsed = queueUpdateSchema.safeParse(payload);
    if (!parsed.success) return;
    const { revision, session } = parsed.data.properties;
    if (!speaksFor(nodeId, 'a queue update', session.sessionId, session.directory)) return;
    const items: JsonValue = JSON.parse(JSON.stringify(session.items));
    broadcastUiEvent({ type: QUEUE_UPDATED, properties: { revision, nodeId, session: { ...session, items, directory: directoryKeyOf(nodeId, session.directory) } } });
  };

  const forwardAutoReviewUpdate = (nodeId: string, payload: JsonValue) => {
    const parsed = autoReviewUpdateSchema.safeParse(payload);
    if (!parsed.success) return;
    const { revision, originalSessionID, directory, run } = parsed.data.properties;
    if (!speaksFor(nodeId, 'an auto-review update', originalSessionID, directory)) return;
    if (run) {
      if (run.originalSessionID !== originalSessionID || run.directory !== directory) return;
      if (!speaksFor(nodeId, 'an auto-review update', run.reviewSessionID, directory)) return;
    }
    const key = directoryKeyOf(nodeId, directory);
    const keyedRun: JsonValue = run ? JSON.parse(JSON.stringify({ ...run, directory: key })) : null;
    broadcastUiEvent({ type: AUTO_REVIEW_UPDATED, properties: { revision, originalSessionID, directory: key, run: keyedRun, nodeId } });
  };

  const forwardTurnEnd = (nodeId: string, payload: JsonValue) => {
    const parsed = turnEndEventSchema.safeParse(payload);
    if (!parsed.success) return;
    const { sessionID, messageID, turnID, kind, hub: hubServerId, replyID, announcedAt } = parsed.data.properties;
    if (!speaksFor(nodeId, 'a turn end', sessionID, null)) return;
    Promise.resolve(onTurnEnd(nodeId, { sessionId: sessionID, messageId: messageID, turnId: turnID, kind, hub: hubServerId, replyId: replyID ?? null, announcedAt: announcedAt ?? null }))
      .catch((error) => logger.warn?.(`[nodes] a turn end of machine ${nodeId} was not handled: ${failureCode(error) ?? 'error'}`));
  };

  const sources = createUpstreamEventSources({
    logTag: '[nodes]',
    describe: (nodeId) => `machine ${nodeId}`,
    request: async (nodeId, request) => {
      const answer = await host.request(nodeId, request);
      return { statusCode: answer.status, headers: answer.headers, body: answer.body };
    },
    eventPath: NODE_EVENT_PATH,
    statusPath: STATUS_PATH,
    errorCodeOf: (error) => failureCode(error),
    logger,
    stallTimeoutMs,
    stateStallTimeoutMs,
    onConnect: (nodeId, wasReady) => announce(nodeId, 'connected', wasReady),
    onDisconnect: (nodeId) => announce(nodeId, 'disconnected', true),
    onEvent(nodeId, payload) {
      if (!index.acceptEvent(keyOf(nodeId), payload)) return;
      inject(nodeId, project(nodeId, adaptEventPayload(nodeId, payload)), directoryKeyOf(nodeId, eventDirectoryOf(payload)));
    },
    onStatus(nodeId, payload) {
      if (index.acceptEvent(keyOf(nodeId), payload)) inject(nodeId, payload, '');
    },
    onPending(nodeId, pending, readStartedAt) {
      seedPending(nodeId, Object.fromEntries(Object.entries(pending).filter(([sessionId]) => index.sessionDropCode(keyOf(nodeId), sessionId) === null)), readStartedAt);
      broadcastUiEvent({ type: 'openchamber:session-statuses-ready', properties: { nodeId } });
    },
    control: {
      path: NODE_CONTROL_PATH,
      onConnect(nodeId) {
        host.setControlConnected(nodeId, true);
        broadcastUiEvent({ type: 'openchamber:node-queue-stream', properties: { nodeId, status: 'connected' } });
        onOutbox(nodeId);
      },
      onDisconnect(nodeId) {
        host.setControlConnected(nodeId, false);
      },
      onEvent(nodeId, payload) {
        const type = typeOf(payload);
        if (type === QUEUE_UPDATED) forwardQueueUpdate(nodeId, payload);
        else if (type === AUTO_REVIEW_UPDATED) forwardAutoReviewUpdate(nodeId, payload);
        else if (type === NODE_STATUS_EVENT) {
          const parsed = statusEventSchema.safeParse(payload);
          if (parsed.success && host.acceptStatus(nodeId, parsed.data.properties)) {
            broadcastUiEvent({ type: 'openchamber:node-status', properties: { nodeId } });
          }
        } else if (type === DISPATCH_OUTBOX_EVENT) onOutbox(nodeId);
        else if (type === TURN_END_EVENT) forwardTurnEnd(nodeId, payload);
      },
    },
  });

  const wantsEvents = (node: NodeRecord) => {
    const live = host.liveOf(node.id);
    if (live.reach !== 'online') return false;
    return live.route !== 'relay' || host.isWanted(node.id);
  };

  const followed = new Set<string>();
  let syncing: Promise<void> | null = null;
  const sync = async () => {
    if (host.isBlocked()) {
      for (const nodeId of sources.keys()) {
        sources.stop(nodeId);
        host.setControlConnected(nodeId, false);
      }
      return;
    }
    const nodes = await host.known();
    const registered = new Set(nodes.map((node) => node.id));
    for (const nodeId of [...followed]) {
      if (registered.has(nodeId)) continue;
      sources.stop(nodeId);
      sessions.forget(nodeId);
      followed.delete(nodeId);
    }
    for (const node of nodes) {
      followed.add(node.id);
      if (wantsEvents(node)) sources.start(node.id);
      else if (sources.stop(node.id)) host.setControlConnected(node.id, false);
    }
  };
  const follow = () => {
    syncing ??= sync()
      .catch((error) => logger.warn?.(`[nodes] could not follow the machines: ${failureCode(error) ?? 'error'}`))
      .finally(() => { syncing = null; });
    return syncing;
  };

  const unsubscribeHost = host.onChange(() => { void follow(); });
  const unsubscribeHostEvents = hub.subscribeEvent((event) => { index.observeHostEvent(event.payload); });
  const timer = setTimer(() => { void follow(); }, SYNC_INTERVAL_MS);
  timer.unref?.();

  return {
    follow,
    has: (nodeId: string) => sources.has(nodeId),
    reread: (nodeId: string) => announce(nodeId, 'connected', true),
    close() {
      clearTimer(timer);
      unsubscribeHost();
      unsubscribeHostEvents();
      sources.close();
    },
  };
}

export type NodeEventSources = ReturnType<typeof createNodeEventSources>;
