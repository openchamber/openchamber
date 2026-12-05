import { EventEmitter } from 'node:events';

import { describe, expect, it } from 'vitest';

import { markHubRequest } from '../upstreams/own-origin.js';
import { mergeMetadataPatch } from '../openchamber-sessions/session-metadata-store.js';
import { createTurnMessages } from './turn-messages.js';
import { MACHINE_PUSH_WAIT_MS, MAX_TURN_MARKS, VIA_MESSAGE_HEADER, admissionPatch, admittedSessionOf, createTurnPushGate, createViaRecorder, decideTurnPush, deliverOnRemote, deliverOnce, deliveryPatch, viaOf } from './push-rule.js';

const HUB = 'hub-server-id-0001';

const store = (metadata = {}) => {
  let current = metadata;
  return {
    read: () => current,
    write: (patch) => { current = mergeMetadataPatch(current, patch); },
    update: (decide) => {
      const patch = decide(current);
      if (patch) current = mergeMetadataPatch(current, patch);
    },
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

const gate = ({ local = store(), node = store(), waits = [], onWait = () => undefined, recover = null } = {}) => {
  const recovered = [];
  const gatePush = createTurnPushGate({
    ownServerId: async () => HUB,
    readLocalVia: async (_sessionId, messageId) => viaOf(local.read(), messageId),
    markLocal: async (_sessionId, messageId) => { local.update(deliverOnce(messageId, 'machine')); },
    readNodeVia: async (_nodeId, _sessionId, messageId) => viaOf(node.read(), messageId),
    markNode: async (_nodeId, _sessionId, messageId) => { node.update(deliverOnce(messageId, 'hub')); },
    recoverTurnMessage: async (sessionId, nodeId) => { recovered.push({ sessionId, nodeId }); return recover; },
    wait: async (ms) => { waits.push(ms); onWait(); },
    logger: { warn: () => undefined },
  });
  const run = (sessionId, remoteKey, messageId) => gatePush(sessionId, remoteKey, messageId === undefined ? undefined : { messageID: messageId });
  return { run, waits, recovered };
};

describe('delivery marks', () => {
  it('writes a delivery only over the same undelivered mark, never recreating a pruned one', () => {
    const machine = store(carried(['msg_1']));
    machine.update(deliverOnce('msg_gone', 'hub'));
    expect(machine.read().openchamber.via.msg_gone).toBeUndefined();
    machine.update(deliverOnce('msg_1', 'machine'));
    machine.update(deliverOnce('msg_1', 'hub'));
    expect(viaOf(machine.read(), 'msg_1').notified).toBe('machine');
  });

  it('prunes against the metadata it is applied to, so admissions in a row keep the newest marks', () => {
    const machine = store();
    for (let index = 0; index < MAX_TURN_MARKS + 7; index += 1) machine.update((current) => admissionPatch(current, `msg_${index}`, HUB, index));
    expect(Object.keys(machine.read().openchamber.via)).toHaveLength(MAX_TURN_MARKS);
  });

  it('has the hub write through compare-and-set, again on a conflict, and not at all once the mark is gone', async () => {
    const machine = store(carried(['msg_1']));
    const sets = [];
    let interfere = true;
    await deliverOnRemote({
      messageId: 'msg_1',
      read: async () => machine.read(),
      compareAndSet: async (expected, patch) => {
        sets.push(patch);
        if (interfere) {
          interfere = false;
          machine.update((current) => admissionPatch(current, 'msg_2', HUB, 5));
        }
        if (JSON.stringify(expected) !== JSON.stringify(machine.read())) return { conflict: true };
        machine.write(patch);
        return { conflict: false };
      },
    });
    expect(sets).toHaveLength(2);
    expect(viaOf(machine.read(), 'msg_1').notified).toBe('hub');
    expect(viaOf(machine.read(), 'msg_2').notified).toBeNull();

    const pruned = store(carried(['msg_other']));
    await deliverOnRemote({ messageId: 'msg_1', read: async () => pruned.read(), compareAndSet: async () => { throw new Error('must not write'); } });
  });
});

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

  it('keeps the machine\'s fallback when the mark disappeared during the wait', async () => {
    const machine = store(carried(['msg_1']));
    const pruned = gate({ local: machine, onWait: () => machine.write({ openchamber: { via: { msg_1: null } } }) });
    const after = await pruned.run('ses_1', null, 'msg_1');
    expect(after).not.toBeNull();
    await after();
    expect(machine.read().openchamber.via.msg_1).toBeUndefined();
  });

  it('pushes at once for a turn that answered no user message, and for a space', async () => {
    expect(await gate().run('ses_1', null, null)).not.toBeNull();
    expect(await gate().run('ses_1', 'node:a1b2c3d4e5f6', null)).toBeNull();
    expect(await gate().run('ses_1', 'a1b2c3d4e5f6', 'msg_1')).not.toBeNull();
  });

  it('reads an unstamped turn\'s message from the durable log, on its own side', async () => {
    const machine = store(carried(['msg_1']));
    const hubSide = gate({ node: machine, recover: 'msg_1' });
    expect(await hubSide.run('ses_1', 'node:a1b2c3d4e5f6', undefined)).not.toBeNull();
    expect(hubSide.recovered).toEqual([{ sessionId: 'ses_1', nodeId: 'a1b2c3d4e5f6' }]);
    const machineSide = gate({ local: machine, recover: 'msg_1' });
    await machineSide.run('ses_1', null, undefined);
    expect(machineSide.recovered).toEqual([{ sessionId: 'ses_1', nodeId: null }]);
    expect(machineSide.waits).toEqual([MACHINE_PUSH_WAIT_MS]);
    const stamped = gate({ node: store(carried(['msg_1'])) });
    await stamped.run('ses_1', 'node:a1b2c3d4e5f6', 'msg_1');
    expect(stamped.recovered).toEqual([]);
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

  const enqueued = (sessionID, inboxID, type = 'user') => ({ id: `evt_${inboxID}`, type: 'session.inbox.enqueued', data: { sessionID, inboxID, item: { type, payload: { text: 'x' } } } });
  const commandFromHub = (recorder, sessionId = 'ses_1') => {
    const command = request(`/api/session/${sessionId}/command`, undefined);
    markHubRequest(command, HUB);
    const res = response(204);
    recorder(command, res, () => undefined);
    return res;
  };

  const manualClock = () => {
    const pending = new Set();
    return {
      setTimer: (callback) => { pending.add(callback); return callback; },
      clearTimer: (callback) => { pending.delete(callback); },
      fire: () => { for (const callback of [...pending]) { pending.delete(callback); callback(); } },
    };
  };
  const settled = () => new Promise((resolve) => { setImmediate(resolve); });

  it('records a hub command under the one user message enqueued in its window, also when the event comes after the answer', async () => {
    const writes = [];
    const clock = manualClock();
    const turns = createTurnMessages(clock);
    const recorder = createViaRecorder({ writeVia: async (sessionId, value) => { writes.push({ sessionId, value }); }, watchEnqueued: turns.watchEnqueued, logger: { warn: () => undefined } });

    const during = commandFromHub(recorder);
    turns.stamp(enqueued('ses_other', 'msg_elsewhere'));
    turns.stamp(enqueued('ses_1', 'syn_1', 'synthetic'));
    turns.stamp(enqueued('ses_1', 'msg_cmd'));
    during.emit('finish');

    const late = commandFromHub(recorder, 'ses_2');
    late.emit('finish');
    turns.stamp(enqueued('ses_2', 'msg_late'));

    await settled();
    expect(writes).toEqual([]);
    clock.fire();
    await settled();
    expect(writes).toEqual([
      { sessionId: 'ses_1', value: { hub: HUB, messageId: 'msg_cmd', notified: null } },
      { sessionId: 'ses_2', value: { hub: HUB, messageId: 'msg_late', notified: null } },
    ]);
  });

  it('records nothing for a command whose window saw no user message, or a second one even after the first', async () => {
    const writes = [];
    const clock = manualClock();
    const turns = createTurnMessages(clock);
    const recorder = createViaRecorder({ writeVia: async (sessionId, value) => { writes.push({ sessionId, value }); }, watchEnqueued: turns.watchEnqueued, logger: { warn: () => undefined } });
    commandFromHub(recorder).emit('finish');
    const both = commandFromHub(recorder, 'ses_2');
    turns.stamp(enqueued('ses_2', 'msg_a'));
    both.emit('finish');
    await settled();
    turns.stamp(enqueued('ses_2', 'msg_b'));
    clock.fire();
    await settled();
    expect(writes).toEqual([]);
  });

  it('records the hub and the message of a prompt it carried, and nothing for a local one', async () => {
    const writes = [];
    const recorder = createViaRecorder({ writeVia: async (sessionId, value) => { writes.push({ sessionId, value }); }, watchEnqueued: createTurnMessages().watchEnqueued, logger: { warn: () => undefined } });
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
