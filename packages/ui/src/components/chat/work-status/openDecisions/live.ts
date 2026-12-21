import type { Message, Part } from '@/lib/opencode/model';
import { pagesIn } from './pages';
import { isPendingInboxMessage } from '@/sync/optimistic';
import type { State } from '@/sync/types';

export type LiveUpdate = {
  order: readonly string[];
  changed: readonly { info: Message; parts: readonly Part[] | undefined }[];
  inbox: boolean;
};

const messageKey = (message: Message): string => {
  const completed = 'completed' in message.time && message.time.completed !== undefined;
  return `${message.role}|${message.time.created}|${completed}|${isPendingInboxMessage(message)}`;
};

const partsKey = (parts: readonly Part[] | undefined): string => {
  const settled = (parts ?? []).reduce((count, part) => (
    count + (part.type === 'text' ? Number(part.time?.end !== undefined) : pagesIn(part).length)
  ), 0);
  return `${settled}:${parts?.length ?? 0}`;
};

export const liveUpdateOf = (state: Pick<State, 'message' | 'part'>, previous: Pick<State, 'message' | 'part'>, sessionId: string): LiveUpdate | 'reread' | null => {
  const messages = state.message[sessionId];
  const before = previous.message[sessionId];
  if (!messages || (messages === before && state.part === previous.part)) return null;
  const known = new Map((before ?? []).map((message) => [message.id, message]));
  let inbox = false;
  const changed = messages.filter((message) => {
    const old = known.get(message.id);
    known.delete(message.id);
    if (!old || (old !== message && messageKey(old) !== messageKey(message))) {
      inbox = true;
      return !isPendingInboxMessage(message);
    }
    const parts = state.part[message.id];
    const oldParts = previous.part[message.id];
    return parts !== oldParts && !isPendingInboxMessage(message) && partsKey(parts) !== partsKey(oldParts);
  });
  if ([...known.values()].some((message) => !isPendingInboxMessage(message))) return 'reread';
  if (known.size > 0) inbox = true;
  if (changed.length === 0 && !inbox) return null;
  return {
    order: messages.filter((message) => !isPendingInboxMessage(message)).map((message) => message.id),
    changed: changed.map((info) => ({ info, parts: state.part[info.id] })),
    inbox,
  };
};
