import { z } from 'zod';
import { UPSTREAM_STALL_TIMEOUT_CONCURRENT_MS } from '../event-stream/upstream-reader.js';
import { createUpstreamEventSources, readCappedText } from '../upstreams/event-sources.js';
import { createNoticePacer } from '../upstreams/notice-pacer.js';
import { spaceErrorProperty as field } from './errors.js';
import { SPACE_TASK_TITLE_EVENT, SPACE_TASK_TITLE_ROUTE, sanitizeSpaceTaskTitle } from './task-title.js';
import type { JsonValue } from '../event-stream/contracts.js';
import type { createSpaceEventSources as Create } from '../../../contracts/lib/spaces/space-events.js';
export type { SpaceEventSourcesOptions } from '../../../contracts/lib/spaces/space-events.js';
export { RECONNECT_CAP_MS, reconnectDelayAfter } from '../upstreams/event-sources.js';

const queueUpdated = 'openchamber:message-queue.updated';
const reviewUpdated = 'openchamber:auto-review.updated';
const leadOverview = 'openchamber:lead-overview-changed';
const leadBrief = 'openchamber:lead-brief-changed';
const terminals = 'openchamber:terminal-sessions-changed';
const text = z.string().min(1);
const shortText = z.string().transform(value => value.slice(0, 2000)).optional();
export const queueUpdateSchema = z.object({
  type: z.literal(queueUpdated),
  properties: z.object({ revision: z.number(), session: z.object({
    sessionId: z.string(), directory: z.string(), items: z.array(z.unknown()), sendingId: z.string().nullable(),
  }) }),
});
const reviewRun = z.object({
  originalSessionID: text, reviewSessionID: text, directory: text,
  status: z.enum(['running', 'clean', 'disputed', 'limit', 'failed', 'stopped']),
  step: z.enum(['handoff', 'review', 'implement']),
  round: z.number().int().nonnegative(), maxRounds: z.number().int().positive(),
  startedAt: z.number(), updatedAt: z.number(), error: shortText, dispute: shortText,
});
export const autoReviewUpdateSchema = z.object({
  type: z.literal(reviewUpdated),
  properties: z.object({ revision: z.number(), originalSessionID: text, directory: text, run: reviewRun.nullable() }),
});
const located = z.looseObject({ type: z.unknown(), location: z.looseObject({ directory: z.string() }).optional() });
const typed = z.looseObject({ type: z.string() });
const leadChange = z.object({ properties: z.object({ sessionId: text }) });
const proposal = z.object({ properties: z.object({ spaceId: z.string(), title: z.unknown() }) });
const titleAnswer = z.object({ title: z.unknown() });

