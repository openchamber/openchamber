import { z } from 'zod';
import { GLOBAL_EVENT_DIRECTORY, type SessionPatch, type SyncEvent } from '@/lib/opencode/events';
import type { JsonValue, Session } from '@/lib/opencode/model';
import {
  adaptHarnessConversation,
  adaptHarnessSession,
  toFormRequest,
  toPermissionRequest,
  type AdaptedHarnessConversation,
  type HarnessRequestView,
  type HarnessSessionView,
  type HarnessTimelineEntryView,
} from './adapt';

const harnessErrorViewSchema = z.object({
  code: z.string(),
  message: z.string(),
  diagnostic: z.string().optional(),
});

const harnessSessionViewSchema = z.object({
  id: z.string().min(1),
  harnessId: z.string().min(1),
  directory: z.string().min(1),
  title: z.string().nullable().optional(),
  status: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  config: z.object({
    model: z.string().nullable().optional(),
    mode: z.string().nullable().optional(),
    thinkingOption: z.string().nullable().optional(),
  }),
  lastError: harnessErrorViewSchema.optional(),
});

const harnessTimelineItemViewSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  text: z.string().optional(),
  clientMessageId: z.string().optional(),
  status: z.string().optional(),
  callId: z.string().optional(),
  name: z.string().optional(),
  input: z.json().optional(),
  output: z.json().optional(),
  error: z.string().optional(),
  message: z.string().optional(),
  code: z.string().optional(),
  summary: z.string().optional(),
});

const harnessTimelineEntryViewSchema = z.object({
  seq: z.number(),
  turnId: z.string().optional(),
  timestamp: z.string(),
  item: harnessTimelineItemViewSchema,
});

const harnessRequestViewSchema = z.object({
  id: z.string().min(1),
  kind: z.string().min(1),
  createdAt: z.string(),
  turnId: z.string().optional(),
  title: z.string().optional(),
  message: z.string().optional(),
  tool: z.object({
    name: z.string().optional(),
    input: z.record(z.string(), z.json()).optional(),
  }).optional(),
  choices: z.array(z.object({
    id: z.string(),
    label: z.string().optional(),
    description: z.string().optional(),
  })).optional(),
});

const publishedHarnessEventSchema = z.object({
  properties: z.object({
    sessionId: z.string().min(1),
    directory: z.string().optional(),
    event: z.object({
      type: z.string().optional(),
      session: harnessSessionViewSchema.optional(),
      entry: harnessTimelineEntryViewSchema.optional(),
      request: harnessRequestViewSchema.optional(),
      requestId: z.string().optional(),
    }),
  }),
});

type ParsedHarnessEvent = z.infer<typeof publishedHarnessEventSchema>['properties']['event'];

type RoutedHarnessEvent = {
  directory: string;
  event: SyncEvent;
};

type ClassifiedHarnessPayload = {
  kind: 'events';
  events: RoutedHarnessEvent[];
};

const rawSessions = new Map<string, HarnessSessionView>();
const adaptedSessions = new Map<string, Session>();
const knownSessionIds = new Set<string>();
const timelines = new Map<string, Map<string, HarnessTimelineEntryView>>();
const conversations = new Map<string, AdaptedHarnessConversation>();
const requestKinds = new Map<string, Map<string, string>>();

const sameJson = <Value>(left: Value, right: Value): boolean => {
  if (left === right) return true;
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
};

const timelineFor = (sessionId: string): Map<string, HarnessTimelineEntryView> => {
  let map = timelines.get(sessionId);
  if (!map) {
    map = new Map();
    timelines.set(sessionId, map);
  }
  return map;
};

export const rememberHarnessSession = (session: HarnessSessionView): Session => {
  rawSessions.set(session.id, session);
  const adapted = adaptHarnessSession(session);
  adaptedSessions.set(session.id, adapted);
  knownSessionIds.add(session.id);
  return adapted;
};

export const forgetHarnessSession = (sessionId: string): void => {
  rawSessions.delete(sessionId);
  adaptedSessions.delete(sessionId);
  knownSessionIds.delete(sessionId);
  timelines.delete(sessionId);
  conversations.delete(sessionId);
  requestKinds.delete(sessionId);
};

export const seedHarnessTimeline = (
  session: HarnessSessionView,
  entries: readonly HarnessTimelineEntryView[],
): AdaptedHarnessConversation => {
  rememberHarnessSession(session);
  const map = new Map<string, HarnessTimelineEntryView>();
  for (const entry of entries) map.set(entry.item.id, entry);
  timelines.set(session.id, map);
  const conversation = adaptHarnessConversation(session, [...map.values()]);
  conversations.set(session.id, conversation);
  return conversation;
};

const sessionPatchOf = (previous: Session, next: Session): SessionPatch => {
  const patch: SessionPatch = {};
  if (previous.title !== next.title) patch.title = next.title;
  if (previous.directory !== next.directory) patch.directory = next.directory;
  if (previous.projectID !== next.projectID) patch.projectID = next.projectID;
  if (previous.agent !== next.agent) patch.agent = next.agent;
  if (previous.outcome !== next.outcome) patch.outcome = next.outcome;
  if (!sameJson(previous.model, next.model) && next.model) patch.model = next.model;
  if (!sameJson(previous.time, next.time)) {
    const time: NonNullable<SessionPatch['time']> = {
      created: next.time.created,
      updated: next.time.updated,
      archived: next.time.archived ?? null,
    };
    if (next.time.idle !== undefined) time.idle = next.time.idle;
    if (next.time.busy !== undefined) time.busy = next.time.busy;
    patch.time = time;
  }
  return patch;
};

