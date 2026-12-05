import { EventEmitter } from 'node:events';

import { describe, expect, it } from 'vitest';

import { markHubRequest } from '../upstreams/own-origin.js';
import { MACHINE_PUSH_WAIT_MS, admittedSessionOf, createTurnPushGate, createViaRecorder, decideTurnPush, viaOf } from './push-rule.js';

const HUB = 'hub-server-id-0001';
const via = (notified = null, hub = HUB) => ({ hub, messageId: 'msg_1', notified });

describe('decideTurnPush', () => {
  it('has the hub send only for a turn it carried and nobody announced', () => {
    expect(decideTurnPush({ side: 'hub', via: via(), ownServerId: HUB })).toBe('send');
    expect(decideTurnPush({ side: 'hub', via: via(null, 'another-hub-000001'), ownServerId: HUB })).toBe('skip');
    expect(decideTurnPush({ side: 'hub', via: via('machine'), ownServerId: HUB })).toBe('skip');
    expect(decideTurnPush({ side: 'hub', via: null, ownServerId: HUB })).toBe('skip');
  });

  it('has the machine send at once for its own prompt and wait for a hub\'s', () => {
    expect(decideTurnPush({ side: 'machine', via: null, ownServerId: null })).toBe('send');
    expect(decideTurnPush({ side: 'machine', via: via(), ownServerId: null })).toBe('wait');
    expect(decideTurnPush({ side: 'machine', via: via('hub'), ownServerId: null })).toBe('skip');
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
    const after = await run('ses_1', 'node:a1b2c3d4e5f6');
    expect(after).not.toBeNull();
    await after();
    expect(marks).toEqual([{ side: 'hub', nodeId: 'a1b2c3d4e5f6', sessionId: 'ses_1', notified: 'hub' }]);
  });

  it('keeps the hub quiet when the machine already pushed', async () => {
    expect(await gate({ node: via('machine') }).run('ses_1', 'node:a1b2c3d4e5f6')).toBeNull();
  });

  it('has the machine wait 30 seconds and push only when the hub did not', async () => {
    const quiet = gate({ local: via(), later: via() });
    const after = await quiet.run('ses_1', null);
    expect(quiet.waits).toEqual([MACHINE_PUSH_WAIT_MS]);
    await after();
    expect(quiet.marks).toEqual([{ side: 'machine', sessionId: 'ses_1', notified: 'machine' }]);

    const answered = gate({ local: via(), later: via('hub') });
    expect(await answered.run('ses_1', null)).toBeNull();
    expect(answered.marks).toEqual([]);
  });

  it('pushes at once for a prompt sent on the machine itself and for a space', async () => {
    const own = gate({ local: null });
    expect(await own.run('ses_1', null)).not.toBeNull();
    expect(own.waits).toEqual([]);
    expect(await gate().run('ses_1', 'a1b2c3d4e5f6')).not.toBeNull();
  });
});

describe('createViaRecorder', () => {
  const request = (path, body) => Object.assign(new EventEmitter(), { method: 'POST', path, url: path, body });
  const response = (statusCode) => Object.assign(new EventEmitter(), { statusCode });

  it('finds the admission routes', () => {
    expect(admittedSessionOf('POST', '/api/session/ses_1/prompt')).toBe('ses_1');
    expect(admittedSessionOf('POST', '/api/session/ses_1/command')).toBe('ses_1');
    expect(admittedSessionOf('POST', '/api/message-queue/sessions/ses_1/items')).toBe('ses_1');
    expect(admittedSessionOf('GET', '/api/session/ses_1/prompt')).toBeNull();
  });

  it('records the hub that carried an admitted prompt, and clears the mark for a local one', async () => {
    const writes = [];
    const recorder = createViaRecorder({ writeVia: async (sessionId, value) => { writes.push({ sessionId, value }); }, readVia: async () => via('hub'), logger: { warn: () => undefined } });
    const fromHub = request('/api/session/ses_1/prompt', { messageID: 'msg_9' });
    markHubRequest(fromHub, HUB);
    const hubResponse = response(204);
    recorder(fromHub, hubResponse, () => undefined);
    hubResponse.emit('finish');
    const local = request('/api/session/ses_2/prompt', {});
    const localResponse = response(200);
    recorder(local, localResponse, () => undefined);
    localResponse.emit('finish');
    await new Promise((resolve) => { setImmediate(resolve); });
    expect(writes).toEqual([
      { sessionId: 'ses_1', value: { hub: HUB, messageId: 'msg_9', notified: null } },
      { sessionId: 'ses_2', value: null },
    ]);
  });
});