export const createSpaceEventSources: typeof Create = ({
  requestInside, index, hub, broadcastUiEvent = null, onTaskTitle = null, logger = console, stallTimeoutMs,
  stateStallTimeoutMs = UPSTREAM_STALL_TIMEOUT_CONCURRENT_MS, now = Date.now,
}) => {
  const revisions = new Map<string, number>();
  const notices = createNoticePacer(spaceId => broadcastUiEvent?.({ type: terminals, properties: { spaceId } }));
  const inject = (spaceId: string, payload: JsonValue, directory: string) => hub.injectEvent({ payload, directory, spaceId });
  const dropped = (id: string, what: string, code: string) => logger.warn?.(`[spaces] dropped ${what} of space ${id}: ${code}`);
  const announce = (spaceId: string, status: string, wasReady: boolean) => inject(spaceId,
    { type: 'openchamber:space-stream', properties: { spaceId, status, wasReady, timestamp: now() } }, 'global');
  function speaksFor(id: string, what: string, sessionId: string, directory: string | null = null) {
    const code = index.spaceSessionDropCode(id, sessionId, directory);
    if (code !== null) dropped(id, what, code);
    return code === null;
  }
  function revise(id: string) {
    const revision = (revisions.get(id) ?? 0) + 1;
    revisions.set(id, revision);
    return revision;
  }
  function takeTitle<Title>(id: string, value: Title) {
    const title = sanitizeSpaceTaskTitle(value);
    if (title) onTaskTitle?.(id, title);
  }
  async function seedTitle(id: string, connected: () => boolean) {
    const revision = revise(id);
    try {
      const response = await requestInside(id, { path: SPACE_TASK_TITLE_ROUTE, headers: { accept: 'application/json' }, timeoutMs: 10000 });
      if (response.statusCode !== 200) { response.resume(); return; }
      const answer = titleAnswer.safeParse(JSON.parse(await readCappedText(response, 1024)));
      if (answer.success && connected() && revisions.get(id) === revision) takeTitle(id, answer.data.title);
    } catch (error) {
      logger.warn?.(`[spaces] could not read the task title of space ${id}: ${field(error, 'code') ?? field(error, 'message') ?? error}`);
    }
  }

  const handlers = new Map<string, (spaceId: string, payload: JsonValue) => void>(Object.entries({
    [queueUpdated](spaceId: string, payload: JsonValue) {
      const event = queueUpdateSchema.safeParse(payload).data;
      if (!event) return;
      const { type, properties } = event;
      if (speaksFor(spaceId, 'a queue update', properties.session.sessionId, properties.session.directory)) broadcastUiEvent?.({ type, properties: { ...properties, spaceId } });
    },
    [reviewUpdated](spaceId: string, payload: JsonValue) {
      const event = autoReviewUpdateSchema.safeParse(payload).data;
      if (!event) return;
      const what = 'an auto-review update';
      const { type, properties } = event;
      const { originalSessionID, directory, run } = properties;
      if (!speaksFor(spaceId, what, originalSessionID, directory)) return;
      if (run && (run.originalSessionID !== originalSessionID || run.directory !== directory)) return dropped(spaceId, what, 'run_mismatch');
      if (run && !speaksFor(spaceId, what, run.reviewSessionID, directory)) return;
      broadcastUiEvent?.({ type, properties: { ...properties, spaceId } });
    },
    [terminals]: (spaceId: string) => notices.note(spaceId),
    [SPACE_TASK_TITLE_EVENT](spaceId: string, payload: JsonValue) {
      const change = proposal.safeParse(payload).data?.properties;
      if (!onTaskTitle || change?.spaceId !== spaceId) return;
      revise(spaceId);
      takeTitle(spaceId, change.title);
    },
  }));
  for (const type of [leadOverview, leadBrief] as const) handlers.set(type, (spaceId, payload) => {
    const sessionId = leadChange.safeParse(payload).data?.properties.sessionId;
    const what = type === leadOverview ? 'a lead overview change' : 'a lead brief change';
    if (!sessionId || !speaksFor(spaceId, what, sessionId)) return;
    if (index.claimedBy(sessionId) !== spaceId) return dropped(spaceId, what, 'space_session_unclaimed');
    broadcastUiEvent?.(type === leadOverview ? { type, properties: { sessionId, spaceId } } : { type, properties: { sessionId } });
  });

  const sources = createUpstreamEventSources({
    logTag: '[spaces]', describe: id => `space ${id}`, eventPath: '/api/event', statusPath: '/api/sessions/status',
    logger, stallTimeoutMs, stateStallTimeoutMs,
    async request(id, request) {
      const response = await requestInside(id, request);
      return { statusCode: response.statusCode, headers: response.headers, body: response };
    },
    errorCodeOf(error) {
      const code = field(error, 'code') ?? null;
      return code === null ? null : String(code);
    },
    onConnect: (id, wasReady) => announce(id, 'connected', wasReady),
    onDisconnect: id => announce(id, 'disconnected', true),
    onEvent(id, payload) {
      const event = located.safeParse(payload).data;
      if (event?.type === 'openchamber:space-progress') return dropped(id, 'an event', 'space_progress_from_space');
      if (event && index.acceptSpaceEvent(id, payload)) inject(id, payload, event.location?.directory ?? '');
    },
    onStatus(id, payload) { if (index.acceptSpaceEvent(id, payload)) inject(id, payload, ''); },
    control: broadcastUiEvent && {
      path: '/api/openchamber/events',
      onConnect(spaceId, connected) {
        broadcastUiEvent({ type: 'openchamber:space-queue-stream', properties: { spaceId, status: 'connected' } });
        notices.note(spaceId);
        if (onTaskTitle) void seedTitle(spaceId, connected);
      },
      onEvent(id, payload) {
        const type = typed.safeParse(payload).data?.type;
        if (type !== undefined) handlers.get(type)?.(id, payload);
      },
    },
  });
  const stop = (id: string) => { if (sources.stop(id)) revise(id); };
  let followed = new Set<string>();
  return {
    sync(ids, { paused = new Set() } = {}) {
      const wanted = new Set(ids);
      for (const id of followed) {
        if (!wanted.has(id) || paused.has(id)) stop(id);
        if (!wanted.has(id)) index.forget(id);
      }
      followed = wanted;
      for (const id of wanted) if (!paused.has(id)) sources.start(id);
    },
    has: id => sources.has(id),
    close() {
      for (const id of sources.keys()) stop(id);
      notices.close();
    },
  };
};
