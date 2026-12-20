import { describe, expect, test } from 'bun:test';

import type { Message } from '@/lib/opencode/model';
import type { LeadQuestion } from '@/lib/sessionLead';
import { EMPTY_DIGEST_DRAFT, keepDigestItems, sendsOnLastChoice, type DigestDraft } from './leadDigestDraft';
import { readLeadReplies } from './leadReplies';
import { carryMessageFold, leadHistory } from '@/sync/message-fold';
import { trackState } from './leadTracks';

const user = (at: number): Message => ({ id: `u${at}`, sessionID: 's', role: 'user', time: { created: at } });
const reply = (at: number, value: unknown): Message => ({
  id: `r${at}`, sessionID: 's', role: 'synthetic', time: { created: at }, text: 'x', metadata: JSON.parse(JSON.stringify({ openchamberLeadAnswer: value })),
});

describe('lead replies', () => {
  test('append shares the reply projection, while replacement and rewind discard obsolete answers', () => {
    const messages = [user(1), reply(2, { question: 'First?', answer: 'Yes' })];
    const first = readLeadReplies(messages, 1);
    const report = reply(3, undefined);
    const next = [...messages, report];
    carryMessageFold(messages, next, report);
    expect(readLeadReplies(next, 1)).toBe(first);
    expect(leadHistory(next).latest).toBe(report.id);
    const answer = reply(4, { question: 'Second?', answer: 'Yes' });
    const extended = [...next, answer];
    carryMessageFold(next, extended, answer);
    expect([...readLeadReplies(extended, 3).answered]).toEqual(['Second?']);
    expect([...readLeadReplies(extended, 1).answered]).toEqual(['First?', 'Second?']);
    expect([...readLeadReplies([user(1), report, answer], 1).answered]).toEqual(['Second?']);
    expect([...readLeadReplies(messages, 1).answered]).toEqual(['First?']);
  });
  test('answers sent since the digest close their questions by id, older ones by their text, and the last own message dates the news', () => {
    const replies = readLeadReplies([
      user(10),
      reply(20, { answers: [{ id: 'old', question: 'Old', answer: 'Yes' }], suggestions: [] }),
      reply(40, { answers: [{ id: 'relay', question: 'Relay', note: 'later' }], suggestions: [{ item: 'Speed up CI', accepted: false }] }),
      reply(50, { question: 'Which license?', answer: 'MIT' }),
    ], 30);
    expect([...replies.answered]).toEqual(['relay', 'Which license?']);
    expect([...replies.suggestions]).toEqual([['Speed up CI', false]]);
    expect(replies.lastOwnAt).toBe(50);
  });

  test('an answer that names the card revision hides that revision only, whenever it was sent', () => {
    const replies = readLeadReplies([
      reply(20, { answers: [{ id: 'relay', at: 5, question: 'Relay', answer: 'Keep' }], suggestions: [] }),
      reply(40, { answers: [{ id: 'docs', at: 7, question: 'Docs', note: 'later' }], suggestions: [] }),
    ], 30);
    expect([...replies.answered]).toEqual(['relay@5', 'docs@7']);
  });

  test('a session the user has not written in has no last own message', () => {
    expect(readLeadReplies([{ id: 'a', sessionID: 's', role: 'synthetic', time: { created: 5 }, text: 'report', metadata: { source: 'shell' } }], 0).lastOwnAt).toBeNull();
  });
});

describe('digest draft', () => {
  const card = (id: string, at: number): LeadQuestion => ({ id, title: id, about: '', question: '', options: [], recommended: undefined, sessionId: undefined, at });
  const draft: DigestDraft = {
    answers: new Map([['relay@1', { pick: 'Keep', note: 'until 2.5' }], ['docs@1', { pick: 'Yes', note: '' }]]),
    suggestions: new Map([['Speed up CI', true], ['Drop v1', false]]),
    sentAnswers: new Set(['ci@1']),
    sentSuggestions: new Map([['Old idea', true]]),
  };

  test('a digest write that keeps every item keeps the whole draft', () => {
    expect(keepDigestItems(draft, [card('relay', 1), card('docs', 1), card('ci', 1)], ['Speed up CI', 'Drop v1', 'Old idea'])).toBe(draft);
  });

  test('a card asked again or gone and a suggestion gone lose what was staged for them, and only those', () => {
    const next = keepDigestItems(draft, [card('relay', 1), card('docs', 9)], ['Speed up CI', 'Old idea']);
    expect([...next.answers]).toEqual([['relay@1', { pick: 'Keep', note: 'until 2.5' }]]);
    expect([...next.suggestions]).toEqual([['Speed up CI', true]]);
    expect([...next.sentAnswers]).toEqual([]);
    expect([...next.sentSuggestions]).toEqual([['Old idea', true]]);
    expect(keepDigestItems(EMPTY_DIGEST_DRAFT, [], [])).toBe(EMPTY_DIGEST_DRAFT);
  });

  test('the last choice sends once every open card has a pick or a note-only answer and every suggestion a decision', () => {
    const second = (answer: { pick?: string; note: string; noteOpen?: boolean; noteOnly?: boolean }) => ({ answers: new Map([['a@1', { pick: 'Yes', note: '' }], ['b@1', answer]]), suggestions: new Map([['CI', true]]) });
    expect(sendsOnLastChoice(second({ pick: 'No', note: 'and keep docs' }), ['a@1', 'b@1'], ['CI'])).toBe(true);
    expect(sendsOnLastChoice(second({ note: 'skip it', noteOnly: true }), ['a@1', 'b@1'], ['CI'])).toBe(true);
    expect(sendsOnLastChoice(second({ note: 'still typing', noteOpen: true }), ['a@1', 'b@1'], ['CI'])).toBe(false);
    expect(sendsOnLastChoice(second({ pick: 'No', note: '' }), ['a@1', 'b@1'], ['CI', 'Docs'])).toBe(false);
  });
});

describe('track state', () => {
  const report = (state: 'done' | 'waiting' | 'needs-decision' | 'failed') => ({ state, summary: '', waitingFor: 'CI run', minutes: 20, question: undefined, at: 7 });

  test('a child that asks the user or runs now outranks its last report, and an idle one shows what it reported', () => {
    expect(trackState(report('done'), true, { permission: true, form: false })).toEqual({ kind: 'asksYou', permission: true, form: false });
    expect(trackState(report('done'), true, null)).toEqual({ kind: 'working' });
    expect(trackState(report('waiting'), false, null)).toEqual({ kind: 'waiting', waitingFor: 'CI run', at: 7, minutes: 20 });
    expect(trackState(report('needs-decision'), false, null)).toEqual({ kind: 'needsLead' });
    expect(trackState(report('failed'), false, null)).toEqual({ kind: 'failed' });
    expect(trackState(report('done'), false, null)).toEqual({ kind: 'done' });
    expect(trackState(null, false, null)).toBeNull();
  });

});
