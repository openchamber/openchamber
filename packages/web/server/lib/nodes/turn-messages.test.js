import { describe, expect, it } from 'vitest';

import { createTurnMessages } from './turn-messages.js';

const wire = (type, sessionID, inboxID, item) => ({ id: `evt_${type}_${inboxID}`, type, created: 1, data: item ? { sessionID, inboxID, item } : { sessionID, inboxID } });
const enqueued = (sessionID, inboxID, type = 'user') => wire('session.inbox.enqueued', sessionID, inboxID, { type, payload: { text: 'x' } });
const delivered = (sessionID, inboxID) => wire('session.inbox.delivered', sessionID, inboxID);

describe('createTurnMessages', () => {
  it('names the user message a turn answers: the last one OpenCode delivered into it', () => {
    const turns = createTurnMessages();
    expect(turns.turnMessageOf('ses_1')).toBeNull();
    turns.observe(enqueued('ses_1', 'msg_1'));
    expect(turns.turnMessageOf('ses_1')).toBeNull();
    turns.observe(delivered('ses_1', 'msg_1'));
    expect(turns.turnMessageOf('ses_1')).toBe('msg_1');

    turns.observe(enqueued('ses_1', 'msg_queued'));
    expect(turns.turnMessageOf('ses_1')).toBe('msg_1');
    turns.observe(enqueued('ses_1', 'compaction_1', 'compaction'));
    turns.observe(delivered('ses_1', 'compaction_1'));
    expect(turns.turnMessageOf('ses_1')).toBe('msg_1');
    turns.observe(delivered('ses_1', 'msg_queued'));
    expect(turns.turnMessageOf('ses_1')).toBe('msg_queued');
    expect(turns.turnMessageOf('ses_2')).toBeNull();
  });
});
