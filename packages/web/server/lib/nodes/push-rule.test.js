import { EventEmitter } from 'node:events';

import { describe, expect, it } from 'vitest';

import { markHubRequest } from '../upstreams/own-origin.js';
import { mergeMetadataPatch } from '../openchamber-sessions/session-metadata-store.js';
import { MACHINE_PUSH_WAIT_MS, MAX_TURN_MARKS, VIA_MESSAGE_HEADER, admissionPatch, admittedSessionOf, createTurnPushGate, createViaRecorder, decideTurnPush, deliveryPatch, viaOf } from './push-rule.js';

const HUB = 'hub-server-id-0001';

const store = (metadata = {}) => {
  let current = metadata;
  return {
    read: () => current,
    write: (patch) => { current = mergeMetadataPatch(current, patch); },
  };
};
const carried = (messageIds, at = 1) => messageIds.reduce((metadata, messageId, index) => mergeMetadataPatch(metadata, admissionPatch(metadata, messageId, HUB, at + index)), {});

describe('turn marks', () => {
  it('keeps one mark per carried message, so a second hub prompt leaves the first turn\'s mark alone', () => {
    const metadata = carried(['msg_1', 'msg_2']);
    expect(viaOf(metadata, 'msg_1')).toEqual({ hub: HUB, messageId: 'msg_1', notified: null });
    expect(viaOf(metadata, 'msg_2')).toEqual({ hub: HUB, messageId: 'msg_2', notified: null });
    const delivered = mergeMetadataPatch(metadata, deliveryPatch('msg_1', 'hub'));
    expect(viaOf(delivered, 'msg_1').notified).toBe('hub');
    expect(viaOf(delivered, 'msg_2').notified).toBeNull();
    expect(viaOf(delivered, 'msg_other')).toBeNull();
  });

  it('keeps the newest marks only', () => {
    const ids = Array.from({ length: MAX_TURN_MARKS + 5 }, (_, index) => `msg_${index}`);
    const metadata = carried(ids);
    expect(Object.keys(metadata.openchamber.via)).toHaveLength(MAX_TURN_MARKS);
    expect(viaOf(metadata, 'msg_0')).toBeNull();
    expect(viaOf(metadata, ids.at(-1))).not.toBeNull();
  });

  it('decides by the mark of the turn\'s own message', () => {
    const decide = (side, mark) => decideTurnPush({ side, via: mark, ownServerId: side === 'hub' ? HUB : null });
    const mark = (notified = null, hub = HUB) => ({ hub, messageId: 'msg_1', notified });
    expect(decide('hub', mark())).toBe('send');
    expect(decide('machine', mark())).toBe('wait');
    expect(decide('hub', mark(null, 'another-hub-000001'))).toBe('skip');
    expect(decide('hub', mark('machine'))).toBe('skip');
    expect(decide('machine', mark('hub'))).toBe('skip');
    expect(decide('machine', null)).toBe('send');
    expect(decide('hub', null)).toBe('skip');
  });
});

const gate = ({ local = store(), node = store(), waits = [], onWait = () => undefined } = {}) => {
  const run = createTurnPushGate({
    ownServerId: async () => HUB,
    readLocalVia: async (_sessionId, messageId) => viaOf(local.read(), messageId),
    markLocal: async (_sessionId, messageId) => { local.write(deliveryPatch(messageId, 'machine')); },
    readNodeVia: async (_nodeId, _sessionId, messageId) => viaOf(node.read(), messageId),
    markNode: async (_nodeId, _sessionId, messageId) => { node.write(deliveryPatch(messageId, 'hub')); },
    wait: async (ms) => { waits.push(ms); onWait(); },
    logger: { warn: () => undefined },
  });
  return { run, waits };
};

