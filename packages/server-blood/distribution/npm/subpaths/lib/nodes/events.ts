import { SERVICE_EVENT_DATA_MAX, SERVICE_EVENT_RATE_MAX, SERVICE_EVENT_TOPIC_MAX } from '@openchamber/sdk';
import { z } from 'zod';
import { upstreamKeyOfNode } from '../../node-session-keys.js';
import { isJsonObject, isString } from '../event-stream/guards.js';
import { UPSTREAM_STALL_TIMEOUT_CONCURRENT_MS } from '../event-stream/upstream-reader.js';
import { createEventRate, SERVICE_EVENT_CHARS_PER_SECOND } from '../guests/event-rate.js';
import { changesNodeSidebar } from '../node-self/sidebar.js';
import { autoReviewUpdateSchema, queueUpdateSchema } from '../spaces/space-events.js';
import { createUpstreamEventSources } from '../upstreams/event-sources.js';
import { createNoticePacer } from '../upstreams/notice-pacer.js';
import { failureCode, shortText } from './errors.js';
import { nodeWaitUpdate, WAITS_UPDATED } from './extension-waits.js';
import { GUEST_ID } from './guests.js';
import { adaptEventPayload, eventDirectoryOf, nodeKeyOf } from './paths.js';
import { TURN_END_EVENT } from './push-rule.js';
import type { JsonValue } from '../../../contracts/lib/event-stream/contracts.js';
import type { NodeRecord } from './registry.js';
import type * as API from '../../../contracts/lib/nodes/events.js';
export type * from '../../../contracts/lib/nodes/events.js';

export const NODE_EVENT_PATH = '/api/event?origin=own';
export const NODE_CONTROL_PATH = '/api/openchamber/events?origin=own';
export const NODE_STATUS_EVENT = 'openchamber:node.status';
export const DISPATCH_OUTBOX_EVENT = 'openchamber:dispatch.outbox';
const terminalsChanged = 'openchamber:terminal-sessions-changed';
const contextChanged = 'openchamber:project-context-changed';
const skipped = 'openchamber:routing.safety-skipped';
const busyExtensions = 4;
const id = z.string().min(1);
const listMutation = z.object({ type: z.enum([
  'created', 'updated', 'deleted', 'renamed', 'moved', 'forked', 'archived', 'unarchived', 'metadata.updated', 'agent.selected', 'model.selected',
  'permissions', 'viewed', 'execution.succeeded', 'execution.interrupted', 'execution.failed', 'usage.updated', 'revert.staged', 'revert.cleared',
  'revert.committed',
].map(name => `session.${name}`)), data: z.object({ sessionID: id }) });
const statusReport = z.object({ properties: z.unknown() });
const settingsChange = z.object({ properties: z.object({ changedKeys: z.array(z.string()) }) });
const contextChange = z.object({ properties: z.object({ projectId: id, nodeId: z.never().optional() }) });
const leadChange = z.object({ properties: z.object({ sessionId: id }) });
const safetySkipped = z.object({ properties: z.object({ sessionId: id, error: z.string() }) });
const turnEnd = z.object({ properties: z.object({
  sessionID: id, messageID: id, turnID: id, kind: z.enum(['ready', 'error']), hub: id, replyID: id.nullish().catch(null), announcedAt: z.number().nullish().catch(null),
}) });
const serviceEvent = z.object({ properties: z.object({ guestId: z.string().regex(GUEST_ID), topic: id.max(SERVICE_EVENT_TOPIC_MAX), data: z.custom<JsonValue>(value => value !== undefined) }) });
const shallow = (value: JsonValue | undefined, levels = 64): boolean =>
  !(value instanceof Object) || levels > 0 && Object.values(value).every(entry => shallow(entry, levels - 1));
const copyOf = <Value,>(value: Value): JsonValue => JSON.parse(JSON.stringify(value));
function keyFor(node: string, directory: string) {
  try { return directory && nodeKeyOf(node, directory); } catch { return ''; }
}

