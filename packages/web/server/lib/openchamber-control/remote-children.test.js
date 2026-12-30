import { describe, expect, it, vi } from 'vitest';

import { createNodeStatusReader } from '../node-self/status.js';
import { createPendingStarts } from '../node-self/pending-starts.js';
import { createRemoteChildren, NOT_REMOTE } from './remote-children.js';
import { OPERATOR_CHILD_RULES } from '../openchamber-sessions/create-session.js';

const HUB_A = { hub: 'hub-a-server-id-000000', hubLabel: 'Laptop' };
const HUB_B = { hub: 'hub-b-server-id-000000', hubLabel: 'Desktop' };

const statusReader = ({ total = 1, states = () => ({}), parent = async () => null, now = Date.now } = {}) => createNodeStatusReader({
  readServerId: async () => 'machine-server-id',
  readName: () => 'island',
  version: '1.0.0',
  platform: 'linux',
  readSlotSetting: async () => total,
  machine: () => ({ cores: 8, totalMemoryBytes: 16 * 1024 ** 3 }),
  readSessionStates: states,
  readSessionParent: parent,
  readModels: async () => [],
  reservations: createPendingStarts({ now }),
});

const createMachine = ({ total = 1 } = {}) => {
  const status = statusReader({ total });
  const created = [];
  const registered = [];
  const order = [];
  let next = 0;
  const children = createRemoteChildren({
    trackStart: status.trackStart,
    register: async (entry) => { order.push('register'); registered.push(entry); return { id: entry.sessionId }; },
    unregister: async (id) => { registered.splice(registered.findIndex((entry) => entry.sessionId === id), 1); },
    readSession: async (sessionId) => created.find((session) => session.id === sessionId) ?? Promise.reject(new Error('not found')),
    archive: vi.fn(async () => ({ failedIds: [] })),
    interrupt: async () => true,
    now: () => 1_000,
  });
  const runCreate = async (options) => {
    next += 1;
    const session = { id: `ses_machine${next}`, metadata: { openchamber: options.remoteOwner ? { kind: 'operator-child', remoteOwner: options.remoteOwner } : {} }, permissions: options.remoteOwner ? OPERATOR_CHILD_RULES : [] };
    created.push(session);
    await options.beforePrompt(session.id);
    order.push('prompt');
    return { sessionId: session.id, directory: '/srv/app', promptDispatched: true };
  };
  return { status, children, created, registered, order, runCreate };
};

const delegatedInput = { prompt: 'Fix it', directory: '/srv/app', requireSlot: true, remoteOwner: { sessionId: 'ses_hubparent' } };

