import { EventEmitter } from 'node:events';

import { describe, expect, it } from 'vitest';

import { markHubRequest } from '../upstreams/own-origin.js';
import { MACHINE_PUSH_WAIT_MS, VIA_MESSAGE_HEADER, admittedSessionOf, createTurnPushGate, createViaRecorder, decideTurnPush, viaOf } from './push-rule.js';

const HUB = 'hub-server-id-0001';
const via = (notified = null, hub = HUB) => ({ hub, messageId: 'msg_1', notified });

describe('decideTurnPush', () => {
  const decide = (side, mark, turnMessageId = 'msg_1') => decideTurnPush({ side, via: mark, ownServerId: side === 'hub' ? HUB : null, turnMessageId });

  it('a hub-prompted turn: the hub sends, the machine waits for it', () => {
    expect(decide('hub', via())).toBe('send');
    expect(decide('machine', via())).toBe('wait');
    expect(decide('hub', via(null, 'another-hub-000001'))).toBe('skip');
    expect(decide('hub', via('machine'))).toBe('skip');
    expect(decide('machine', via('hub'))).toBe('skip');
  });

  it('a machine-prompted turn: the machine sends at once, the hub stays quiet', () => {
    expect(decide('machine', null)).toBe('send');
    expect(decide('hub', null)).toBe('skip');
    expect(decide('machine', via(), 'msg_own')).toBe('send');
    expect(decide('hub', via(), 'msg_own')).toBe('skip');
  });

  it('a hub prompt that waits behind a machine turn claims only its own turn', () => {
    const queuedBehind = { hub: HUB, messageId: 'msg_next', notified: null };
    expect(decide('hub', queuedBehind, 'msg_running')).toBe('skip');
    expect(decide('machine', queuedBehind, 'msg_running')).toBe('send');
    expect(decide('hub', queuedBehind, 'msg_next')).toBe('send');
  });

  it('a mark without a message, or a turn whose message is unknown, claims nothing', () => {
    expect(decide('hub', { hub: HUB, messageId: null, notified: null })).toBe('skip');
    expect(decide('machine', { hub: HUB, messageId: null, notified: null })).toBe('send');
    expect(decide('hub', via(), null)).toBe('skip');
    expect(decide('machine', via(), null)).toBe('send');
  });

  it('reads the mark from session metadata, a missing notified as null', () => {
    expect(viaOf({ openchamber: { via: { hub: HUB, messageId: 'm' } } })).toEqual({ hub: HUB, messageId: 'm', notified: null });
    expect(viaOf({ openchamber: {} })).toBeNull();
    expect(viaOf(undefined)).toBeNull();
  });
});

const gate = ({ local = null, later = local, node = null, waits = [] } = {}) => {
  const marks = [];
  let reads = 0;
  const run = createTurnPushGate({
    ownServerId: async () => HUB,
    readLocalVia: async () => (reads++ === 0 ? local : later),
    markLocal: async (sessionId, notified) => { marks.push({ side: 'machine', sessionId, notified }); },
    readNodeVia: async () => node,
    markNode: async (nodeId, sessionId, notified) => { marks.push({ side: 'hub', nodeId, sessionId, notified }); },
    wait: async (ms) => { waits.push(ms); },
    logger: { warn: () => undefined },
  });
  return { run, marks, waits };
};

describe('createTurnPushGate', () => {
  it('lets the hub push for a machine session it carried and then marks it', async () => {
    const { run, marks } = gate({ node: via() });
    const after = await run('ses_1', 'node:a1b2c3d4e5f6', 'msg_1');
    expect(after).not.toBeNull();
    await after();
    expect(marks).toEqual([{ side: 'hub', nodeId: 'a1b2c3d4e5f6', sessionId: 'ses_1', notified: 'hub' }]);
  });

  it('keeps the hub quiet when the machine already pushed', async () => {
    expect(await gate({ node: via('machine') }).run('ses_1', 'node:a1b2c3d4e5f6', 'msg_1')).toBeNull();
  });

  it('has the machine wait 30 seconds and push only when the hub did not', async () => {
    const quiet = gate({ local: via(), later: via() });
    const after = await quiet.run('ses_1', null, 'msg_1');
    expect(quiet.waits).toEqual([MACHINE_PUSH_WAIT_MS]);
    await after();
    expect(quiet.marks).toEqual([{ side: 'machine', sessionId: 'ses_1', notified: 'machine' }]);

    const answered = gate({ local: via(), later: via('hub') });
    expect(await answered.run('ses_1', null, 'msg_1')).toBeNull();
    expect(answered.marks).toEqual([]);
  });

  it('pushes at once for a prompt sent on the machine itself and for a space', async () => {
    const own = gate({ local: null });
    expect(await own.run('ses_1', null, 'msg_1')).not.toBeNull();
    expect(own.waits).toEqual([]);
    expect(await gate().run('ses_1', 'a1b2c3d4e5f6', 'msg_1')).not.toBeNull();
  });
});

describe('createViaRecorder', () => {
  const request = (path, body, headers = {}) => Object.assign(new EventEmitter(), { method: 'POST', path, url: path, body, headers });
  const response = (statusCode) => Object.assign(new EventEmitter(), { statusCode });

  it('finds the prompt routes, not the queue', () => {
    expect(admittedSessionOf('POST', '/api/session/ses_1/prompt')).toBe('ses_1');
    expect(admittedSessionOf('POST', '/api/session/ses_1/command')).toBe('ses_1');
    expect(admittedSessionOf('POST', '/api/message-queue/sessions/ses_1/items')).toBeNull();
    expect(admittedSessionOf('GET', '/api/session/ses_1/prompt')).toBeNull();
  });

  it('records the hub and the message of a prompt it carried, and nothing for a local one', async () => {
    const writes = [];
    const recorder = createViaRecorder({ writeVia: async (sessionId, value) => { writes.push({ sessionId, value }); }, logger: { warn: () => undefined } });
    const send = (req, statusCode) => {
      const res = response(statusCode);
      recorder(req, res, () => undefined);
      res.emit('finish');
    };
    const fromHub = request('/api/session/ses_1/prompt', undefined, { [VIA_MESSAGE_HEADER]: 'msg_9' });
    markHubRequest(fromHub, HUB);
    send(fromHub, 204);
    const refused = request('/api/session/ses_3/prompt', undefined, { [VIA_MESSAGE_HEADER]: 'msg_10' });
    markHubRequest(refused, HUB);
    send(refused, 409);
    send(request('/api/session/ses_2/prompt', { id: 'msg_local' }, { [VIA_MESSAGE_HEADER]: 'forged' }), 200);
    await new Promise((resolve) => { setImmediate(resolve); });
    expect(writes).toEqual([{ sessionId: 'ses_1', value: { hub: HUB, messageId: 'msg_9', notified: null } }]);
  });
});