export const createNodeEventSources: typeof API.createNodeEventSources = ({
  host, sessions, hub, broadcastUiEvent, project = (_, payload) => payload, publishedStatus, seedPending = () => undefined, onOutbox = () => undefined,
  onTurnEnd = () => undefined, logger = console, now = Date.now, stallTimeoutMs, stateStallTimeoutMs = UPSTREAM_STALL_TIMEOUT_CONCURRENT_MS,
  setTimer = setInterval, clearTimer = clearInterval,
}) => {
  const { index } = sessions;
  const tell = (type: string, properties: API.NodeUiEvent['properties']) => broadcastUiEvent({ type, properties });
  const announce = (nodeId: string, properties: API.NodeUiEvent['properties']) =>
    hub.injectEvent({ payload: { type: 'openchamber:node-stream', properties: { nodeId, ...properties } }, directory: 'global', nodeId });
  const terminals = createNoticePacer(nodeId => tell(terminalsChanged, { nodeId }));
  const holds = (node: string, session: string) => index.claimedBy(session) === upstreamKeyOfNode(node);
  function allowed(node: string, what: string, session: string, directory: string | null) {
    const code = index.sessionDropCode(upstreamKeyOfNode(node), session, directory);
    if (code !== null) logger.warn?.(`[nodes] dropped ${what} of machine ${node}: ${code}`);
    return code === null;
  }
  const eventCount = createEventRate({ events: busyExtensions * SERVICE_EVENT_RATE_MAX, chars: Infinity }, now);
  const eventChars = createEventRate({ events: Infinity, chars: busyExtensions * SERVICE_EVENT_CHARS_PER_SECOND }, now);
  async function endTurn(node: string, payload: JsonValue) {
    const turn = turnEnd.safeParse(payload).data?.properties;
    if (!turn || !allowed(node, 'a turn end', turn.sessionID, null)) return;
    const { sessionID: sessionId, messageID: messageId, turnID: turnId, kind, replyID: replyId = null, announcedAt = null } = turn;
    try { await onTurnEnd(node, { sessionId, messageId, turnId, kind, hub: turn.hub, replyId, announcedAt }); }
    catch (error) { logger.warn?.(`[nodes] a turn end of machine ${node} was not handled: ${failureCode(error) ?? 'error'}`); }
  }
  function leadChanged(node: string, payload: JsonValue, type: string) {
    const sessionId = leadChange.safeParse(payload).data?.properties.sessionId;
    if (sessionId && holds(node, sessionId)) tell(type, { sessionId });
  }
  const controls = new Map<string | null, (node: string, payload: JsonValue, type: string) => void>([
    ['openchamber:message-queue.updated', (nodeId, payload, type) => {
      const update = queueUpdateSchema.safeParse(payload).data?.properties;
      if (!update || !allowed(nodeId, 'a queue update', update.session.sessionId, update.session.directory)) return;
      const { revision, session } = update;
      tell(type, { revision, nodeId, session: { ...session, items: copyOf(session.items), directory: keyFor(nodeId, session.directory) } });
    }],
    ['openchamber:auto-review.updated', (nodeId, payload, type) => {
      const update = autoReviewUpdateSchema.safeParse(payload).data?.properties;
      const what = 'an auto-review update';
      if (!update || !allowed(nodeId, what, update.originalSessionID, update.directory)) return;
      const { revision, originalSessionID, run } = update;
      if (run && (run.originalSessionID !== originalSessionID || run.directory !== update.directory || !allowed(nodeId, what, run.reviewSessionID, run.directory))) return;
      const directory = keyFor(nodeId, update.directory);
      tell(type, { revision, originalSessionID, directory, run: run && copyOf({ ...run, directory }), nodeId });
    }],
    [WAITS_UPDATED, (node, payload) => {
      const update = nodeWaitUpdate(node, index, payload);
      if (update) broadcastUiEvent(update);
    }],
    [terminalsChanged, node => terminals.note(node)],
    [NODE_STATUS_EVENT, (node, payload) => { host.acceptStatus(node, statusReport.parse(payload).properties); }],
    [DISPATCH_OUTBOX_EVENT, node => onOutbox(node)],
    ['openchamber:worktree-changed', node => host.rereadProjects(node)],
    ['openchamber:guests-changed', nodeId => tell('openchamber:node-guests-changed', { nodeId })],
    ['openchamber:guest-service-event', (nodeId, payload) => {
      const event = eventCount(nodeId, 0) ? serviceEvent.safeParse(payload).data?.properties : undefined;
      if (!event || !shallow(event.data)) return;
      const { length } = JSON.stringify(event.data);
      if (length <= SERVICE_EVENT_DATA_MAX && eventChars(nodeId, length)) tell('openchamber:node-guest-service-event', { nodeId, ...event });
    }],
    [contextChanged, (nodeId, payload, type) => {
      const change = contextChange.safeParse(payload).data;
      if (change) tell(type, { nodeId, projectId: change.properties.projectId });
    }],
    ['openchamber:settings-changed', (node, payload) => {
      if (changesNodeSidebar(settingsChange.safeParse(payload).data?.properties.changedKeys ?? [])) host.rereadProjects(node);
    }],
    [TURN_END_EVENT, (node, payload) => { void endTurn(node, payload); }],
    ['openchamber:lead-overview-changed', leadChanged],
    ['openchamber:lead-brief-changed', leadChanged],
    [skipped, (node, payload, type) => {
      const failed = safetySkipped.safeParse(payload).data?.properties;
      if (failed && holds(node, failed.sessionId)) tell(type, { sessionId: failed.sessionId, error: shortText(failed.error) });
    }],
  ]);

  const seen = new Set<string>();
  const sources = createUpstreamEventSources({
    logTag: '[nodes]', describe: node => `machine ${node}`, eventPath: NODE_EVENT_PATH, statusPath: '/api/sessions/status?origin=own',
    errorCodeOf: failureCode, logger, stallTimeoutMs, stateStallTimeoutMs,
    async request(node, request) {
      const { status: statusCode, headers, body } = await host.request(node, request);
      return { statusCode, headers, body };
    },
    onConnect(node, ready) {
      announce(node, { state: 'connected', wasReady: ready || seen.has(node), timestamp: now() });
      seen.add(node);
    },
    onDisconnect: node => announce(node, { state: 'disconnected', wasReady: true, timestamp: now() }),
    onEvent(nodeId, payload) {
      if (!index.acceptEvent(upstreamKeyOfNode(nodeId), payload)) return;
      const change = listMutation.safeParse(payload).data;
      if (change) sessions.invalidate(nodeId, change.data.sessionID);
      hub.injectEvent({ payload: project(nodeId, adaptEventPayload(nodeId, payload)), directory: keyFor(nodeId, eventDirectoryOf(payload)), nodeId });
    },
    onStatus(nodeId, payload, session, status, startedAt) {
      if (!index.acceptEvent(upstreamKeyOfNode(nodeId), payload) || publishedStatus?.(nodeId, session, status, startedAt)) return;
      hub.injectEvent({ payload, directory: '', nodeId });
    },
    onPending(nodeId, pending, startedAt) {
      const own = Object.entries(pending).filter(([session]) => index.sessionDropCode(upstreamKeyOfNode(nodeId), session) === null);
      if (seedPending(nodeId, Object.fromEntries(own), startedAt) !== false) tell('openchamber:session-statuses-ready', { nodeId });
    },
    control: {
      path: NODE_CONTROL_PATH,
      onConnect(nodeId) {
        host.setControlConnected(nodeId, true);
        tell('openchamber:node-queue-stream', { nodeId, status: 'connected' });
        terminals.note(nodeId);
        onOutbox(nodeId);
      },
      onDisconnect: node => host.setControlConnected(node, false),
      onEvent(node, payload) {
        if (isJsonObject(payload) && isString(payload.type)) controls.get(payload.type)?.(node, payload, payload.type);
      },
    },
  });
  function stop(node: string) {
    if (sources.stop(node)) host.setControlConnected(node, false);
  }
  function wanted(node: NodeRecord) {
    const { reach, route } = host.liveOf(node.id);
    return reach === 'online' && (route !== 'relay' || host.isWanted(node.id));
  }

  const followed = new Set<string>();
  let running: Promise<void> | null = null;
  let again = false;
  let closed = false;
  async function sync() {
    if (host.isBlocked()) return sources.keys().forEach(stop);
    const nodes = await host.known();
    if (closed) return;
    const registered = new Set(nodes.map(node => node.id));
    for (const node of followed) {
      if (registered.has(node)) continue;
      sources.stop(node);
      sessions.forget(node);
      seen.delete(node);
      followed.delete(node);
    }
    for (const node of nodes) {
      followed.add(node.id);
      if (!wanted(node)) stop(node.id);
      else {
        sources.start(node.id);
        host.keepRelayProjectsFresh(node.id);
      }
    }
  }
  async function drain() {
    try {
      do {
        again = false;
        await sync();
      } while (again && !closed);
    } catch (error) { logger.warn?.(`[nodes] could not follow the machines: ${failureCode(error) ?? 'error'}`); }
  }
  function follow() {
    if (running) again = true;
    else running = drain().finally(() => { running = null; });
    return running;
  }
  const reread = (node: string) => announce(node, { state: 'list' });
  const leaveHost = host.onChange((node, listChanged) => {
    if (listChanged) reread(node);
    void follow();
  });
  const leaveHub = hub.subscribeEvent(event => { index.observeHostEvent(event.payload); });
  const timer = setTimer(() => { void follow(); }, 15000);
  timer.unref?.();
  return {
    follow, reread, has: sources.has,
    close() {
      closed = true;
      clearTimer(timer);
      leaveHost();
      leaveHub();
      sources.close();
      terminals.close();
    },
  };
};