describe('a session a hub starts on this machine', () => {
  it('keeps a positive legacy free count even above a stored limit', async () => {
    const status = await statusReader({ states: () => ({ a: { status: 'busy' }, b: { status: 'retry' } }) }).read();
    expect(status.slots).toEqual({ busy: 2, free: 1, total: 3 });
  });
  it('accepts two hubs starting work at once', async () => {
    const machine = createMachine({ total: 1 });
    const results = await Promise.allSettled([
      machine.children.run('session.create', delegatedInput, HUB_A, machine.runCreate),
      machine.children.run('session.create', delegatedInput, HUB_B, machine.runCreate),
    ]);

    expect(results.map(result => result.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(machine.created).toHaveLength(2);
    expect(await machine.status.readLoad()).toEqual({ running: 0, load: 2 });
  });

  it('clears the pending start when the create fails, and after a minute when the session never became busy', async () => {
    let now = 0;
    const status = statusReader({ total: 1, now: () => now });
    const failed = createRemoteChildren({ trackStart: status.trackStart, register: async () => undefined, unregister: async () => {}, readSession: async () => ({}), archive: async () => ({ failedIds: [] }) });
    await expect(failed.run('session.create', delegatedInput, HUB_A, async () => { throw new Error('the folder is gone'); })).rejects.toThrow('the folder is gone');
    expect((await status.readLoad()).load).toBe(0);

    const reservation = await status.trackStart();
    reservation.bind('ses_never_busy');
    expect((await status.readLoad()).load).toBe(1);
    now += 60_000;
    expect((await status.readLoad()).load).toBe(0);
  });

  it('counts a pending start once when its session turns busy', async () => {
    const states = { current: {} };
    const status = statusReader({ total: 2, states: () => states.current });
    const reservation = await status.trackStart();
    reservation.bind('ses_started');
    expect((await status.readLoad()).load).toBe(1);
    states.current = { ses_started: { status: 'busy' } };
    expect((await status.readLoad()).load).toBe(1);
  });

  it('rechecks live activity while resolving session parents', async () => {
    let states = {};
    const slowParent = Promise.withResolvers();
    const checkingParent = Promise.withResolvers();
    const status = statusReader({ states: () => states, parent: async (id) => {
      if (id !== 'ses_subagent') return null;
      checkingParent.resolve();
      return slowParent.promise;
    } });
    const first = await status.trackStart();
    first.bind('ses_starting');
    states = { ses_subagent: { status: 'busy' } };
    const next = status.readLoad();
    await checkingParent.promise;
    states = { ses_starting: { status: 'busy' } };
    expect((await status.readLoad()).load).toBe(1);
    slowParent.resolve('ses_localparent');
    await expect(next).resolves.toEqual({ running: 1, load: 1 });
  });

  it('keeps the session with its owner and drops the follower and pending start when the prompt is not dispatched', async () => {
    const machine = createMachine();
    const result = await machine.children.run('session.create', delegatedInput, HUB_A, async (options) => ({
      ...await machine.runCreate(options), promptDispatched: false,
    }));
    expect(result).toMatchObject({ sessionId: 'ses_machine1', promptDispatched: false });
    expect(machine.registered).toEqual([]);
    expect(machine.created[0].metadata.openchamber.remoteOwner).toEqual({ ...HUB_A, sessionId: 'ses_hubparent' });
    expect((await machine.status.readLoad()).load).toBe(0);
  });

  it('records the owner from the hub\'s client record and follows the session before its prompt goes in', async () => {
    const machine = createMachine({ total: 2 });
    const answer = await machine.children.run('session.create', { ...delegatedInput, remoteOwner: { sessionId: 'ses_hubparent', hub: 'forged-hub-id-000000', hubLabel: 'Forged' } }, HUB_A, machine.runCreate);

    expect(answer).toMatchObject({ sessionId: 'ses_machine1' });
    expect(machine.created[0].metadata.openchamber.remoteOwner).toEqual({ ...HUB_A, sessionId: 'ses_hubparent' });
    expect(machine.registered).toEqual([{ parentSessionId: 'ses_hubparent', sessionId: 'ses_machine1', dispatchedAt: 1_000, afterIdleId: null, remoteOwner: HUB_A, follow: true }]);
    expect(machine.order).toEqual(['register', 'prompt']);
  });

  it('refuses remoteOwner and requireSlot from anyone but a hub', async () => {
    const machine = createMachine();
    await expect(machine.children.run('session.create', delegatedInput, undefined, machine.runCreate)).rejects.toMatchObject({ statusCode: 403 });
    await expect(machine.children.run('session.create', { requireSlot: true }, undefined, machine.runCreate)).rejects.toMatchObject({ statusCode: 403 });
    expect(machine.created).toEqual([]);
    expect(await machine.children.run('session.create', { prompt: 'Plain' }, undefined, machine.runCreate)).toBe(NOT_REMOTE);
  });

  it('lets only the hub that started a session archive it', async () => {
    const machine = createMachine({ total: 2 });
    await machine.children.run('session.create', delegatedInput, HUB_A, machine.runCreate);
    const stop = (hub, sessionId) => machine.children.run('session.stop', { sessionId: 'ses_machine1', remoteOwner: { sessionId } }, hub, machine.runCreate);
    await expect(stop(HUB_B, 'ses_hubparent')).rejects.toMatchObject({ statusCode: 403 });
    await expect(stop(HUB_A, 'ses_other')).rejects.toMatchObject({ statusCode: 403 });
    await expect(stop(HUB_A, 'ses_hubparent')).resolves.toMatchObject({ stopped: true });

    await expect(machine.children.run('session.archive', { sessionId: 'ses_machine1' }, HUB_B, machine.runCreate)).rejects.toMatchObject({ statusCode: 403 });
    await expect(machine.children.run('session.archive', { sessionId: 'ses_machine1' }, HUB_A, machine.runCreate)).resolves.toEqual({ sessionId: 'ses_machine1', archived: true });
  });
});
