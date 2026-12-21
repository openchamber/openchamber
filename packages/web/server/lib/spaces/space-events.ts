
import { z } from 'zod';

import { UPSTREAM_STALL_TIMEOUT_CONCURRENT_MS } from '../event-stream/upstream-reader.js';
import { createUpstreamEventSources, readCappedText } from '../upstreams/event-sources.js';
import { createNoticePacer } from '../upstreams/notice-pacer.js';
import { SPACE_TASK_TITLE_EVENT, SPACE_TASK_TITLE_ROUTE, sanitizeSpaceTaskTitle } from './task-title.js';
import { spaceErrorProperty } from './errors.js';
import type { createSpaceDispatcher } from './dispatcher.js';
import type { createSpaceSessionIndex } from './space-sessions.js';
import type { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { JsonValue, TimeoutMs } from '../event-stream/contracts.js';

export { RECONNECT_CAP_MS, reconnectDelayAfter } from '../upstreams/event-sources.js';

type RequestInside = ReturnType<typeof createSpaceDispatcher>['requestInside'];
type WithSpace<Event extends { properties: object }> = Omit<Event, 'properties'> & { properties: Event['properties'] & { spaceId: string } };
type UiEvent =
  | { type: 'openchamber:space-queue-stream'; properties: { spaceId: string; status: 'connected' } }
  | { type: typeof LEAD_OVERVIEW_CHANGED; properties: { sessionId: string; spaceId: string } }
  | { type: typeof LEAD_BRIEF_CHANGED; properties: { sessionId: string } }
  | { type: typeof TERMINAL_SESSIONS_CHANGED; properties: { spaceId: string } }
  | WithSpace<z.infer<typeof queueUpdateSchema>>
  | WithSpace<z.infer<typeof autoReviewUpdateSchema>>;

export interface SpaceEventSourcesOptions {
  requestInside: RequestInside;
  index: Pick<ReturnType<typeof createSpaceSessionIndex>, 'acceptSpaceEvent' | 'spaceSessionDropCode' | 'claimedBy' | 'forget'>;
  hub: Pick<ReturnType<typeof createGlobalMessageStreamHub>, 'injectEvent'>;
  broadcastUiEvent?: ((event: UiEvent) => void) | null;
  onTaskTitle?: ((spaceId: string, title: string) => void) | null;
  logger?: { warn?: (message: string) => void };
  stallTimeoutMs?: TimeoutMs;
  stateStallTimeoutMs?: TimeoutMs;
  now?: () => number;
}

const payloadType = (value: unknown): value is { type?: unknown } => value != null;
const errorSummary = <Cause>(error: Cause) => spaceErrorProperty(error, 'code') ?? spaceErrorProperty(error, 'message') ?? error;

const EVENT_PATH = '/api/event';
const CONTROL_PATH = '/api/openchamber/events';
const STATUS_PATH = '/api/sessions/status';
const QUEUE_UPDATED = 'openchamber:message-queue.updated';
const AUTO_REVIEW_UPDATED = 'openchamber:auto-review.updated';
const LEAD_OVERVIEW_CHANGED = 'openchamber:lead-overview-changed';
const LEAD_BRIEF_CHANGED = 'openchamber:lead-brief-changed';
const TERMINAL_SESSIONS_CHANGED = 'openchamber:terminal-sessions-changed';
const SPACE_PROGRESS = 'openchamber:space-progress';
const SPACE_STATE_STALL_TIMEOUT_MS = UPSTREAM_STALL_TIMEOUT_CONCURRENT_MS;
const STATUS_TIMEOUT_MS = 10_000;

const eventPayloadSchema = z.object({ location: z.object({ directory: z.string() }).passthrough().optional() }).passthrough();
const leadChangeEventSchema = z.object({ properties: z.object({ sessionId: z.string().min(1) }) });
export const queueUpdateSchema = z.object({
  type: z.literal(QUEUE_UPDATED),
  properties: z.object({
    revision: z.number(),
    session: z.object({
      sessionId: z.string(),
      directory: z.string(),
      items: z.array(z.unknown()),
      sendingId: z.string().nullable(),
    }),
  }),
});
const autoReviewRunSchema = z.object({
  originalSessionID: z.string().min(1),
  reviewSessionID: z.string().min(1),
  directory: z.string().min(1),
  status: z.enum(['running', 'clean', 'disputed', 'limit', 'failed', 'stopped']),
  step: z.enum(['handoff', 'review', 'implement']),
  round: z.number().int().nonnegative(),
  maxRounds: z.number().int().positive(),
  startedAt: z.number(),
  updatedAt: z.number(),
  error: z.string().transform((error) => error.slice(0, 2_000)).optional(),
  dispute: z.string().transform((dispute) => dispute.slice(0, 2_000)).optional(),
});
export const autoReviewUpdateSchema = z.object({
  type: z.literal(AUTO_REVIEW_UPDATED),
  properties: z.object({
    revision: z.number(),
    originalSessionID: z.string().min(1),
    directory: z.string().min(1),
    run: autoReviewRunSchema.nullable(),
  }),
});

export function createSpaceEventSources({ requestInside, index, hub, broadcastUiEvent = null, onTaskTitle = null, logger = console, stallTimeoutMs, stateStallTimeoutMs = SPACE_STATE_STALL_TIMEOUT_MS, now = Date.now }: SpaceEventSourcesOptions) {
  const titleRevisions = new Map<string, number>();
  const titleProposalSchema = z.object({ properties: z.object({ spaceId: z.string(), title: z.unknown() }) });
  const takeTaskTitle = <Title>(spaceId: string, title: Title) => {
    const clean = sanitizeSpaceTaskTitle(title);
    if (clean) onTaskTitle?.(spaceId, clean);
  };
  const bumpTitle = (spaceId: string) => {
    const revision = (titleRevisions.get(spaceId) ?? 0) + 1;
    titleRevisions.set(spaceId, revision);
    return revision;
  };
  const seedTaskTitle = async (spaceId: string, isCurrent: () => boolean) => {
    const response = await requestInside(spaceId, { path: SPACE_TASK_TITLE_ROUTE, headers: { accept: 'application/json' }, timeoutMs: STATUS_TIMEOUT_MS });
    if (response.statusCode !== 200) { response.resume(); return; }
    const body = z.object({ title: z.unknown() }).safeParse(JSON.parse(await readCappedText(response, 1024)));
    if (body.success && isCurrent()) takeTaskTitle(spaceId, body.data.title);
  };

  const inject = (spaceId: string, payload: JsonValue, directory: string) => hub.injectEvent({ payload, directory, spaceId });
  const terminalNotices = createNoticePacer((spaceId) => broadcastUiEvent?.({ type: TERMINAL_SESSIONS_CHANGED, properties: { spaceId } }));

  const announce = (spaceId: string, status: 'connected' | 'disconnected', wasReady: boolean) => {
    inject(spaceId, { type: 'openchamber:space-stream', properties: { spaceId, status, wasReady, timestamp: now() } }, 'global');
  };

  const speaksFor = (spaceId: string, what: string, sessionId: string, directory: string | null = null) => {
    const code = index.spaceSessionDropCode(spaceId, sessionId, directory);
    if (code !== null) logger.warn?.(`[spaces] dropped ${what} of space ${spaceId}: ${code}`);
    return code === null;
  };

  const forwardQueueUpdate = <Payload>(spaceId: string, payload: Payload) => {
    const parsed = queueUpdateSchema.safeParse(payload);
    if (!parsed.success) return;
    const { revision, session } = parsed.data.properties;
    if (!speaksFor(spaceId, 'a queue update', session.sessionId, session.directory)) return;
    broadcastUiEvent?.({ type: QUEUE_UPDATED, properties: { revision, session, spaceId } });
  };

  const forwardAutoReviewUpdate = <Payload>(spaceId: string, payload: Payload) => {
    const parsed = autoReviewUpdateSchema.safeParse(payload);
    if (!parsed.success) return;
    const { revision, originalSessionID, directory, run } = parsed.data.properties;
    if (!speaksFor(spaceId, 'an auto-review update', originalSessionID, directory)) return;
    if (run) {
      if (run.originalSessionID !== originalSessionID || run.directory !== directory) {
        logger.warn?.(`[spaces] dropped an auto-review update of space ${spaceId}: run_mismatch`);
        return;
      }
      if (!speaksFor(spaceId, 'an auto-review update', run.reviewSessionID, directory)) return;
    }
    broadcastUiEvent?.({ type: AUTO_REVIEW_UPDATED, properties: { revision, originalSessionID, directory, run, spaceId } });
  };

  const sources = createUpstreamEventSources({
    logTag: '[spaces]',
    describe: (spaceId) => `space ${spaceId}`,
    request: async (spaceId, request) => {
      const response = await requestInside(spaceId, request);
      return { statusCode: response.statusCode, headers: response.headers, body: response };
    },
    eventPath: EVENT_PATH,
    statusPath: STATUS_PATH,
    errorCodeOf: (error) => {
      const code = spaceErrorProperty(error, 'code');
      return code === undefined || code === null ? null : String(code);
    },
    logger,
    stallTimeoutMs,
    stateStallTimeoutMs,
    onConnect: (spaceId, wasReady) => announce(spaceId, 'connected', wasReady),
    onDisconnect: (spaceId) => announce(spaceId, 'disconnected', true),
    onEvent(spaceId, payload) {
      const parsed = eventPayloadSchema.safeParse(payload);
      if (parsed.success && parsed.data.type === SPACE_PROGRESS) {
        logger.warn?.(`[spaces] dropped an event of space ${spaceId}: space_progress_from_space`);
        return;
      }
      if (!parsed.success || !index.acceptSpaceEvent(spaceId, payload)) return;
      inject(spaceId, payload, parsed.data.location?.directory ?? '');
    },
    onStatus(spaceId, payload) {
      if (index.acceptSpaceEvent(spaceId, payload)) inject(spaceId, payload, '');
    },
    control: broadcastUiEvent ? {
      path: CONTROL_PATH,
      onConnect(spaceId, isRunning) {
        broadcastUiEvent({ type: 'openchamber:space-queue-stream', properties: { spaceId, status: 'connected' } });
        terminalNotices.note(spaceId);
        if (!onTaskTitle) return;
        const revision = bumpTitle(spaceId);
        seedTaskTitle(spaceId, () => isRunning() && revision === titleRevisions.get(spaceId))
          .catch((error) => logger.warn?.(`[spaces] could not read the task title of space ${spaceId}: ${errorSummary(error)}`));
      },
      onEvent(spaceId, payload) {
        const type = payloadType(payload) ? payload.type : undefined;
        if (type === QUEUE_UPDATED) forwardQueueUpdate(spaceId, payload);
        else if (type === AUTO_REVIEW_UPDATED) forwardAutoReviewUpdate(spaceId, payload);
        else if (type === LEAD_OVERVIEW_CHANGED || type === LEAD_BRIEF_CHANGED) {
          const parsed = leadChangeEventSchema.safeParse(payload);
          if (!parsed.success) return;
          const { sessionId } = parsed.data.properties;
          const change = type === LEAD_OVERVIEW_CHANGED ? 'a lead overview change' : 'a lead brief change';
          if (!speaksFor(spaceId, change, sessionId)) return;
          if (index.claimedBy(sessionId) !== spaceId) {
            logger.warn?.(`[spaces] dropped ${change} of space ${spaceId}: space_session_unclaimed`);
            return;
          }
          if (type === LEAD_OVERVIEW_CHANGED) broadcastUiEvent({ type, properties: { sessionId, spaceId } });
          else broadcastUiEvent({ type, properties: { sessionId } });
        } else if (type === TERMINAL_SESSIONS_CHANGED) terminalNotices.note(spaceId);
        else if (type === SPACE_TASK_TITLE_EVENT && onTaskTitle) {
          const proposal = titleProposalSchema.safeParse(payload);
          if (!proposal.success || proposal.data.properties.spaceId !== spaceId) return;
          bumpTitle(spaceId);
          takeTaskTitle(spaceId, proposal.data.properties.title);
        }
      },
    } : null,
  });

  const stop = (spaceId: string) => {
    if (sources.stop(spaceId)) bumpTitle(spaceId);
  };

  let followedSpaces = new Set<string>();
  return {
    sync(spaceIds: Iterable<string>, { paused = new Set<string>() }: { paused?: ReadonlySet<string> } = {}) {
      const wanted = new Set(spaceIds);
      for (const spaceId of followedSpaces) {
        if (!wanted.has(spaceId)) {
          stop(spaceId);
          index.forget(spaceId);
        } else if (paused.has(spaceId)) {
          stop(spaceId);
        }
      }
      followedSpaces = wanted;
      for (const spaceId of wanted) {
        if (!paused.has(spaceId)) sources.start(spaceId);
      }
    },
    has: (spaceId: string) => sources.has(spaceId),
    close() {
      for (const spaceId of sources.keys()) stop(spaceId);
      terminalNotices.close();
    },
  };
}
