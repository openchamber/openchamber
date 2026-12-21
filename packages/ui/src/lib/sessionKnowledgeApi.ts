
import { z } from 'zod';

import { runtimeFetch } from './runtime-fetch';
import { getRuntimeKey } from './runtime-switch';
import { isVSCodeRuntime } from './desktop';
import { opencodeClient } from './opencode/client';

interface SessionKnowledgeSyncBody {
  directory: string;
  sessionId: string;
  responseStyleInstruction?: string | null;
}

export const syncSessionKnowledge = async (
  directory: string | null | undefined,
  sessionId: string | null | undefined,
  responseStyleInstruction?: string | null,
  expectedRuntimeKey = getRuntimeKey(),
): Promise<void> => {
  if (!directory || !sessionId) return;
  if (expectedRuntimeKey !== getRuntimeKey()) return;
  invalidateSummary(directory, sessionId);
  try {
    if (isVSCodeRuntime()) {
      if (responseStyleInstruction !== undefined) {
        await opencodeClient.setResponseStyleInstruction(directory, sessionId, responseStyleInstruction);
      }
      return;
    }
    const body: SessionKnowledgeSyncBody = { directory, sessionId };
    if (responseStyleInstruction !== undefined) body.responseStyleInstruction = responseStyleInstruction;
    await runtimeFetch('/api/session-knowledge/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      directory,
    });
  } catch {
    // Only means this message goes without its background.
  }
};

export type SessionKnowledgeNoteOrigin = { sessionId: string; messageId?: string };

export interface SessionKnowledgeSummary {
  notes: Array<{ id: string; body: string; origin?: SessionKnowledgeNoteOrigin | null }>;
  plans: Array<{ id: string; title: string }>;
  unreadablePlans?: string[];
  memory: { global: number; project: number };
}

const EMPTY_SUMMARY: SessionKnowledgeSummary = { notes: [], plans: [], memory: { global: 0, project: 0 } };

const noteOriginSchema = z.object({ sessionId: z.string().min(1), messageId: z.string().min(1).optional() })
  .transform(({ sessionId, messageId }): SessionKnowledgeNoteOrigin => (messageId ? { sessionId, messageId } : { sessionId }));

const summaryNoteSchema = z.object({
  id: z.string(),
  body: z.string(),
  origin: noteOriginSchema.nullable().optional().catch(undefined),
}).transform(({ id, body, origin }): SessionKnowledgeSummary['notes'][number] => (origin === undefined ? { id, body } : { id, body, origin }));

const summarySchema = z.object({
  notes: z.array(summaryNoteSchema),
  plans: z.array(z.object({ id: z.string(), title: z.string() })),
  unreadablePlans: z.array(z.string()).optional(),
  memory: z.object({ global: z.number(), project: z.number() }),
});

const SUMMARY_FRESH_MS = 60_000;
const summaryCache = new Map<string, { at: number; request: Promise<SessionKnowledgeSummary | null> }>();
const summaryCacheKey = (directory: string, sessionId: string | null | undefined): string => (
  `${getRuntimeKey()}\u0000${directory}\u0000${sessionId ?? ''}`
);

const invalidateSummary = (directory: string, sessionId: string | null | undefined): void => {
  summaryCache.delete(summaryCacheKey(directory, sessionId));
};

export const forgetSessionKnowledgeSummaries = (): void => {
  summaryCache.clear();
};

export const fetchSessionKnowledgeSummary = (
  directory: string | null,
  sessionId?: string | null,
  options: { force?: boolean } = {},
): Promise<SessionKnowledgeSummary | null> => {
  if (!directory || isVSCodeRuntime()) {
    return Promise.resolve(EMPTY_SUMMARY);
  }
  const key = summaryCacheKey(directory, sessionId);
  const cached = summaryCache.get(key);
  const now = Date.now();
  if (cached && !options.force && now - cached.at < SUMMARY_FRESH_MS) {
    return cached.request;
  }
  const request = requestSessionKnowledgeSummary(directory, sessionId);
  const entry = { at: now, request };
  summaryCache.set(key, entry);
  void request.then((summary) => {
    if ((summary === null || summary.unreadablePlans?.length) && summaryCache.get(key) === entry) summaryCache.delete(key);
  });
  return request;
};

const requestSessionKnowledgeSummary = async (
  directory: string,
  sessionId?: string | null,
): Promise<SessionKnowledgeSummary | null> => {
  try {
    const params = new URLSearchParams({ directory });
    if (sessionId) params.set('sessionId', sessionId);
    const response = await runtimeFetch(
      `/api/session-knowledge/summary?${params.toString()}`,
      { cache: 'no-store' },
    );
    if (!response.ok) return null;
    const parsed = summarySchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

export type SessionProjectContextPins = { notes: string[]; plans: string[] };

const sessionProjectContextPinsResponseSchema = z.object({
  pins: z.object({ notes: z.array(z.string()), plans: z.array(z.string()) }),
});

export const setSessionProjectContextPin = async (
  directory: string,
  sessionId: string,
  kind: 'note' | 'plan',
  id: string,
  pinned: boolean,
  copy?: { body: string; title: string },
): Promise<SessionProjectContextPins | null> => {
  invalidateSummary(directory, sessionId);
  try {
    const response = await runtimeFetch('/api/session-knowledge/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ directory, sessionId, kind, id, pinned, copy }),
      directory,
    });
    if (!response.ok) return null;
    return sessionProjectContextPinsResponseSchema.parse(await response.json()).pins;
  } catch {
    return null;
  } finally {
    invalidateSummary(directory, sessionId);
  }
};
