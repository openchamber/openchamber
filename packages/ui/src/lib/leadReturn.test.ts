import { describe, expect, test } from 'bun:test';

import type { Message, Metadata } from '@/lib/opencode/model';
import { leadReturnText, readLeadReturn } from './leadReturn';
import { leadConversation } from './leadConversation';

const MINUTE = 60_000;
const NOW = 1_000 * MINUTE;

const user = (minutesAgo: number): Message => ({ id: `u${minutesAgo}`, sessionID: 's', role: 'user', time: { created: NOW - minutesAgo * MINUTE } });
const synthetic = (minutesAgo: number, metadata: Metadata): Message => ({
  id: `s${minutesAgo}`, sessionID: 's', role: 'synthetic', time: { created: NOW - minutesAgo * MINUTE }, text: 'x', metadata,
});
const report = (minutesAgo: number, source = 'openchamber-session') => synthetic(minutesAgo, { source });
const waitingNote = (minutesAgo: number) => synthetic(minutesAgo, { source: 'openchamber-session', state: 'completed', status: 'waiting' });
const reply = (minutesAgo: number): Message => ({
  id: `a${minutesAgo}`, sessionID: 's', role: 'assistant', agent: 'build', providerID: 'fixture', modelID: 'stub', finish: 'stop',
  time: { created: NOW - minutesAgo * MINUTE + 1, completed: NOW - minutesAgo * MINUTE + 2 },
});

describe('lead return', () => {
  test('keeps both digest exchanges around a session dispatch, its commands and a strategy review', () => {
    const answer = (minutesAgo: number) => synthetic(minutesAgo, {
      openchamberLeadAnswer: { answers: [{ question: 'Which?', answer: 'First' }], suggestions: [] },
    });
    const first = answer(200);
    const second = answer(40);
    const sent = { ...user(150), metadata: { openchamber: { promptedBy: { sessionID: 'child' } } } };
    const messages = [
      first, reply(199), report(180), reply(179), sent, reply(149), report(140, 'shell'), reply(139),
      report(130, 'openchamber-strategy'), reply(129), report(120, 'openchamber-publish-reminder'), reply(119), second, reply(39), report(38, 'openchamber-watch'), reply(37),
    ];
    expect(leadConversation(messages.map((info) => ({ info, parts: [] }))).messages.map(({ info }) => info))
      .toEqual([first, reply(199), second, reply(39)]);
    expect(readLeadReturn(messages.slice(0, -4), 0, NOW)?.turns).toBe(5);
    expect(readLeadReturn(messages, 0, NOW)?.turns).toBe(1);
  });

  test('a report inside a human run does not take its final answer, while a new human prompt takes over a background run', () => {
    const step: Message = { ...reply(180), role: 'assistant', agent: 'build', providerID: 'fixture', modelID: 'stub', finish: 'tool-calls' };
    const messages = [user(200), step, report(179, 'openchamber-pool'), reply(170), report(160), reply(150), user(140), reply(130)];
    expect(leadConversation(messages.map((info) => ({ info, parts: [] }))).messages.map(({ info }) => info.id))
      .toEqual(['u200', 'a180', 'a170', 'u140', 'a130']);
  });
  test('counts the turns something else started since the user last wrote, once they have been away over half an hour', () => {
    const messages = [
      user(300), report(200), reply(200), user(120), report(90), reply(90), report(60, 'shell'), reply(60),
      report(40, 'openchamber-wait'), reply(40), synthetic(20, { source: 'openchamber-pr-watch' }), reply(20),
    ];
    expect(readLeadReturn(messages, 2, NOW)).toEqual({ awayMinutes: 120, turns: 4, atLeast: false, questions: 2 });
  });

  test('inputs that arrive together run one turn, whatever their status, and inputs no reply followed count for nothing', () => {
    const approval = synthetic(60, { source: 'openchamber-session', state: 'completed', status: 'waiting', resume: true });
    const messages = [
      user(300), waitingNote(100), waitingNote(95), report(90), report(89, 'shell'), reply(89),
      approval, reply(60), waitingNote(30), report(25),
    ];
    expect(readLeadReturn(messages, 0, NOW)).toEqual({ awayMinutes: 300, turns: 2, atLeast: false, questions: 0 });
    expect(readLeadReturn([user(300), waitingNote(100), waitingNote(50)], 0, NOW)).toBeNull();
  });

  test('says nothing when the user wrote recently, or nothing ran on its own since', () => {
    expect(readLeadReturn([user(29), report(10), reply(10)], 0, NOW)).toBeNull();
    expect(readLeadReturn([report(200), reply(200), user(120)], 0, NOW)).toBeNull();
  });

  test('an answer sent from the digest is the user writing', () => {
    const answer = synthetic(10, { openchamberLeadAnswer: { answers: [{ question: 'Q', answer: 'Yes' }], suggestions: [] } });
    expect(readLeadReturn([user(300), report(200), reply(200), answer], 0, NOW)).toBeNull();
    expect(readLeadReturn([user(300), report(200), reply(200), synthetic(100, { openchamberLeadAnswer: { question: 'Q', answer: 'Yes' } }), report(50), reply(50)], 0, NOW))
      .toEqual({ awayMinutes: 100, turns: 1, atLeast: false, questions: 0 });
  });

  test('a session result the run picks up while it works is part of the user\'s turn, and one after the answer is a turn', () => {
    const result = (minutesAgo: number) => synthetic(minutesAgo, { source: 'openchamber-session', sessionID: 'ses_child', state: 'completed' });
    const working: Message = {
      id: 'a250', sessionID: 's', role: 'assistant', agent: 'build', providerID: 'fixture', modelID: 'stub', finish: 'tool-calls',
      time: { created: NOW - 250 * MINUTE, completed: NOW - 250 * MINUTE + 1 },
    };
    expect(readLeadReturn([user(300), working, result(240), reply(230)], 0, NOW)).toBeNull();
    expect(readLeadReturn([user(300), working, result(240), reply(230), result(100), reply(100)], 0, NOW))
      .toEqual({ awayMinutes: 300, turns: 1, atLeast: false, questions: 0 });
  });

  test('a window that does not reach the user\'s last message gives lower bounds', () => {
    expect(readLeadReturn([report(90), reply(90), report(45), reply(45)], 1, NOW)).toEqual({ awayMinutes: 90, turns: 2, atLeast: true, questions: 1 });
  });

  test('tells the lead how long, how many turns and how many questions, and leaves the questions out when none wait', () => {
    expect(leadReturnText({ awayMinutes: 120, turns: 3, atLeast: false, questions: 2 })).toBe(
      'The user is back after about 2 hours. Since their last message this session ran 3 turns on its own. '
      + 'Those turns are in Activity. Do not assume the user has read them. '
      + '2 questions wait on them in the digest. Answer from your brief and digest, and restate in this reply whatever they need from those turns.',
    );
    const bounded = leadReturnText({ awayMinutes: 45, turns: 1, atLeast: true, questions: 0 });
    expect(bounded).toContain('back after at least 45 minutes.');
    expect(bounded).toContain('ran at least 1 turn on its own.');
    expect(bounded).not.toContain('digest. Answer');
    expect(bounded).not.toContain('wait on them');
  });
});
