import React from 'react';

import type { Message } from '@/lib/opencode/model';
import { leadInput } from '@/lib/leadConversation';
import { answeredQuestionKey, LEAD_ANSWER_METADATA_KEY, leadReplySchema } from '@/lib/sessionLead';
import { useSessionMessagesSelector } from '@/sync/sync-context';

type LeadReplies = {
  answered: ReadonlySet<string>;
  suggestions: ReadonlyMap<string, boolean>;
  lastOwnAt: number | null;
};

const EMPTY: LeadReplies = { answered: new Set(), suggestions: new Map(), lastOwnAt: null };

const sameMap = <V>(left: ReadonlyMap<string, V>, right: ReadonlyMap<string, V>) => (
  left === right || (left.size === right.size && [...left].every(([key, value]) => right.get(key) === value))
);

const sameSet = (left: ReadonlySet<string>, right: ReadonlySet<string>) => (
  left === right || (left.size === right.size && [...left].every((key) => right.has(key)))
);

const sameReplies = (left: LeadReplies, right: LeadReplies) => (
  left === right || (left.lastOwnAt === right.lastOwnAt && sameSet(left.answered, right.answered) && sameMap(left.suggestions, right.suggestions))
);

export const readLeadReplies = (messages: readonly Message[], since: number): LeadReplies => {
  const answered = new Set<string>();
  const suggestions = new Map<string, boolean>();
  let lastOwnAt: number | null = null;
  for (const message of messages) {
    if (message.role === 'user' && leadInput(message) === 'human') {
      lastOwnAt = Math.max(lastOwnAt ?? 0, message.time.created);
      continue;
    }
    if (message.role !== 'synthetic') continue;
    const reply = leadReplySchema.safeParse(message.metadata?.[LEAD_ANSWER_METADATA_KEY]);
    if (!reply.success) continue;
    lastOwnAt = Math.max(lastOwnAt ?? 0, message.time.created);
    for (const { id, at } of reply.data.answers) {
      if (id && at !== undefined) answered.add(answeredQuestionKey({ id, at }));
    }
    if (message.time.created < since) continue;
    for (const { id, at, question } of reply.data.answers) {
      if (at === undefined) answered.add(id ?? question);
    }
    for (const { item, accepted } of reply.data.suggestions) suggestions.set(item, accepted);
  }
  return lastOwnAt === null ? EMPTY : { answered, suggestions, lastOwnAt };
};

export function useLeadReplies(sessionId: string, directory: string | undefined, since: number): LeadReplies {
  const select = React.useCallback((messages: Message[]) => readLeadReplies(messages, since), [since]);
  return useSessionMessagesSelector(sessionId, directory, select, sameReplies);
}
