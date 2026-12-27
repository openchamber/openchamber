import { EventEmitter } from 'node:events';

import { describe, expect, it } from 'vitest';

import { mergeMetadataPatch } from '../openchamber-sessions/session-metadata-store.js';
import { markHubRequest } from '../upstreams/own-origin.js';
import { createTurnMessages } from './turn-messages.js';
import {
  ADMISSION_WAIT_MS, HUB_PUSH_DEADLINE_MS, MACHINE_PUSH_WAIT_MS, MAX_TURN_MARKS, VIA_MESSAGE_HEADER, admissionPatch, admittedSessionOf, createTurnPushGate,
  createViaRecorder, deliverOnRemote, deliverOnce, deliveryPatch, isAcknowledged, viaOf,
} from './push-rule.js';

const HUB = 'hub-server-id-0001';
const NODE = 'a1b2c3d4e5f6';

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
const stampFor = (messageId, turnId = 'turn_1') => ({ messageID: messageId, turnID: turnId });

describe('turn marks', () => {
  it('keeps one mark per carried message, and the newest marks only', () => {
    const metadata = carried(['msg_1', 'msg_2']);
    expect(viaOf(metadata, 'msg_1')).toEqual({ hub: HUB, messageId: 'msg_1', notified: null, turn: null });
    const many = carried(Array.from({ length: MAX_TURN_MARKS + 5 }, (_, index) => `msg_${index}`));
    expect(Object.keys(many.openchamber.via)).toHaveLength(MAX_TURN_MARKS);
  });

  it('writes a delivery per turn, over a mark that still exists, never recreating a pruned one', () => {
    const machine = store(carried(['msg_1']));
    machine.update(deliverOnce('msg_gone', 'machine', 'turn_1'));
    expect(machine.read().openchamber.via.msg_gone).toBeUndefined();
    machine.update(deliverOnce('msg_1', 'hub', 'turn_1'));
    machine.update(deliverOnce('msg_1', 'machine', 'turn_1'));
    expect(viaOf(machine.read(), 'msg_1')).toMatchObject({ notified: 'hub', turn: 'turn_1' });
    expect(isAcknowledged(viaOf(machine.read(), 'msg_1'), 'turn_1')).toBe(true);
    expect(isAcknowledged(viaOf(machine.read(), 'msg_1'), 'turn_2')).toBe(false);
  });

  it('has the hub acknowledge through compare-and-set, again on a conflict, and not for a mark of another hub', async () => {
    const machine = store(carried(['msg_1']));
    const sets = [];
    let interfere = true;
    await deliverOnRemote({
      messageId: 'msg_1',
      turnId: 'turn_1',
      hub: HUB,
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
    expect(isAcknowledged(viaOf(machine.read(), 'msg_1'), 'turn_1')).toBe(true);
    await deliverOnRemote({ messageId: 'msg_1', turnId: 'turn_2', hub: 'another-hub', read: async () => machine.read(), compareAndSet: async () => { throw new Error('must not write'); } });
  });
});

const machineGate = ({ local = store(), acknowledge = false, admitted = Promise.resolve() } = {}) => {
  const announced = [];
  const waits = [];
  const gatePush = createTurnPushGate({
    ownServerId: async () => 'machine-server-id',
    readNodeVia: async () => { throw new Error('a machine reads no machine'); },
    readLocalVia: async (_sessionId, messageId) => viaOf(local.read(), messageId),
    markLocal: async (_sessionId, messageId, turnId) => { local.update(deliverOnce(messageId, 'machine', turnId)); },
    markNode: async () => { throw new Error('a machine marks nothing on a machine'); },
    whenAdmitted: () => admitted,
    announce: (turnEnd) => announced.push(turnEnd),
    wait: (ms) => {
      waits.push(ms);
      if (ms === ADMISSION_WAIT_MS) return new Promise(() => undefined);
      if (ms === MACHINE_PUSH_WAIT_MS && acknowledge) for (const turnEnd of announced) local.write(deliveryPatch(turnEnd.messageId, 'hub', turnEnd.turnId));
      return Promise.resolve();
    },
    logger: { warn: () => undefined },
  });
  const gate = (sessionId, remoteKey, stamp, kind) => gatePush(sessionId, remoteKey, stamp, kind, 'msg_reply');
  return { gate, announced, waits, local };
};

describe('the machine decides each turn\'s push', () => {
  it('a hub-carried prompt: tells the hub, and stays quiet once the hub acknowledged that turn', async () => {
    const { gate, announced, local } = machineGate({ local: store(carried(['msg_1'])), acknowledge: true });
    expect(await gate('ses_1', null, stampFor('msg_1'), 'ready')).toBeNull();
    expect(announced).toEqual([{ sessionId: 'ses_1', messageId: 'msg_1', turnId: 'turn_1', kind: 'ready', hub: HUB, replyId: 'msg_reply', announcedAt: expect.any(Number) }]);
    expect(isAcknowledged(viaOf(local.read(), 'msg_1'), 'turn_1')).toBe(true);
  });

  it('a machine prompt: sends at once and tells nobody', async () => {
    const { gate, announced, waits } = machineGate({ local: store(carried(['msg_hub'])) });
    expect(await gate('ses_1', null, stampFor('msg_own'), 'ready')).not.toBeNull();
    expect(announced).toEqual([]);
    expect(waits).not.toContain(MACHINE_PUSH_WAIT_MS);
  });

  it('a fast command: waits for the hub\'s admission to be recorded before deciding', async () => {
    const local = store();
    let admit;
    const admitted = new Promise((resolve) => { admit = resolve; });
    const { gate, announced } = machineGate({ local, admitted, acknowledge: true });
    const deciding = gate('ses_1', null, stampFor('msg_cmd'), 'ready');
    local.update((current) => admissionPatch(current, 'msg_cmd', HUB, 1));
    admit();
    expect(await deciding).toBeNull();
    expect(announced.map((turnEnd) => turnEnd.messageId)).toEqual(['msg_cmd']);
  });

  it('a turn that answered no user message, or an unstamped one, is the machine\'s', async () => {
    const { gate, announced } = machineGate({ local: store(carried(['msg_1'])) });
    expect(await gate('ses_1', null, stampFor(null), 'ready')).not.toBeNull();
    expect(await gate('ses_1', null, undefined, 'ready')).not.toBeNull();
    expect(announced).toEqual([]);
  });

  it('a background continuation of a hub turn is the hub\'s again, under its own turn', async () => {
    const { gate, announced } = machineGate({ local: store(carried(['msg_1'])), acknowledge: true });
    await gate('ses_1', null, stampFor('msg_1', 'turn_parent'), 'ready');
    expect(await gate('ses_1', null, stampFor('msg_1', 'turn_report'), 'ready')).toBeNull();
    expect(announced.map((turnEnd) => turnEnd.turnId)).toEqual(['turn_parent', 'turn_report']);
  });

  it('an error turn goes through the same rule', async () => {
    const { gate, announced } = machineGate({ local: store(carried(['msg_1'])), acknowledge: true });
    expect(await gate('ses_1', null, stampFor('msg_1'), 'error')).toBeNull();
    expect(announced[0].kind).toBe('error');
  });

  it('the hub absent: sends itself after the wait and marks the turn', async () => {
    const { gate, waits, local } = machineGate({ local: store(carried(['msg_1'])) });
    const after = await gate('ses_1', null, stampFor('msg_1'), 'ready');
    expect(waits).toContain(MACHINE_PUSH_WAIT_MS);
    expect(after).not.toBeNull();
    expect(await after.confirm()).toBe(true);
    await after.settled();
    expect(viaOf(local.read(), 'msg_1')).toMatchObject({ notified: 'machine', turn: 'turn_1' });
  });
});

describe('the hub pushes a machine\'s turn only when the machine asks it to', () => {
  const hubGate = ({ mark = carried(['msg_1']), clock = 1_000 } = {}) => {
    const time = { now: clock };
    const marked = [];
    const machine = store(mark);
    const gate = createTurnPushGate({
      ownServerId: async () => HUB,
      readLocalVia: async () => null,
      markLocal: async () => undefined,
      readNodeVia: async (_nodeId, _sessionId, messageId) => viaOf(machine.read(), messageId),
      markNode: async (nodeId, sessionId, messageId, turnId) => { marked.push({ nodeId, sessionId, messageId, turnId }); },
      whenAdmitted: async () => undefined,
      announce: () => undefined,
      wait: async () => undefined,
      now: () => time.now,
      logger: { warn: () => undefined },
    });
    return { gate: (stamp) => gate('ses_1', `node:${NODE}`, stamp, 'ready', null), marked, machine, time };
  };
  const asked = (turnID = 'turn_1', receivedAt = 1_000, announcedAt = undefined) => ({ hubTurn: { messageID: 'msg_1', turnID, receivedAt, announcedAt } });

  it('never from the machine\'s raw turn end, and on its request it pushes and acknowledges that turn', async () => {
    const { gate, marked } = hubGate();
    expect(await gate(undefined)).toBeNull();
    expect(await gate(stampFor('msg_1'))).toBeNull();
    const after = await gate(asked());
    expect(await after.confirm()).toBe(true);
    await after.settled();
    expect(marked).toEqual([{ nodeId: NODE, sessionId: 'ses_1', messageId: 'msg_1', turnId: 'turn_1' }]);
  });

  it('checks before sending: not for another hub\'s mark, a turn already settled, or a request past its deadline', async () => {
    expect(await hubGate({ mark: mergeMetadataPatch({}, admissionPatch({}, 'msg_1', 'another-hub', 1)) }).gate(asked())).toBeNull();
    const settled = hubGate();
    settled.machine.write(deliveryPatch('msg_1', 'machine', 'turn_1'));
    expect(await settled.gate(asked())).toBeNull();
    expect(await settled.gate(asked('turn_2'))).not.toBeNull();
    expect(await hubGate({ clock: 1_000 + HUB_PUSH_DEADLINE_MS + 1 }).gate(asked())).toBeNull();
    expect(await hubGate({ mark: {} }).gate(asked())).toBeNull();
  });

  it('checks again right before sending: a slow lookup that ran past the deadline or into the machine\'s own push sends nothing', async () => {
    const late = hubGate();
    const lateTurn = await late.gate(asked());
    late.time.now = 1_000 + HUB_PUSH_DEADLINE_MS + 1;
    expect(await lateTurn.confirm()).toBe(false);

    const slowRead = hubGate();
    const slowTurn = await slowRead.gate(asked());
    const read = slowRead.machine.read;
    slowRead.machine.read = () => { slowRead.time.now = 1_000 + HUB_PUSH_DEADLINE_MS + 1; return read(); };
    slowRead.time.now = 1_000 + HUB_PUSH_DEADLINE_MS - 1;
    expect(await slowTurn.confirm()).toBe(false);

    const overtaken = hubGate();
    const overtakenTurn = await overtaken.gate(asked());
    overtaken.machine.write(deliveryPatch('msg_1', 'machine', 'turn_1'));
    expect(await overtakenTurn.confirm()).toBe(false);
  });

  it('counts the deadline from the machine\'s announcement when that is earlier than the hub received it', async () => {
    expect(await hubGate({ clock: 1_000 + HUB_PUSH_DEADLINE_MS }).gate(asked('turn_1', 1_000 + HUB_PUSH_DEADLINE_MS, 999))).toBeNull();
    expect(HUB_PUSH_DEADLINE_MS).toBeLessThan(MACHINE_PUSH_WAIT_MS);
  });
});

describe('createViaRecorder', () => {
  const request = (path, body, headers = {}) => Object.assign(new EventEmitter(), { method: 'POST', path, url: path, body, headers });
  const response = (statusCode) => Object.assign(new EventEmitter(), { statusCode });
  const enqueued = (sessionID, inboxID, type = 'user') => ({ id: `evt_${inboxID}`, type: 'session.inbox.enqueued', data: { sessionID, inboxID, item: { type, payload: { text: 'x' } } } });
  const manualClock = () => {
    const pending = new Set();
    return {
      setTimer: (callback) => { pending.add(callback); return callback; },
      fire: () => { for (const callback of [...pending]) { pending.delete(callback); callback(); } },
    };
  };
  const settled = () => new Promise((resolve) => { setImmediate(resolve); });
  const recorderWith = (turns) => {
    const writes = [];
    const recorder = createViaRecorder({ writeVia: async (sessionId, value) => { writes.push({ sessionId, value }); }, watchEnqueued: turns.watchEnqueued, admit: turns.admit, logger: { warn: () => undefined } });
    return { recorder, writes };
  };
  const commandFromHub = (recorder, sessionId = 'ses_1') => {
    const command = request(`/api/session/${sessionId}/command`, undefined);
    markHubRequest(command, HUB);
    const res = response(204);
    recorder(command, res, () => undefined);
    return res;
  };

  it('finds the prompt routes, not the queue', () => {
    expect(admittedSessionOf('POST', '/api/session/ses_1/prompt')).toBe('ses_1');
    expect(admittedSessionOf('POST', '/api/session/ses_%zz/prompt')).toBeNull();
    expect(admittedSessionOf('POST', '/api/session/ses_1/command')).toBe('ses_1');
    expect(admittedSessionOf('POST', '/api/message-queue/sessions/ses_1/items')).toBeNull();
  });

  it('records a hub command under the one user message enqueued in its window, and holds the turn decision until then', async () => {
    const clock = manualClock();
    const turns = createTurnMessages(clock);
    const { recorder, writes } = recorderWith(turns);
    const command = commandFromHub(recorder);
    let decided = false;
    void turns.whenAdmitted('ses_1').then(() => { decided = true; });
    turns.stamp(enqueued('ses_1', 'msg_cmd'));
    command.emit('finish');
    await settled();
    expect(decided).toBe(false);
    clock.fire();
    await settled();
    expect(writes).toEqual([{ sessionId: 'ses_1', value: { hub: HUB, messageId: 'msg_cmd' } }]);
    expect(decided).toBe(true);
  });

  it('records nothing for a command whose window saw no user message, or a second one after the first', async () => {
    const clock = manualClock();
    const turns = createTurnMessages(clock);
    const { recorder, writes } = recorderWith(turns);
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

  it('records the hub and the message of a prompt it carried, and nothing for a local or refused one', async () => {
    const { recorder, writes } = recorderWith(createTurnMessages());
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
    await settled();
    expect(writes).toEqual([{ sessionId: 'ses_1', value: { hub: HUB, messageId: 'msg_9' } }]);
  });
});

