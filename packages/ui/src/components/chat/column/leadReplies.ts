import React from 'react';

import type { Message } from '@/lib/opencode/model';
import { answeredQuestionKey } from '@/lib/sessionLead';
import { leadHistory } from '@/sync/message-fold';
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

type Entries = ReturnType<typeof leadHistory>['entries'];
const results = new WeakMap<Entries, { since: number; value: LeadReplies }>();
export const readLeadReplies = (messages: readonly Message[], since: number): LeadReplies => {
  const { entries, lastOwnAt } = leadHistory(messages);
  if (lastOwnAt === null) return EMPTY;
  const cached = results.get(entries);
  if (cached?.since === since && cached.value.lastOwnAt === lastOwnAt) return cached.value;
  const answered = new Set<string>();
  const suggestions = new Map<string, boolean>();
  for (const { at: created, reply } of entries) {
    for (const { id, at } of reply.answers) {
      if (id && at !== undefined) answered.add(answeredQuestionKey({ id, at }));
    }
    if (created < since) continue;
    for (const { id, at, question } of reply.answers) {
      if (at === undefined) answered.add(id ?? question);
    }
    for (const { item, accepted } of reply.suggestions) suggestions.set(item, accepted);
  }
  const value = { answered, suggestions, lastOwnAt };
  results.set(entries, { since, value });
  return value;
};

export function useLeadReplies(sessionId: string, directory: string | undefined, since: number): LeadReplies {
  const select = React.useCallback((messages: Message[]) => readLeadReplies(messages, since), [since]);
  return useSessionMessagesSelector(sessionId, directory, select, sameReplies);
}
