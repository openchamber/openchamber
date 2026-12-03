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