describe('createTurnPushGate', () => {
  it('a hub-prompted turn: the hub pushes and marks that turn, the machine stays quiet', async () => {
    const machine = store(carried(['msg_1']));
    const after = await gate({ node: machine }).run('ses_1', 'node:a1b2c3d4e5f6', 'msg_1');
    await after();
    expect(viaOf(machine.read(), 'msg_1').notified).toBe('hub');
    expect(await gate({ local: machine }).run('ses_1', null, 'msg_1')).toBeNull();
  });

  it('a machine-prompted turn: the machine pushes at once, the hub stays quiet', async () => {
    const machine = store(carried(['msg_hub']));
    const own = gate({ local: machine });
    expect(await own.run('ses_1', null, 'msg_own')).not.toBeNull();
    expect(own.waits).toEqual([]);
    expect(await gate({ node: machine }).run('ses_1', 'node:a1b2c3d4e5f6', 'msg_own')).toBeNull();
  });

  it('a hub prompt waiting behind a machine turn claims only its own turn', async () => {
    const machine = store(carried(['msg_next']));
    expect(await gate({ node: machine }).run('ses_1', 'node:a1b2c3d4e5f6', 'msg_running')).toBeNull();
    expect(await gate({ local: machine }).run('ses_1', null, 'msg_running')).not.toBeNull();
  });

  it('a late delivery mark of the first turn does not silence a second hub turn', async () => {
    const machine = store(carried(['msg_1']));
    const first = await gate({ node: machine }).run('ses_1', 'node:a1b2c3d4e5f6', 'msg_1');
    machine.write(admissionPatch(machine.read(), 'msg_2', HUB, 10));
    await first();
    expect(viaOf(machine.read(), 'msg_2').notified).toBeNull();
    expect(await gate({ node: machine }).run('ses_1', 'node:a1b2c3d4e5f6', 'msg_2')).not.toBeNull();
  });

  it('has the machine wait 30 seconds and push only when the hub did not', async () => {
    const quiet = gate({ local: store(carried(['msg_1'])) });
    const after = await quiet.run('ses_1', null, 'msg_1');
    expect(quiet.waits).toEqual([MACHINE_PUSH_WAIT_MS]);
    expect(after).not.toBeNull();

    const machine = store(carried(['msg_1']));
    const answered = gate({ local: machine, onWait: () => machine.write(deliveryPatch('msg_1', 'hub')) });
    expect(await answered.run('ses_1', null, 'msg_1')).toBeNull();
  });

  it('pushes at once for a turn whose message is unknown, and for a space', async () => {
    expect(await gate().run('ses_1', null, null)).not.toBeNull();
    expect(await gate().run('ses_1', 'node:a1b2c3d4e5f6', null)).toBeNull();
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

  it('records the message id a command carries as OpenCode names it', async () => {
    const writes = [];
    const recorder = createViaRecorder({ writeVia: async (sessionId, value) => { writes.push({ sessionId, value }); }, logger: { warn: () => undefined } });
    const command = request('/api/session/ses_1/command', { name: 'review', messageID: 'msg_cmd' });
    markHubRequest(command, HUB);
    const res = response(200);
    recorder(command, res, () => undefined);
    res.emit('finish');
    await new Promise((resolve) => { setImmediate(resolve); });
    expect(writes).toEqual([{ sessionId: 'ses_1', value: { hub: HUB, messageId: 'msg_cmd', notified: null } }]);
  });

  it('records the hub and the message of a prompt it carried, and nothing for a local one', async () => {
    const writes = [];
    const recorder = createViaRecorder({ writeVia: async (sessionId, value) => { writes.push({ sessionId, value }); }, logger: { warn: () => undefined } });
    const deliver = (req, statusCode) => {
      const res = response(statusCode);
      recorder(req, res, () => undefined);
      res.emit('finish');
    };
    const fromHub = request('/api/session/ses_1/prompt', undefined, { [VIA_MESSAGE_HEADER]: 'msg_9' });
    markHubRequest(fromHub, HUB);
    deliver(fromHub, 204);
    const refused = request('/api/session/ses_3/prompt', undefined, { [VIA_MESSAGE_HEADER]: 'msg_10' });
    markHubRequest(refused, HUB);
    deliver(refused, 409);
    deliver(request('/api/session/ses_2/prompt', { id: 'msg_local' }, { [VIA_MESSAGE_HEADER]: 'forged' }), 200);
    await new Promise((resolve) => { setImmediate(resolve); });
    expect(writes).toEqual([{ sessionId: 'ses_1', value: { hub: HUB, messageId: 'msg_9', notified: null } }]);
  });
});
