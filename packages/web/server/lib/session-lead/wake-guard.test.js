import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createWakeGuard, WAKE_GUARD_SOURCE } from './wake-guard.js';

const member = (sessionId, state = 'working') => ({ sessionId, title: `Task ${sessionId}`, state });
let world;
let guard;
let send;

beforeEach(() => {
  vi.useFakeTimers();
  world = { idle: true, members: [member('ses_a')], squads: [], runs: [], waiting: [], subscriptions: [{ watchId: 'lead-default' }], tasks: [], automations: [] };
  send = vi.fn(async () => undefined);
  guard = createWakeGuard({
    isLead: (id) => id === 'ses_lead', isIdle: async () => world.idle,
    readTeam: async () => ({ members: world.members, squads: world.squads }),
    readRuns: async () => ({ runs: world.runs }), readWaits: async () => ({ waiting: world.waiting }),
    readWatches: async () => ({ subscriptions: world.subscriptions }), readSchedules: async () => ({ tasks: world.tasks }),
    readAutomations: async () => world.automations, send,
  });
});
afterEach(() => { guard.stop(); vi.useRealTimers(); });

const endTurn = async (id = 'ses_lead') => {
  guard.turnEnded(id, '/repo');
  await vi.advanceTimersByTimeAsync(5_000);
};

it('asks a lead once when it leaves working agents with nothing to wake it, and again for a new agent', async () => {
  world.squads = [{ squadId: 'squad_1', goal: 'Port the settings', state: 'running', running: 2, claimable: 0 }];
  world.runs = [{ runId: 'wf_1', name: 'audit', state: 'running' }, { runId: 'wf_0', name: 'old', state: 'done' }];
  await endTurn();
  expect(send).toHaveBeenCalledTimes(1);
  const [id, directory, message] = send.mock.calls[0];
  expect([id, directory, message.metadata]).toEqual(['ses_lead', '/repo', { source: WAKE_GUARD_SOURCE, working: 3 }]);
  expect(message.text).toContain('You have 3 working (Task ses_a; squad: Port the settings; workflow: audit)');
  await endTurn();
  expect(send).toHaveBeenCalledTimes(1);
  world.members = [member('ses_a'), member('ses_b', 'waiting')];
  await endTurn();
  expect(send).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(4 * 60 * 60_000);
  await endTurn();
  expect(send).toHaveBeenCalledTimes(2);
});

it.each([
  ['a wait', { waiting: [{ waitId: 'w' }] }],
  ['a watch it set itself', { subscriptions: [{ watchId: 'lead-default' }, { watchId: 'watch_1' }] }],
  ['a schedule into this session', { tasks: [{ targetSessionId: 'ses_lead', enabled: true }] }],
  ['an automation', { automations: [{ sessionID: 'ses_lead', status: 'active' }] }],
  ['nobody at work', { members: [member('ses_a', 'done'), member('ses_b', 'idle')], squads: [{ squadId: 's', goal: 'g', state: 'paused', running: 1, claimable: 1 }] }],
  ['a turn that already goes on', { idle: false }],
])('stays silent with %s', async (_, change) => {
  Object.assign(world, change);
  await endTurn();
  expect(send).not.toHaveBeenCalled();
});

it.each([
  ['a schedule of another session or switched off', { tasks: [{ targetSessionId: 'ses_other', enabled: true }, { targetSessionId: 'ses_lead', enabled: false }] }],
  ['a finished automation', { automations: [{ sessionID: 'ses_lead', status: 'done' }] }],
])('does not count %s', async (_, change) => {
  Object.assign(world, change);
  await endTurn();
  expect(send).toHaveBeenCalledTimes(1);
});

it('leaves ordinary sessions alone', async () => {
  await endTurn('ses_other');
  expect(send).not.toHaveBeenCalled();
});