const flushConversationEvents = (sessionId: string): SyncEvent[] => {
  const session = rawSessions.get(sessionId);
  if (!session) return [];
  const map = timelines.get(sessionId);
  const entries = map ? [...map.values()] : [];
  const next = adaptHarnessConversation(session, entries);
  const previous = conversations.get(sessionId) ?? { messages: [], partsByMessageId: {} };
  const previousMessages = new Map(previous.messages.map((message) => [message.id, message] as const));
  const events: SyncEvent[] = [];
  for (const message of next.messages) {
    const before = previousMessages.get(message.id);
    if (!before || !sameJson(before, message)) {
      events.push({ type: 'message.updated', properties: { info: message } });
    }
    const parts = next.partsByMessageId[message.id] ?? [];
    const beforeParts = previous.partsByMessageId[message.id];
    if (!beforeParts || !sameJson(beforeParts, parts)) {
      events.push({ type: 'message.parts.replaced', properties: { sessionID: sessionId, messageID: message.id, parts } });
    }
  }
  conversations.set(sessionId, next);
  return events;
};

const sessionEvents = (session: HarnessSessionView): SyncEvent[] => {
  const previous = adaptedSessions.get(session.id);
  const known = knownSessionIds.has(session.id);
  const adapted = rememberHarnessSession(session);
  const events: SyncEvent[] = [];
  if (!known || !previous) {
    events.push({ type: 'session.created', properties: { info: adapted } });
  } else {
    const patch = sessionPatchOf(previous, adapted);
    if (Object.keys(patch).length > 0) {
      events.push({ type: 'session.patched', properties: { sessionID: session.id, patch } });
    }
  }
  if (session.status === 'running') {
    events.push({ type: 'session.status', properties: { sessionID: session.id, status: { type: 'busy' } } });
  } else if (session.status === 'error' && session.lastError) {
    events.push({ type: 'session.status', properties: { sessionID: session.id, status: { type: 'idle' } } });
    events.push({
      type: 'session.error',
      properties: {
        sessionID: session.id,
        error: { type: session.lastError.code || 'error', message: session.lastError.message || 'Harness error' },
      },
    });
  } else {
    events.push({ type: 'session.status', properties: { sessionID: session.id, status: { type: 'idle' } } });
  }
  events.push(...flushConversationEvents(session.id));
  return events;
};

const timelineEvents = (sessionId: string, entry: HarnessTimelineEntryView): SyncEvent[] => {
  const session = rawSessions.get(sessionId);
  if (!session) return [];
  const map = timelineFor(sessionId);
  map.set(entry.item.id, entry);
  return flushConversationEvents(sessionId);
};

const requestEvents = (sessionId: string, request: HarnessRequestView): SyncEvent[] => {
  let kinds = requestKinds.get(sessionId);
  if (!kinds) {
    kinds = new Map();
    requestKinds.set(sessionId, kinds);
  }
  kinds.set(request.id, request.kind);
  if (request.kind === 'permission') {
    return [{ type: 'permission.asked', properties: toPermissionRequest(sessionId, request) }];
  }
  return [{ type: 'form.created', properties: { form: toFormRequest(sessionId, request) } }];
};

const requestResolvedEvents = (sessionId: string, requestId: string): SyncEvent[] => {
  const kind = requestKinds.get(sessionId)?.get(requestId);
  requestKinds.get(sessionId)?.delete(requestId);
  if (kind === 'permission') {
    return [{ type: 'permission.replied', properties: { sessionID: sessionId, requestID: requestId } }];
  }
  return [{ type: 'form.settled', properties: { sessionID: sessionId, formID: requestId, disposition: 'replied' } }];
};

const translateHarnessEvent = (sessionId: string, event: ParsedHarnessEvent): SyncEvent[] => {
  switch (event.type) {
    case 'session.updated':
      return event.session ? sessionEvents(event.session) : [];
    case 'session.removed':
      forgetHarnessSession(sessionId);
      return [{ type: 'session.deleted', properties: { sessionID: sessionId } }];
    case 'timeline.item':
      return event.entry ? timelineEvents(sessionId, event.entry) : [];
    case 'request.created':
      return event.request ? requestEvents(sessionId, event.request) : [];
    case 'request.resolved':
      return event.requestId ? requestResolvedEvents(sessionId, event.requestId) : [];
    default:
      return [];
  }
};

export const classifyHarnessStreamPayload = (
  payload: JsonValue,
  frameDirectory: string | undefined,
): ClassifiedHarnessPayload => {
  const parsed = publishedHarnessEventSchema.safeParse(payload);
  if (!parsed.success) return { kind: 'events', events: [] };
  const { sessionId, directory, event } = parsed.data.properties;
  const targetDirectory = directory || frameDirectory || GLOBAL_EVENT_DIRECTORY;
  const events = translateHarnessEvent(sessionId, event).map((entry) => ({ directory: targetDirectory, event: entry }));
  return { kind: 'events', events };
};
