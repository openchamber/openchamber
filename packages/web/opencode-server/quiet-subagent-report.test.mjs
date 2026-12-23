import assert from 'node:assert/strict';
import test from 'node:test';
import { Effect } from 'effect';
import { interimNotes, QUIET_REPORT_LIMIT_MS, takeQuietReport, wakeAtLimit } from './quiet-subagent-report.mjs';

const shell = { kind: 'shell', sessionID: 'child', shellID: 'sh_1', command: 'sleep 90' };
const worker = { id: 'parent', metadata: { openchamber: { kind: 'operator-child', parentID: 'lead' } } };
const report = (overrides = {}) => ({
  notificationID: 'note', status: 'completed', recovery: { childSessionID: 'child', parentSessionID: 'parent', outstanding: [shell] }, ...overrides,
});
const take = ({ declared = true, join = false, parent = worker, ...overrides } = {}) => {
  interimNotes.clear();
  if (declared) interimNotes.add('child');
  return takeQuietReport({ report: report(overrides), join, parent });
};

test('only a note the subagent declared waits, and the declaration covers one report', () => {
  assert.equal(take({ declared: false }), false);
  assert.equal(take(), true);
  assert.equal(takeQuietReport({ report: report(), join: false, parent: worker }), false);
});

test('a declared note with nothing left running, a failure and a joined report wake the parent at once', () => {
  for (const overrides of [
    { recovery: { childSessionID: 'child', parentSessionID: 'parent', outstanding: [] } },
    { recovery: { childSessionID: 'child', parentSessionID: 'parent' } },
    { status: 'error' },
    { status: 'cancelled' },
    { join: true },
  ]) assert.equal(take(overrides), false, JSON.stringify(overrides));
});

test('a parent other than a session another agent runs is woken at once', () => {
  for (const parent of [
    null,
    { id: 'parent' },
    { id: 'parent', metadata: { openchamber: { lead: true } } },
    { id: 'parent', metadata: { openchamber: { kind: 'workflow-agent', parentID: 'lead' } } },
    { ...worker, parentID: 'root' },
  ]) assert.equal(take({ parent }), false, JSON.stringify(parent));
});

const settle = () => new Promise((resolve) => { setImmediate(resolve); });
const hold = async (t, { unread = [{ id: 'note' }], running = [shell], draining = [] } = {}) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const wakes = [];
  await Effect.runPromise(wakeAtLimit(Effect, {
    report: report(),
    deps: {
      inbox: { list: () => Effect.succeed(unread) },
      jobs: { runningBackground: Effect.succeed(running) },
      draining: Effect.succeed(new Set(draining)),
      ring: (id) => Effect.sync(() => { wakes.push(`ring ${id}`); }),
      poke: (id) => Effect.sync(() => { wakes.push(`poke ${id}`); }),
    },
  }));
  await settle();
  t.mock.timers.tick(QUIET_REPORT_LIMIT_MS - 1);
  await settle();
  const early = wakes.length;
  t.mock.timers.tick(1);
  await settle();
  await settle();
  t.mock.timers.reset();
  return { early, wakes };
};

test('a held note wakes its parent at the limit while the work still runs', async (t) => {
  for (const held of [{}, { running: [], draining: ['child'] }]) {
    assert.deepEqual(await hold(t, held), { early: 0, wakes: ['ring parent', 'poke parent'] });
  }
});

test('the limit leaves alone a parent that read the note and work that was stopped', async (t) => {
  assert.deepEqual((await hold(t, { unread: [{ id: 'other' }] })).wakes, []);
  assert.deepEqual((await hold(t, { running: [] })).wakes, []);
});
