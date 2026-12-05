import { describe, expect, it } from 'vitest';

import { TURN_STAMP_FIELD, createTurnMessages, turnMessageFromLog, turnMessageOfStamp } from './turn-messages.js';

const wire = (type, sessionID, extra = {}) => ({ id: `evt_${type}`, type, created: 1, data: { sessionID, ...extra } });
const enqueued = (sessionID, inboxID, type = 'user') => wire('session.inbox.enqueued', sessionID, { inboxID, item: { type, payload: { text: 'x' } } });
const delivered = (sessionID, inboxID) => wire('session.inbox.delivered', sessionID, { inboxID });
const started = (sessionID) => wire('session.execution.started', sessionID);
const succeeded = (sessionID) => wire('session.execution.succeeded', sessionID);
const stampOf = (payload) => turnMessageOfStamp(payload.data[TURN_STAMP_FIELD]);

describe('turn stamps', () => {
  it('stamps an execution\'s end with the last user message delivered inside that execution', () => {
    const turns = createTurnMessages();
    turns.stamp(enqueued('ses_1', 'msg_1'));
    turns.stamp(started('ses_1'));
    turns.stamp(delivered('ses_1', 'msg_1'));
    turns.stamp(enqueued('ses_1', 'msg_steer'));
    turns.stamp(delivered('ses_1', 'msg_steer'));
    expect(stampOf(turns.stamp(succeeded('ses_1')))).toEqual({ known: true, messageId: 'msg_steer' });
  });

  it('gives an execution no message when only a background result or a compaction started it, never the earlier one', () => {
    const turns = createTurnMessages();
    turns.stamp(enqueued('ses_1', 'msg_1'));
    turns.stamp(started('ses_1'));
    turns.stamp(delivered('ses_1', 'msg_1'));
    turns.stamp(succeeded('ses_1'));
    turns.stamp(enqueued('ses_1', 'syn_report', 'synthetic'));
    turns.stamp(started('ses_1'));
    turns.stamp(delivered('ses_1', 'syn_report'));
    expect(stampOf(turns.stamp(succeeded('ses_1')))).toEqual({ known: true, messageId: null });
  });

  it('leaves the end unstamped when it never saw the execution start, so the log decides', () => {
    const turns = createTurnMessages();
    turns.stamp(enqueued('ses_1', 'msg_1'));
    turns.stamp(delivered('ses_1', 'msg_1'));
    const end = turns.stamp(succeeded('ses_1'));
    expect(end.data[TURN_STAMP_FIELD]).toBeUndefined();
    expect(turnMessageOfStamp(undefined)).toEqual({ known: false });
  });

  it('keeps the stamp with the end event, whatever the next execution does afterwards', () => {
    const turns = createTurnMessages();
    turns.stamp(enqueued('ses_1', 'msg_1'));
    turns.stamp(enqueued('ses_1', 'msg_2'));
    turns.stamp(started('ses_1'));
    turns.stamp(delivered('ses_1', 'msg_1'));
    const firstEnd = turns.stamp(succeeded('ses_1'));
    turns.stamp(started('ses_1'));
    turns.stamp(delivered('ses_1', 'msg_2'));
    expect(stampOf(firstEnd)).toEqual({ known: true, messageId: 'msg_1' });
  });
});

describe('turnMessageFromLog', () => {
  const entry = (id, type) => ({ id, type });

  it('reads the user message the latest execution answered from the durable log, newest first', () => {
    expect(turnMessageFromLog([entry('i2', 'idle'), entry('a2', 'assistant'), entry('u2', 'user'), entry('i1', 'idle'), entry('u1', 'user')])).toBe('u2');
    expect(turnMessageFromLog([entry('a3', 'assistant'), entry('u3', 'user'), entry('i2', 'idle'), entry('a2', 'assistant'), entry('u2', 'user'), entry('i1', 'idle')])).toBe('u2');
  });

  it('finds none when the latest execution answered no user message, and never reaches past its start', () => {
    expect(turnMessageFromLog([entry('i2', 'idle'), entry('a2', 'assistant'), entry('s2', 'synthetic'), entry('i1', 'idle'), entry('u1', 'user')])).toBeNull();
    expect(turnMessageFromLog(null)).toBeNull();
  });
});
