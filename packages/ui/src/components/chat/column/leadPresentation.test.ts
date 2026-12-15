import { expect, test } from 'bun:test';
import { leadPresentation, outcome, retainSummary, summaryDeadline } from './leadPresentation';
import type { LeadDirection, OverviewState } from './useOverview';

const direction: LeadDirection = {
  id: 'chat', title: 'Chat is ready', goal: null, line: 'Waiting for review', state: 'closed',
  results: ['Chat is ready', 'History is available'], closedAt: 20, updatedAt: 20,
  sessions: [], decisions: [], pools: [], evidence: [],
  stats: { agents: 1, activeAgents: 0, activeMs: 100, tokens: null, cost: null,
    coverage: { agents: 'complete', activeAgents: 'complete', activeMs: 'partial', tokens: 'unknown', cost: 'unknown' } },
};
const data: NonNullable<OverviewState['data']> = {
  sessionId: 'lead', directions: [direction], stale: false, summary: 'Waiting for review', summaryAt: 30,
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

test('a fresh summary wins over identical news and a closed direction takes precedence over old news', () => {
  const news = [{ text: 'Waiting for review', at: 5 }, { text: 'Chat is ready', at: 20 }];
  expect(leadPresentation({ ...data, summary: 'Chat is ready' }, news).summary).toBe('Chat is ready');
  expect(leadPresentation({ ...data, summary: '' }, news.slice(0, 1)).fallback).toBe('Chat is ready');
});

test('only the newest digest update leads when there is no current summary or direction', () => {
  const news = [{ text: 'Waiting', at: 10 }, { text: 'Published', at: 40 }];
  expect(leadPresentation({ ...data, summary: '', directions: [] }, news))
    .toMatchObject({ fallback: 'Published', at: 40, updates: ['Waiting'] });
});

test('the current direction owns its line even when the digest repeats it as news', () => {
  const active = { ...direction, state: 'active' as const, closedAt: null, line: 'Checking keyboard access' };
  const fields = leadPresentation({ ...data, directions: [active], summary: '' }, [{ text: active.line, at: 40 }]);
  expect(fields).toMatchObject({ summary: '', fallback: '', updates: [] });
  expect(outcome(active)[0]).toBe(active.line);
});

test('completed work keeps accumulated results in order even when one is also the title', () => {
  expect(outcome(direction)).toEqual(direction.results);
  expect(outcome({ ...direction, state: 'active', line: 'Chat is ready' })).toEqual(direction.results);
});
