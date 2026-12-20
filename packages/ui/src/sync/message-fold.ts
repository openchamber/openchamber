import type { Message } from '@/lib/opencode/model';
import { leadInput } from '@/lib/leadConversation';
import { LEAD_ANSWER_METADATA_KEY, leadReplySchema, type LeadReply } from '@/lib/sessionLead';

type Entry = { at: number; reply: LeadReply };
type History = { entries: readonly Entry[]; lastOwnAt: number | null; latest?: string };
const empty: History = { entries: [], lastOwnAt: null };
const folds = new WeakMap<readonly Message[], History>();

function append(history: History, message: Message, building?: Entry[]): History {
  if (message.role === 'user' && leadInput(message) === 'human') {
    return { ...history, lastOwnAt: Math.max(history.lastOwnAt ?? 0, message.time.created) };
  }
  if (message.role !== 'synthetic') return history;
  const metadata = message.metadata?.[LEAD_ANSWER_METADATA_KEY];
  const parsed = metadata === undefined ? undefined : leadReplySchema.safeParse(metadata);
  if (!parsed?.success) return { ...history, latest: message.id };
  const at = message.time.created;
  const entries = building ?? [...history.entries];
  entries.push({ at, reply: parsed.data });
  return { latest: message.id, lastOwnAt: Math.max(history.lastOwnAt ?? 0, at), entries };
}

export function leadHistory(messages: readonly Message[]) {
  const cached = folds.get(messages);
  if (cached) return cached;
  const entries: Entry[] = [];
  const history = messages.reduce((current, message) => append(current, message, entries), empty);
  folds.set(messages, history);
  return history;
}

export function carryMessageFold(previous: readonly Message[], next: readonly Message[], appended?: Message) {
  const fold = folds.get(previous);
  if (fold) folds.set(next, appended ? append(fold, appended) : fold);
}
