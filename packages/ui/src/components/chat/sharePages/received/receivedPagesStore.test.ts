import { describe, expect, mock, test } from 'bun:test';

import type { ReceivedPageItem } from '@/lib/received-pages/api';

/** The feed behind the rail's Pages icon and the list: when it reads the server's pages. */

type FeedEvent = { type: 'event-stream-ready' } | { type: 'received-page-changed'; receivedId: string };

const listeners = new Set<(event: FeedEvent) => void>();
const reads: Array<() => Promise<ReceivedPageItem[]>> = [];
const page: ReceivedPageItem = {
  receivedId: 'rp_1', host: 'share.openchamber.dev', title: 'Pick', status: 'open', kind: 'questionnaire', opened: true, wantsAnswer: true,
  expiresAt: null, attemptsLeft: null, createdAt: 1, answer: null, via: 'link', sender: null, shareId: null,
};

mock.module('@/lib/received-pages/api', () => ({ fetchReceivedPages: () => (reads.shift() ?? (async () => []))() }));
mock.module('@/lib/openchamberEvents', () => ({
  subscribeOpenchamberEvents: (listener: (event: FeedEvent) => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
}));

const { countWaitingReceivedPages, ensureReceivedPagesFeed, useReceivedPagesStore } = await import('./receivedPagesStore');

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const emit = (event: FeedEvent) => listeners.forEach((listener) => listener(event));

describe('the received pages feed', () => {
  test('reads again when the event stream first connects after a failed first read, and keeps rows when a later read fails', async () => {
    reads.push(async () => { throw new Error('server not up yet'); });
    reads.push(async () => [page]);
    ensureReceivedPagesFeed(false);
    await settle();
    expect(useReceivedPagesStore.getState()).toMatchObject({ pages: null, error: 'server not up yet' });

    emit({ type: 'event-stream-ready' });
    await settle();
    expect(useReceivedPagesStore.getState().pages).toHaveLength(1);

    reads.push(async () => { throw new Error('offline'); });
    emit({ type: 'received-page-changed', receivedId: 'rp_1' });
    await settle();
    expect(useReceivedPagesStore.getState()).toMatchObject({ error: 'offline' });
    expect(useReceivedPagesStore.getState().pages).toHaveLength(1);
  });

  test('counts only account pages that are waiting for this person and not archived, and removes them on answer or withdrawal', async () => {
    const plan: ReceivedPageItem = {
      ...page, receivedId: 'ra_plan', title: 'Migration plan', kind: 'plan', via: 'account',
      sender: { label: 'Alex', contact: 'confirmed' },
    };
    const question = { ...plan, receivedId: 'ra_question', title: 'Which branch?', kind: 'questionnaire' };
    const readOnly = { ...plan, receivedId: 'ra_read', wantsAnswer: false };
    const expired = { ...plan, receivedId: 'ra_expired', expiresAt: Date.now() - 1000 };
    const archived = { ...plan, receivedId: 'ra_archived', archivedAt: 5 };
    const change = async (pages: ReceivedPageItem[]) => {
      reads.push(async () => pages);
      emit({ type: 'received-page-changed', receivedId: plan.receivedId });
      await settle();
      return useReceivedPagesStore.getState();
    };

    ensureReceivedPagesFeed(false);
    let state = await change([plan, question, readOnly, expired, archived, page]);
    expect(state.waitingForAnswer.map(({ title }) => title)).toEqual(['Migration plan', 'Which branch?']);
    expect(countWaitingReceivedPages(state)).toBe(2);

    reads.push(async () => { throw new Error('offline'); });
    emit({ type: 'received-page-changed', receivedId: plan.receivedId });
    await settle();
    expect(countWaitingReceivedPages(useReceivedPagesStore.getState())).toBe(2);

    const answered = { ...plan, answer: { summary: 'Approved', submittedAt: Date.now() } };
    state = await change([answered, question, readOnly, expired, page]);
    expect(state.waitingForAnswer.map(({ receivedId }) => receivedId)).toEqual([question.receivedId]);
    expect(countWaitingReceivedPages(state)).toBe(1);

    state = await change([answered, { ...question, status: 'cancelled' }, readOnly, expired, page]);
    expect(state.waitingForAnswer).toEqual([]);
    expect(countWaitingReceivedPages(state)).toBe(0);
    expect(state.pages).toHaveLength(5);
  });
});
