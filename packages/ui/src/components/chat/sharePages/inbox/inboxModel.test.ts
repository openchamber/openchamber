import { describe, expect, test } from 'bun:test';

import type { ReceivedPageItem } from '@/lib/received-pages/api';
import type { SentPageItem, SentPageRecipient } from '@/lib/share-pages/api';

import { parseSharedPageTarget, sharedPageTarget } from '../pageRoute';
import { DEFAULT_SHARE_HOST, groupInbox, inboxEntries, inboxPeople, type InboxView } from './inboxModel';

const NOW = 1_000_000;

const received = (overrides: Partial<ReceivedPageItem>): ReceivedPageItem => ({
  receivedId: 'r1', archivedAt: null, shareId: 's1', host: DEFAULT_SHARE_HOST, status: 'open', kind: 'ui',
  wantsAnswer: true, expiresAt: null, attemptsLeft: null, opened: true, title: 'Launch', via: 'link', sender: null,
  createdAt: 10, answer: null, ...overrides,
});

const recipient = (overrides: Partial<SentPageRecipient>): SentPageRecipient => ({
  recipientId: 'p1', label: 'Alex', delivery: 'link', email: null, status: 'open', expiresAt: null,
  sentAt: 1, openedAt: null, answeredAt: null, delivered: null, ...overrides,
});

const sent = (overrides: Partial<SentPageItem>): SentPageItem => ({
  sessionId: 'ses', callId: 'call', title: 'Plan review', kind: 'ui', expectAnswer: true, createdAt: 20,
  expiresAt: null, archivedAt: null, documentReady: true, recipients: [recipient({})], ...overrides,
});

const view = (overrides: Partial<InboxView> = {}): InboxView => ({ filter: 'all', query: '', archived: false, ...overrides });
const noSessions = () => null;

const layout = (entries: ReturnType<typeof inboxEntries>, current = view(), titles: (id: string) => string | null = noSessions) => (
  groupInbox(entries, current, titles).map((group) => [group.section, group.entries.map((entry) => entry.key)])
);

describe('pages inbox', () => {
  test('puts what asks the user first, then what waits on others, then the rest newest first', () => {
    const entries = inboxEntries([
      received({ receivedId: 'reply', createdAt: 1 }),
      received({ receivedId: 'pin', opened: false, createdAt: 2 }),
      received({ receivedId: 'done', answer: { summary: 'ok', submittedAt: 5 }, createdAt: 3 }),
      received({ receivedId: 'old', status: 'expired', createdAt: 4 }),
      received({ receivedId: 'stale', expiresAt: NOW - 1, createdAt: 5 }),
    ], [
      sent({ callId: 'waiting', createdAt: 6 }),
      sent({ callId: 'delivery', createdAt: 7, recipients: [recipient({ status: 'no-account' }), recipient({ recipientId: 'p2' })] }),
      sent({ callId: 'answered', createdAt: 8, recipients: [recipient({ status: 'answered', answeredAt: 3, delivered: true })] }),
      sent({ callId: 'lost', createdAt: 9, recipients: [recipient({ status: 'answered', answeredAt: 3, delivered: false })] }),
      sent({ callId: 'readonly', createdAt: 10, expectAnswer: false }),
    ], NOW, 'Untitled');

    expect(layout(entries)).toEqual([
      ['needsYou', ['s:ses\nlost', 's:ses\ndelivery', 'r:pin', 'r:reply']],
      ['waiting', ['s:ses\nwaiting']],
      ['recent', ['s:ses\nreadonly', 's:ses\nanswered', 'r:stale', 'r:old', 'r:done']],
    ]);
  });

  test('keeps archived pages out of the active list and shows only them in the archive', () => {
    const entries = inboxEntries(
      [received({ receivedId: 'kept' }), received({ receivedId: 'gone', archivedAt: 3 })],
      [sent({ archivedAt: 4 })],
      NOW,
      'Untitled',
    );
    expect(layout(entries)).toEqual([['needsYou', ['r:kept']]]);
    expect(layout(entries, view({ archived: true }))).toEqual([[null, ['s:ses\ncall', 'r:gone']]]);
  });

  test('filters by direction and finds pages by title, person or the chat they were shared from', () => {
    const entries = inboxEntries(
      [received({ receivedId: 'jamie', title: 'Budget', via: 'account', sender: { label: 'Jamie Doe', contact: 'confirmed' } })],
      [sent({ title: 'Roadmap', recipients: [recipient({ label: 'Alex', email: 'alex@example.com' })] })],
      NOW,
      'Untitled',
    );
    const titles = (id: string) => (id === 'ses' ? 'Quarter planning' : null);
    const keys = (current: InboxView) => groupInbox(entries, current, titles).flatMap((group) => group.entries.map((entry) => entry.key));

    expect(keys(view({ filter: 'sent' }))).toEqual(['s:ses\ncall']);
    expect(keys(view({ filter: 'received' }))).toEqual(['r:jamie']);
    expect(keys(view({ query: 'budget' }))).toEqual(['r:jamie']);
    expect(keys(view({ query: 'jamie' }))).toEqual(['r:jamie']);
    expect(keys(view({ query: 'alex@example' }))).toEqual(['s:ses\ncall']);
    expect(keys(view({ query: 'quarter plan' }))).toEqual(['s:ses\ncall']);
    expect(keys(view({ query: 'nothing here' }))).toEqual([]);
  });

  test('names a link page by its host only when it is not the default relay', () => {
    const [plain, custom] = inboxEntries(
      [received({ receivedId: 'a' }), received({ receivedId: 'b', host: 'pages.example.org' })],
      [],
      NOW,
      'Untitled',
    );
    expect(inboxPeople(plain)).toEqual([]);
    expect(inboxPeople(custom)).toEqual(['pages.example.org']);
  });
});

describe('page route', () => {
  test('keeps a received page tab as its bare id and round-trips a sent page with any characters', () => {
    expect(sharedPageTarget({ kind: 'received', receivedId: 'rp_1' })).toBe('rp_1');
    expect(parseSharedPageTarget('rp_1')).toEqual({ kind: 'received', receivedId: 'rp_1' });
    expect(parseSharedPageTarget('phone.acc.share')).toEqual({ kind: 'received', receivedId: 'phone.acc.share' });
    const route = { kind: 'sent' as const, sessionId: 'ses:a/b', callId: 'call %1' };
    expect(parseSharedPageTarget(sharedPageTarget(route))).toEqual(route);
  });
});
