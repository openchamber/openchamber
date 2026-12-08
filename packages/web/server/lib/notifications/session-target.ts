import { z } from 'zod';
import { isString } from './inputs.js';
import { keepNewest } from './push-tags.js';
import type { JsonValue, StoredSessionMetadata } from './contracts.js';
import type { JsonObject } from '../shared/json-values.js';

export const buildSessionDeepLinkUrl = (sessionId: string | undefined, messageId?: string | undefined) => {
  if (!sessionId) return '/';
  const session = `/?session=${encodeURIComponent(sessionId)}`;
  return messageId ? `${session}&message=${encodeURIComponent(messageId)}` : session;
};

const PANEL_QUESTION_PAGE = /^workflow:panel:([^:]+):/;

export const workflowRunOfQuestion = (sessionId: string | undefined, askId: string | null) => (
  !sessionId && askId ? PANEL_QUESTION_PAGE.exec(askId)?.[1] : undefined
);

export const buildQuestionDeepLinkUrl = (sessionId: string | undefined, askId: string | null, directory?: string | undefined) => {
  const runId = askId ? PANEL_QUESTION_PAGE.exec(askId)?.[1] : undefined;
  if (!sessionId && runId && directory) return `/?workflowRun=${encodeURIComponent(runId)}&workflowDir=${encodeURIComponent(directory)}`;
  const url = buildSessionDeepLinkUrl(sessionId);
  return sessionId && runId ? `${url}&workflowRun=${encodeURIComponent(runId)}` : url;
};

const messageTargetOf = (info: { id?: unknown } | null | undefined): string | undefined => (
  isString(info?.id) ? info.id : undefined
);

type TargetMetadata = StoredSessionMetadata | JsonValue | undefined;

const btwSessionSchema = z.object({ openchamber: z.object({ kind: z.literal('btw'), originalSessionID: z.string().min(1) }) });

export const resolveReplyTarget = async (info: { id?: unknown } | null | undefined, readMetadata: () => Promise<TargetMetadata>): Promise<string | undefined> => {
  const messageId = messageTargetOf(info);
  if (!messageId) return undefined;
  const metadata = await readMetadata().catch(() => null);
  return metadata != null && !btwSessionSchema.safeParse(metadata).success ? messageId : undefined;
};

export const createTurnReplies = (limit: number) => {
  const replyBySession = new Map<string, string>();
  return {
    peek: (sessionId: string) => replyBySession.get(sessionId),
    remember(sessionId: string, messageId: string) {
      if (!sessionId) return;
      replyBySession.delete(sessionId);
      replyBySession.set(sessionId, messageId);
      keepNewest(replyBySession, limit);
    },
    take(sessionId: string) {
      const messageId = replyBySession.get(sessionId);
      replyBySession.delete(sessionId);
      return messageId;
    },
    forget(sessionId: string) {
      replyBySession.delete(sessionId);
    },
    forgetAll() {
      replyBySession.clear();
    },
  };
};

type MetadataRead = (sessionId: string, options?: { signal?: AbortSignal }) => Promise<StoredSessionMetadata | undefined>;
type SessionRecordRead = (sessionId: string, directory: string | undefined, spaceId: string | null) => Promise<JsonObject | null>;

export const createTargetMetadataReader = (readSessionMetadata: MetadataRead | null, fetchSessionRecord: SessionRecordRead) => (
  async (sessionId: string, directory: string | undefined, spaceId: string | null): Promise<TargetMetadata> => {
    if (!spaceId && readSessionMetadata) return (await readSessionMetadata(sessionId, { signal: AbortSignal.timeout(2000) })) ?? null;
    const record = await fetchSessionRecord(sessionId, directory, spaceId);
    return record ? (record.metadata ?? {}) : null;
  }
);
