import type { ReceivedPageItem } from '@/lib/received-pages/api';
import type { SentPageItem, SentPageRecipient } from '@/lib/share-pages/api';

import type { SharedPageRoute } from '../pageRoute';

export type InboxFilter = 'all' | 'received' | 'sent';
export type InboxSection = 'needsYou' | 'waiting' | 'recent';

export type InboxStatus =
  | 'reply' | 'pin' | 'draft' | 'delivery' | 'failed' | 'notDelivered'
  | 'waiting'
  | 'answerSent' | 'answered' | 'readOnly' | 'sent' | 'expired' | 'locked' | 'answeredElsewhere' | 'cancelled' | 'missing';

type EntryBase = { key: string; route: SharedPageRoute; title: string; at: number; status: InboxStatus; section: InboxSection; archived: boolean };

export type InboxEntry =
  | EntryBase & { kind: 'received'; page: ReceivedPageItem }
  | EntryBase & { kind: 'sent'; page: SentPageItem };

export const DEFAULT_SHARE_HOST = 'share.openchamber.dev';

const NEEDS_YOU: ReadonlySet<InboxStatus> = new Set(['reply', 'pin', 'draft', 'delivery', 'failed', 'notDelivered']);

const sectionOf = (status: InboxStatus): InboxSection => (
  NEEDS_YOU.has(status) ? 'needsYou' : status === 'waiting' ? 'waiting' : 'recent'
);

export function receivedInboxStatus(page: ReceivedPageItem, now: number): InboxStatus {
  if (page.answer) return 'answerSent';
  switch (page.status) {
    case 'locked': return 'locked';
    case 'expired': return 'expired';
    case 'answered': return 'answeredElsewhere';
    case 'cancelled': return 'cancelled';
    case 'missing': return 'missing';
    case 'open':
      if (page.expiresAt !== null && page.expiresAt <= now) return 'expired';
      if (!page.opened) return 'pin';
      return page.wantsAnswer ? 'reply' : 'readOnly';
  }
}

const waitsForAnswer = (recipient: SentPageRecipient) => (
  recipient.answeredAt === null && (recipient.status === 'open' || recipient.status === 'preparing')
);

export function sentInboxStatus(page: SentPageItem): InboxStatus {
  const { recipients } = page;
  const any = (test: (recipient: SentPageRecipient) => boolean) => recipients.some(test);
  if (any((recipient) => recipient.status === 'draft')) return 'draft';
  if (any((recipient) => recipient.status === 'confirm' || recipient.status === 'no-account')) return 'delivery';
  if (any((recipient) => recipient.status === 'failed')) return 'failed';
  if (any((recipient) => recipient.answeredAt !== null && recipient.delivered === false)) return 'notDelivered';
  if (page.expectAnswer && any(waitsForAnswer)) return 'waiting';
  if (any((recipient) => recipient.answeredAt !== null || recipient.status === 'answered')) return 'answered';
  if (recipients.every((recipient) => recipient.status === 'cancelled')) return 'cancelled';
  if (recipients.every((recipient) => recipient.status === 'expired' || recipient.status === 'cancelled')) return 'expired';
  return 'sent';
}

export function inboxEntries(received: readonly ReceivedPageItem[], sent: readonly SentPageItem[], now: number, untitled: string): InboxEntry[] {
  const entries: InboxEntry[] = [];
  for (const page of received) {
    const status = receivedInboxStatus(page, now);
    const route: SharedPageRoute = { kind: 'received', receivedId: page.receivedId };
    entries.push({
      kind: 'received', page, route, key: `r:${page.receivedId}`, title: page.title || untitled,
      at: page.createdAt, status, section: sectionOf(status), archived: Boolean(page.archivedAt),
    });
  }
  for (const page of sent) {
    const status = sentInboxStatus(page);
    const route: SharedPageRoute = { kind: 'sent', sessionId: page.sessionId, callId: page.callId };
    entries.push({
      kind: 'sent', page, route, key: `s:${page.sessionId}\n${page.callId}`, title: page.title || untitled,
      at: page.createdAt, status, section: sectionOf(status), archived: page.archivedAt !== null,
    });
  }
  return entries;
}

export function inboxPeople(entry: InboxEntry): string[] {
  if (entry.kind === 'sent') return entry.page.recipients.map((recipient) => recipient.label || recipient.email || '').filter(Boolean);
  if (entry.page.via === 'account' && entry.page.sender) return [entry.page.sender.label];
  return entry.page.host && entry.page.host !== DEFAULT_SHARE_HOST ? [entry.page.host] : [];
}

const normalized = (text: string) => text.toLocaleLowerCase().normalize('NFKD');

export function matchesInboxQuery(entry: InboxEntry, query: string, sessionTitle: (sessionId: string) => string | null): boolean {
  const words = normalized(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = [entry.title, ...inboxPeople(entry)];
  if (entry.kind === 'sent') {
    haystack.push(...entry.page.recipients.map((recipient) => recipient.email ?? ''));
    haystack.push(sessionTitle(entry.page.sessionId) ?? '');
  }
  const text = normalized(haystack.join('\n'));
  return words.every((word) => text.includes(word));
}

export type InboxView = { filter: InboxFilter; query: string; archived: boolean };

export type InboxGroups = { section: InboxSection | null; entries: InboxEntry[] }[];

export function groupInbox(entries: readonly InboxEntry[], view: InboxView, sessionTitle: (sessionId: string) => string | null): InboxGroups {
  const shown = entries
    .filter((entry) => entry.archived === view.archived)
    .filter((entry) => view.filter === 'all' || entry.kind === view.filter)
    .filter((entry) => matchesInboxQuery(entry, view.query, sessionTitle))
    .sort((left, right) => right.at - left.at);
  if (view.archived) return shown.length ? [{ section: null, entries: shown }] : [];
  return (['needsYou', 'waiting', 'recent'] as const)
    .map((section) => ({ section, entries: shown.filter((entry) => entry.section === section) }))
    .filter((group) => group.entries.length > 0);
}
