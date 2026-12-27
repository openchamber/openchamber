import { expect, test } from 'bun:test';
import { leadPresentation, retainSummary, summaryDeadline } from './leadPresentation';
import type { OverviewState } from './useOverview';

const data: NonNullable<OverviewState['data']> = {
  sessionId: 'lead', stale: false, summary: 'Waiting for review', summaryAt: 30,
  decisions: [], pools: [], evidence: [], nextBefore: null,
  refresh: { running: false, needed: false, nextAllowedAt: null, error: null },
  strategy: { enabled: false, running: false, error: null, lastReviewAt: null },
};

test('a failed generation schedules its cooldown, but a due or stale response cannot rearm an immediate retry', () => {
  const page = { ...data, refresh: { ...data.refresh, needed: true, error: 'failed' as const, nextAllowedAt: 900_000 } };
  expect(summaryDeadline(page, 899_999)).toBe(900_000);
  expect(summaryDeadline(page, 900_000)).toBeNull();
  expect(summaryDeadline({ ...page, stale: true }, 899_999)).toBeNull();
  expect(summaryDeadline({ ...page, refresh: { ...page.refresh, needed: false } }, 899_999)).toBeNull();
});

test('background changes leave the last successful text and timestamp in place until replacement', () => {
  const running = { ...data, summaryOutdated: true, refresh: { ...data.refresh, running: true, needed: true } };
  const failure = retainSummary(running, { ...data, stale: true, summary: '', summaryAt: null,
    refresh: { ...data.refresh, error: 'unavailable', needed: true, nextAllowedAt: 100 } });
  for (const page of [running, failure]) {
    expect(leadPresentation(page, [{ text: data.summary, at: 35 }]))
      .toMatchObject({ summary: data.summary, at: 30, fallback: '', updates: [] });
  }
  const success = retainSummary(failure, { ...data, summary: 'Published', summaryAt: 50 });
  expect(leadPresentation(retainSummary(success, data), [])).toMatchObject({ summary: 'Published', at: 50 });
  expect(retainSummary(success, { ...failure, sessionId: 'other', summary: '', summaryAt: null }).summary).toBe('');
});

test('a current summary wins over news, and the newest news leads only while there is none', () => {
  const news = [{ text: 'Waiting', at: 10 }, { text: 'Published', at: 40 }];
  expect(leadPresentation(data, news)).toMatchObject({ summary: 'Waiting for review', at: 30, fallback: '', updates: ['Published', 'Waiting'] });
  expect(leadPresentation({ ...data, summary: '' }, news)).toMatchObject({ fallback: 'Published', at: 40, updates: ['Waiting'] });
});
