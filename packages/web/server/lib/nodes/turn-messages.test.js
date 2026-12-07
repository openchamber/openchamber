import { describe, expect, it } from 'vitest';

import { TURN_STAMP_FIELD, createTurnMessages, turnOfStamp } from './turn-messages.js';

let sequence = 0;
const wire = (type, sessionID, extra = {}) => ({ id: `evt_${sequence += 1}`, type, created: 1, data: { sessionID, ...extra } });
const enqueued = (sessionID, inboxID, type = 'user', metadata = undefined) => wire('session.inbox.enqueued', sessionID, { inboxID, item: { type, payload: { text: 'x', metadata } } });
const report = (sessionID, inboxID) => enqueued(sessionID, inboxID, 'synthetic', { source: 'subagent', childID: 'ses_child' });
const delivered = (sessionID, inboxID) => wire('session.inbox.delivered', sessionID, { inboxID });
const started = (sessionID) => wire('session.execution.started', sessionID);
const succeeded = (sessionID) => wire('session.execution.succeeded', sessionID);
const stampOf = (payload) => turnOfStamp(payload.data[TURN_STAMP_FIELD]);

const run = (turns, sessionID, items) => {
  turns.stamp(started(sessionID));
  for (const inboxID of items) turns.stamp(delivered(sessionID, inboxID));
  return turns.stamp(succeeded(sessionID));
};

describe('turn stamps', () => {
  it('stamps an execution\'s end with the last user message delivered inside it and the end event\'s own id', () => {
    const turns = createTurnMessages();
    turns.stamp(enqueued('ses_1', 'msg_1'));
    turns.stamp(enqueued('ses_1', 'msg_steer'));
    const end = run(turns, 'ses_1', ['msg_1', 'msg_steer']);
    expect(stampOf(end)).toEqual({ messageId: 'msg_steer', turnId: end.id });
  });

  it('counts a delivered item whose enqueue it missed as the turn\'s message', () => {
    const turns = createTurnMessages();
    expect(stampOf(run(turns, 'ses_1', ['msg_unseen'])).messageId).toBe('msg_unseen');
  });

  it('carries the last answered message into an execution that only took a subagent\'s report, and nothing into one that took other input', () => {
    const turns = createTurnMessages();
    turns.stamp(enqueued('ses_1', 'msg_1'));
    run(turns, 'ses_1', ['msg_1']);
    turns.stamp(report('ses_1', 'rep_1'));
    expect(stampOf(run(turns, 'ses_1', ['rep_1'])).messageId).toBe('msg_1');
    turns.stamp(enqueued('ses_1', 'syn_note', 'synthetic', { source: 'goal' }));
    expect(stampOf(run(turns, 'ses_1', ['syn_note'])).messageId).toBeNull();
    turns.stamp(enqueued('ses_1', 'compaction_1', 'compaction'));
    expect(stampOf(run(turns, 'ses_1', ['compaction_1'])).messageId).toBeNull();
    turns.stamp(report('ses_2', 'rep_2'));
    expect(stampOf(run(turns, 'ses_2', ['rep_2'])).messageId).toBeNull();
  });

  it('leaves an end unstamped when it never saw the execution start', () => {
    const turns = createTurnMessages();
    const end = turns.stamp(succeeded('ses_1'));
    expect(end.data[TURN_STAMP_FIELD]).toBeUndefined();
    expect(turnOfStamp(undefined)).toBeNull();
  });
});

describe('admissions', () => {
  it('holds a session\'s turn decision until every hub admission in it is recorded', async () => {
    const turns = createTurnMessages();
    const first = turns.admit('ses_1');
    const second = turns.admit('ses_1');
    let settled = false;
    const waiting = turns.whenAdmitted('ses_1').then(() => { settled = true; });
    first.done();
    await Promise.resolve();
    expect(settled).toBe(false);
    second.done();
    await waiting;
    expect(settled).toBe(true);
    await turns.whenAdmitted('ses_other');
  });
});
