// external: #4816 A message id can age past the newest page, so the read walks cursor pages until it appears or the history runs out.
import type { Part, Session } from '@openchamber/ui/lib/opencode/model';
import { getBtwOriginalSessionID } from '@openchamber/ui/lib/sessionBtwMetadata';
import type { findMessagePageItem } from '@openchamber/ui/lib/opencode/messagePaging';
import type { SyncEvent } from '@openchamber/ui/lib/opencode/events';
import { markdownToPlainText } from '@openchamber/ui/lib/markdownText';

export type FindPageItem = typeof findMessagePageItem;

const extractText = (parts: readonly Part[] | undefined): string => {
  if (!parts) return '';
  return parts
    .map((part) => (part.type === 'text' ? part.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim();
};

export const createTurnReplyTracker = () => {
  const replyBySession = new Map<string, { id: string; failed: boolean }>();
  const take = (sessionID: string, failed: boolean) => {
    const reply = replyBySession.get(sessionID);
    replyBySession.delete(sessionID);
    return reply?.failed === failed ? reply.id : undefined;
  };
  return {
    observe(event: SyncEvent): string | undefined {
      switch (event.type) {
        case 'message.patched': {
          const { sessionID, messageID, patch } = event.properties;
          if (patch.retry) {
            replyBySession.delete(sessionID);
          } else if (patch.time?.completed !== undefined && (patch.error !== undefined || patch.finish === 'error')) {
            replyBySession.set(sessionID, { id: messageID, failed: true });
          } else if (patch.time?.completed !== undefined && patch.finish !== undefined) {
            replyBySession.set(sessionID, { id: messageID, failed: false });
          }
          return undefined;
        }
        case 'message.updated': {
          const { info } = event.properties;
          if (info.role !== 'assistant') return undefined;
          if (info.finish !== undefined && info.finish !== 'error' && !info.error) {
            replyBySession.set(info.sessionID, { id: info.id, failed: false });
          } else if (replyBySession.get(info.sessionID)?.id !== info.id) {
            replyBySession.delete(info.sessionID);
          }
          return undefined;
        }
        case 'session.status':
          if (event.properties.turnStart) replyBySession.delete(event.properties.sessionID);
          return undefined;
        case 'session.idle': {
          const { sessionID, outcome } = event.properties;
          if (outcome === 'interrupted') {
            replyBySession.delete(sessionID);
            return undefined;
          }
          return take(sessionID, false);
        }
        case 'session.error':
          return take(event.properties.sessionID, true);
        default:
          return undefined;
      }
    },
  };
};

export const terminalNotificationOf = (event: SyncEvent) => {
  const finish = event.type === 'message.updated' && event.properties.info.role === 'assistant' ? event.properties.info.finish : undefined;
  return { isCompletion: (event.type === 'session.idle' && event.properties.outcome !== 'interrupted') || finish === 'stop', isError: event.type === 'session.error' || finish === 'error' };
};

export const createNotificationCooldown = (durationMs: number) => {
  const shownAt = new Map<string, number>();
  return (sessionId: string): boolean => {
    const now = Date.now();
    if (now - (shownAt.get(sessionId) ?? 0) < durationMs) return false;
    shownAt.set(sessionId, now);
    return true;
  };
};

export const observeTurnReply = createTurnReplyTracker().observe;

export const resolveReplyTarget = async (replyId: string | undefined, readSession: () => Promise<Session | undefined>): Promise<string | undefined> => {
  if (!replyId) return undefined;
  const session = await readSession().catch(() => undefined);
  return session && !getBtwOriginalSessionID(session) ? replyId : undefined;
};

export const resolvesNotificationReply = ({ isCompletion, isError, assistantId }: { isCompletion: boolean; isError: boolean; assistantId?: string | null }): boolean => isCompletion || (isError && Boolean(assistantId));

export async function findNotificationReply(
  findPageItem: FindPageItem,
  sessionId: string,
  messageId?: string,
): Promise<{ id: string; text: string } | null> {
  if (!sessionId) return null;
  try {
    const target = messageId
      ? await findPageItem(sessionId, (item) => item.info.id === messageId && item.info.role === 'assistant', { limit: 5 })
      : await findPageItem(sessionId, (item) => item.info.role === 'assistant' && item.info.finish === 'stop', { limit: 5 });
    return target ? { id: target.info.id, text: extractText(target.parts) } : null;
  } catch {
    return null;
  }
}

const DEFAULT_NOTIFICATION_MESSAGE_MAX_LENGTH = 250;

export const prepareNotificationLastMessage = (message: string, settings: { maxLastMessageLength: number }): string => {
  const { maxLastMessageLength } = settings;
  const maxLength = Number.isFinite(maxLastMessageLength) && maxLastMessageLength > 0 ? maxLastMessageLength : DEFAULT_NOTIFICATION_MESSAGE_MAX_LENGTH;
  const text = markdownToPlainText(message, { fences: 'drop' });
  return text.length <= maxLength ? text : `${text.slice(0, maxLength)}...`;
};
