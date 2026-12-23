import { describe, expect, test } from 'bun:test';
import type { Metadata, Session } from '@/lib/opencode/model';
import { getSessionWork, isDoneSuggested, isReviewSuggested, isSessionInWork, isWaitingOnYou, withSessionWorkClosed, withSessionWorkState } from './sessionWorkMetadata';

// SAFETY: fixture carries the identity fields and what the work helpers read.
const session = (metadata: Metadata, idle = 100): Session => ({
  id: 'ses_1',
  projectID: 'prj',
  directory: '/repo',
  title: 't',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 200, idle },
  metadata,
} as Session);

describe('session work metadata', () => {
  test('reads membership from the stored state, and anything else as not in work', () => {
    expect(isSessionInWork(session({ openchamber: { work: { state: 'open' } } }))).toBe(true);
    expect(isSessionInWork(session({ openchamber: { work: { state: 'done' } } }))).toBe(false);
    expect(isSessionInWork(session({ openchamber: { goal: { id: 'g' } } }))).toBe(false);
    expect(isSessionInWork(session({}))).toBe(false);
    expect(isSessionInWork(null)).toBe(false);
  });

  test('shows the done hint only while it was written after the last turn ended', () => {
    expect(isDoneSuggested(session({ openchamber: { work: { state: 'open', suggestDoneAt: 150 } } }, 100))).toBe(true);
    expect(isDoneSuggested(session({ openchamber: { work: { state: 'open', suggestDoneAt: 150 } } }, 300))).toBe(false);
    expect(isDoneSuggested(session({ openchamber: { work: { state: 'done', suggestDoneAt: 150 } } }, 100))).toBe(false);
    expect(isDoneSuggested(session({ openchamber: { work: { state: 'open' } } }))).toBe(false);
  });

  test('reads a record the server opened on a sent message, done hint included', () => {
    const opened = session({ openchamber: { work: { state: 'open', openedAt: 5, openedBy: 'auto', suggestDoneAt: 150 } } }, 100);
    expect(getSessionWork(opened)).toMatchObject({ state: 'open', openedBy: 'auto' });
    expect(isDoneSuggested(opened)).toBe(true);
  });

  test('offers a review under the same freshness rule, in or out of work, and yields to a current done hint', () => {
    expect(isReviewSuggested(session({ openchamber: { reviewOffer: { at: 150 } } }, 100))).toBe(true);
    expect(isReviewSuggested(session({ openchamber: { reviewOffer: { at: 150 } } }, 300))).toBe(false);
    expect(isReviewSuggested(session({ openchamber: { work: { state: 'done' }, reviewOffer: { at: 150 } } }, 100))).toBe(true);
    expect(isReviewSuggested(session({ openchamber: { work: { state: 'open', suggestDoneAt: 150 }, reviewOffer: { at: 150 } } }, 100))).toBe(false);
  });

  test('a reply waits for the reader until a turn ends after it or a goal drives the session', () => {
    const turnSigns = { forMessageID: 'msg_a', at: 150, waits_reader: true };
    const waiting = (openchamber: Record<string, Metadata[string]> = {}, idle = 100) => session({ openchamber: { turnSigns, ...openchamber } }, idle);
    expect(isWaitingOnYou(waiting())).toBe(true);
    expect(isWaitingOnYou(waiting({ work: { state: 'open' } }))).toBe(true);
    expect(isWaitingOnYou(waiting({}, 300))).toBe(false);
    expect(isWaitingOnYou({ ...waiting(), revert: { messageID: 'msg_u' } })).toBe(false);
    const goal = (status: string) => ({ id: 'g', objective: 'o', status, tokensUsed: 0, turnsUsed: 0 });
    expect(isWaitingOnYou(waiting({ goal: goal('active') }))).toBe(false);
    expect(isWaitingOnYou(waiting({ goal: goal('blocked') }))).toBe(true);
    // Unknown and a stored no both read as not waiting.
    expect(isWaitingOnYou(session({}))).toBe(false);
    expect(isWaitingOnYou(session({ openchamber: { turnSigns: { ...turnSigns, waits_reader: false } } }))).toBe(false);
  });

  test('Done hides the sign it came after, and an older Done does not hide a newer one', () => {
    const done = (doneAt: number) => session({ openchamber: {
      turnSigns: { forMessageID: 'msg_a', at: 150, waits_reader: true },
      work: { state: 'done', doneAt },
    } });
    expect(isWaitingOnYou(done(140))).toBe(true);
    expect(isWaitingOnYou(done(150))).toBe(false);
    expect(isWaitingOnYou(done(160))).toBe(false);
  });

  test('a sign older than the last execution start does not count: a turn cut by a restart never moves time.idle', () => {
    const started = (busy?: number): Session => {
      const record = session({ openchamber: {
        work: { state: 'open', suggestDoneAt: 150 },
        turnSigns: { forMessageID: 'msg_a', at: 150, waits_reader: true },
      } });
      return { ...record, time: { ...record.time, busy } };
    };
    expect(isWaitingOnYou(started(200))).toBe(false);
    expect(isWaitingOnYou(started(150))).toBe(true);
    expect(isWaitingOnYou(started())).toBe(true);
    // The two hints keep their own rule.
    expect(isDoneSuggested(started(200))).toBe(true);
  });

  test('Done removes the sign even with a clock behind the server, and Track does not bring it back', () => {
    const turnSigns = { forMessageID: 'msg_a', at: 150, waits_reader: true };
    for (const now of [140, 160]) {
      const closed = withSessionWorkState({ openchamber: { work: { state: 'open' }, turnSigns } }, 'done', now);
      expect(closed).toEqual({ openchamber: { work: { state: 'done', doneAt: now } } });
      expect(isWaitingOnYou(session(closed))).toBe(false);
      expect(isWaitingOnYou(session(withSessionWorkState(closed, 'open', now + 1)))).toBe(false);
    }
  });

  test('the user tracks and closes; closing keeps when and by whom it opened and drops the hint', () => {
    const base: Metadata = { openchamber: { goal: { id: 'g' } } };
    const tracked = withSessionWorkState(base, 'open', 10);
    expect(tracked).toEqual({ openchamber: { goal: { id: 'g' }, work: { state: 'open', openedAt: 10, openedBy: 'user' } } });

    const hinted: Metadata = { openchamber: { work: { state: 'open', openedAt: 5, openedBy: 'jev', suggestDoneAt: 8 } } };
    const closed = withSessionWorkState(hinted, 'done', 20);
    expect(getSessionWork(session(closed))).toEqual({ state: 'done', doneAt: 20, openedAt: 5, openedBy: 'jev' });

    // Asking for the state it already has changes nothing.
    expect(withSessionWorkState(closed, 'done', 30)).toBe(closed);
  });

  test('closing for a pin closes only work that is open, and gives a session never in work no record', () => {
    const open: Metadata = { openchamber: { pinned: { at: 1 }, work: { state: 'open', openedAt: 5, openedBy: 'auto' } } };
    expect(withSessionWorkClosed(open, 9)).toEqual({ openchamber: { pinned: { at: 1 }, work: { state: 'done', doneAt: 9, openedAt: 5, openedBy: 'auto' } } });
    const never: Metadata = { openchamber: { pinned: { at: 1 } } };
    expect(withSessionWorkClosed(never, 9)).toBe(never);
    const done: Metadata = { openchamber: { work: { state: 'done', doneAt: 3 } } };
    expect(withSessionWorkClosed(done, 9)).toBe(done);
  });
});
