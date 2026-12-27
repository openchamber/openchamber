import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildDispatchResultMessage } from '../dispatch-results/message.js';
import { createResultDelivery } from '../nodes/result-delivery.js';
import { openOrchestrator } from '../orchestrator/database.js';
import { createWatchRuntime } from './runtime.js';

const owner = 'ses_parent';
let directory;
let now;
let runtime;
let sent;
let leads;
let summary;
const lead = { known: (id) => leads.has(id), check: async (id) => leads.has(id) };
const start = (send = async (batch) => sent.push(batch), onDeferred) => createWatchRuntime({
  onDeferred, lead, readSummary: async () => summary,
  dataDir: directory, now: () => now, send, archiveState: async () => 'active',
  recordReport: async () => {}, readUsage: async () => null,
});
beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), 'oc-watch-'));
  now = Date.now();
  sent = [];
  leads = new Set();
  summary = 'The board';
  runtime = start();
});
afterEach(async () => {
  vi.useRealTimers();
  runtime.stop();
  await rm(directory, { recursive: true, force: true });
});

const report = (status, text = 'answer', sessionId = 'ses_child') => buildDispatchResultMessage({
  sessionId, title: 'Test', status, outcome: { state: 'completed', text, errorMessage: '' },
});

it('signals a committed deferred report once without sending a synthetic message', async () => {
  runtime.stop();
  const changes = [];
  runtime = start(undefined, (id) => changes.push([id, runtime.read(id, {}).events[0].id]));
  await runtime.execute(owner, 'watch.start', { mode: 'batch', minutes: 1 });
  for (const id of ['a', 'a', 'b']) await runtime.reports.accept(owner, id, report(id === 'b' ? 'failed' : 'done'), true);
  expect(changes).toEqual([[owner, 'a']]);
  expect(sent).toEqual([]);
});

it('keeps the quota feed separate from scheduled reviews and continues after the last sequence', async () => {
  runtime.stop();
  let remainingPercent = 80;
  runtime = createWatchRuntime({
    dataDir: directory, now: () => now, archiveState: async () => 'active', lead,
    send: async () => {}, recordReport: () => {},
    readUsage: async () => ({ ok: true, fetchedAt: now, usage: { windows: { day: { remainingPercent } } } }),
  });
  await runtime.execute(owner, 'watch.start', { mode: 'batch', minutes: 1 });
  await runtime.execute(owner, 'watch.start', { mode: 'quota', providerId: 'p', window: 'day', minutes: 1, remainingPercent: 50 });
  await runtime.reconcile();
  for (remainingPercent of [45, 40, 85, 25]) {
    now += 60_000;
    await runtime.reconcile();
  }
  const events = runtime.readQuota(owner, 0);
  expect(events).toHaveLength(2);
  expect(runtime.readQuota(owner, events[0].seq)).toEqual([events[1]]);
  expect(runtime.readQuota('ses_other', 0)).toEqual([]);
});

it('tells of a usage window it cannot read only after three failed readings in a row', async () => {
  runtime.stop();
  let works = true;
  runtime = createWatchRuntime({
    dataDir: directory, now: () => now, archiveState: async () => 'active', lead,
    send: async (batch) => { sent.push(batch); }, recordReport: () => {},
    readUsage: async () => (works ? { ok: true, fetchedAt: now, usage: { windows: { day: { remainingPercent: 80 } } } } : undefined),
  });
  await runtime.execute(owner, 'watch.start', { mode: 'quota', providerId: 'p', window: 'day', minutes: 1, remainingPercent: 50 });
  const readings = async (...results) => {
    for (works of results) {
      now += 60_000;
      await runtime.reconcile();
    }
  };
  await readings(false, false, true, false, false);
  expect(sent).toEqual([]);
  await readings(false, false, false, false);
  expect(sent.map(({ text }) => text)).toEqual(['Cannot check p day. Check usage access or stop this watch.']);
});

it('retries a frozen batch across restart without consuming the next results or replaying acknowledged input', async () => {
  await runtime.execute(owner, 'watch.start', { mode: 'batch', minutes: 1 });
  await runtime.reports.accept(owner, 'm1', report('done', 'x'.repeat(20000)), true);
  runtime.stop();
  runtime = start(async (batch) => { sent.push(batch); throw new Error('lost response'); });
  now += 90_000;
  await runtime.reconcile();
  expect(sent[0].text.length).toBeLessThanOrEqual(8000);
  runtime.stop();
  runtime = start(async (batch) => {
    sent.push(batch);
  });
  await runtime.reports.accept(owner, 'm2', report('done'), true);
  await runtime.reconcile();
  expect(sent[1]).toEqual(sent[0]);
  expect(await runtime.reports.accept(owner, 'm1', report('done'), true)).toBe(true);
  now += 60_000;
  await runtime.reconcile();
  expect(sent).toHaveLength(3);
  expect(sent[2].metadata.count).toBe(1);
  const first = runtime.read(owner, { limit: 1 });
  expect(first.events[0].text).toHaveLength(20000);
  expect(runtime.read(owner, { cursor: first.cursor }).events.map((e) => e.id)).toEqual(['m2']);
  expect(runtime.read('ses_other', {}).events).toEqual([]);
});

it('keeps remote waiting notes out of the session and passes interventions through immediately', async () => {
  await runtime.execute(owner, 'watch.start', { mode: 'batch', childIds: ['ses_child'], minutes: 1 });
  const deliver = createResultDelivery({
    delegations: { find: () => ({ parentSessionId: owner }), findClosed: () => null },
    watchReports: runtime.reports, buildOpenCodeUrl: (route) => route, getOpenCodeAuthHeaders: () => ({}),
    isSessionArchived: () => false, fetchImpl: async (_, request) => {
      sent.push(JSON.parse(request.body));
      return new Response('{}', { status: 200 });
    },
  });
  for (const [id, status] of ['waiting', 'needs-decision', 'failed', 'waiting'].entries()) {
    const message = report(status);
    if (id === 3) message.metadata.wakesLead = true;
    expect(await deliver({ ...message, id: `msg_${id}`, sessionId: message.metadata.sessionID, recipient: { kind: 'session', sessionId: owner }, wake: id !== 0 },
      { id: 'node', name: 'Worker' })).toBe('delivered');
  }
  now += 60_000;
  await runtime.reconcile();
  expect(sent.map((entry) => entry.metadata.status)).toEqual(['needs-decision', 'failed', 'waiting']);
  expect(runtime.read(owner, {}).events[0]).toMatchObject({ machine: 'Worker', state: 'waiting' });
});

/** The second pass covers what the first, already under way, started too early to see. */
const drained = async () => {
  await runtime.reconcile();
  await runtime.reconcile();
};

it('leaves a session that is not a lead with every report at once until it starts a watch', async () => {
  expect(await runtime.reports.accept(owner, 'a', report('done'), true)).toBe(false);
  expect(runtime.reports.matches(owner, 'ses_child')).toBe(false);
  expect(runtime.subscriptions(owner)).toEqual([]);
  await runtime.execute(owner, 'watch.start', { mode: 'batch', minutes: 5 });
  expect(await runtime.reports.accept(owner, 'b', report(undefined), true)).toBe(true);
  runtime.reports.flush(owner, { everyoneStopped: true });
  await drained();
  expect(sent).toEqual([]);
});

describe('a lead that started no watch', () => {
  const MINUTE = 60_000;
  const accept = (id, status = 'done', child, text) => runtime.reports.accept(owner, id, report(status, text, child), true);
  const later = async (minutes) => {
    now += minutes * MINUTE;
    await drained();
  };
  beforeEach(() => leads.add(owner));

  it('gets done reports together 2 minutes after the first, on its own timer, and has no timer while nothing pends', async () => {
    vi.useFakeTimers();
    runtime.stop();
    runtime = createWatchRuntime({
      dataDir: directory, lead, send: async (batch) => { sent.push(batch); }, archiveState: async () => 'active',
      recordReport: () => {}, readUsage: async () => undefined,
    });
    expect(await accept('a')).toBe(true);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(await accept('b')).toBe(true);
    expect(sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(sent.map((batch) => batch.metadata)).toEqual([expect.objectContaining({ watchId: 'lead-default', count: 2 })]);
    expect(vi.getTimerCount()).toBe(0);
    expect(runtime.subscriptions(owner)).toEqual([expect.objectContaining({ watchId: 'lead-default', nextDueAt: null })]);
    await accept('note', 'waiting');
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(sent).toHaveLength(1);
  });

  const caused = (cause, status, state = 'completed') => {
    const message = report(status);
    Object.assign(message.metadata, { cause, state, wakesLead: true });
    return message;
  };

  it('hears at once only a decision, a request that waits on the user, and an answer it asked for now', async () => {
    for (const [id, message] of [report('needs-decision'), caused('asks', 'waiting'), caused('answer', 'done')].entries()) {
      expect(await runtime.reports.accept(owner, String(id), message, true)).toBe(false);
    }
    expect(runtime.subscriptions(owner)[0].nextDueAt).toBeNull();
  });

  it('never wakes for a child that still works, whatever it reports', async () => {
    const estimatePassed = caused(undefined, 'waiting');
    estimatePassed.text += '\nIt is being told to stop polling and report the cause.';
    for (const [id, message] of [report('waiting'), estimatePassed, caused('works', undefined)].entries()) {
      expect(await runtime.reports.accept(owner, String(id), message, true)).toBe(true);
    }
    await later(30);
    expect(sent).toEqual([]);
    expect(runtime.read(owner, {}).events.map(({ state }) => state)).toEqual(['waiting', 'waiting', 'waiting']);
  });

  it('gets a routine answer from a child that goes on waiting in the next batch, and word of a wait far past its estimate', async () => {
    for (const [id, message] of [caused('reply', 'waiting'), caused(undefined, 'waiting'), caused('hung', 'waiting')].entries()) {
      expect(await runtime.reports.accept(owner, String(id), message, true)).toBe(true);
    }
    await later(2);
    expect(sent.map(({ metadata }) => metadata.count)).toEqual([3]);
    expect(sent[0].text.match(/\((answered your message|waiting far past its estimate)\)/g)).toEqual(['(waiting far past its estimate)', '(answered your message)', '(answered your message)']);
  });

  it('hears at once of an approval reported by a machine on an older version', async () => {
    const message = caused(undefined, 'waiting');
    message.text += '\nSomething it runs waits on an answer or an approval right now.';
    expect(await runtime.reports.accept(owner, 'old', message, true)).toBe(false);
  });

  it('gets everything that stopped within 2 minutes as one message, squads included, and says who left no result', async () => {
    const stopped = [report('done'), report('failed'), report(undefined), caused('stopped', 'waiting'), caused(undefined, undefined, 'error')];
    for (const [id, message] of stopped.entries()) expect(await runtime.reports.accept(owner, String(id), message, true)).toBe(true);
    const note = { id: 'squad-note', squad: 'squad_1', kind: 'result', text: 'All 3 tasks are done' };
    expect(await runtime.reports.acceptNote(owner, note)).toBe(true);
    expect(await runtime.reports.acceptNote(owner, note)).toBe(true);
    expect(await runtime.reports.acceptNote(owner, { id: 'limit', squad: 'ses_slow', kind: 'limit', text: 'Waits for 5 h' })).toBe(true);
    await later(2);
    expect(sent.map(({ metadata }) => metadata.count)).toEqual([7]);
    expect(sent[0].text).toContain('\nses_slow (overdue): Waits for 5 h');
    expect(sent[0].text).toContain('Squad squad_1 (done): All 3 tasks are done');
    expect(sent[0].text.match(/\(stopped without a result(: error)?\)/g)).toEqual(['(stopped without a result: error)', '(stopped without a result)', '(stopped without a result)']);
    expect(runtime.reports.pendingChildren(owner)).toEqual([]);
    await later(30);
    expect(sent).toHaveLength(1);
  });

  it('stores what landed without waking the lead, and still tells an owner that is no lead', async () => {
    const landed = report('done', 'Landed', 'ses_lands');
    landed.metadata.lands = true;
    expect(await runtime.reports.accept(owner, 'landed', landed, true)).toBe(true);
    expect(await runtime.reports.acceptNote(owner, { id: 'squad', squad: 'squad_1', kind: 'result', text: 'All landed', quiet: true })).toBe(true);
    await later(5);
    expect(sent).toEqual([]);
    expect(runtime.reports.pendingChildren(owner)).toEqual([]);
    expect(runtime.read(owner, {}).events.map(({ text }) => text)).toEqual(['Landed', 'All landed']);
    expect(await runtime.reports.accept('ses_other', 'landed', landed, true)).toBe(false);
    await accept('plain');
    await later(2);
    expect(sent.map(({ metadata }) => metadata.count)).toEqual([1]);
    const answer = report('done', 'Yes, and landed', 'ses_asked');
    Object.assign(answer.metadata, { lands: true, wakesLead: true });
    await runtime.reports.accept(owner, 'answer', answer, true);
    await later(5);
    expect(sent).toHaveLength(2);
  });

  it('leaves squad notes to their own message for a session that is not a lead, or a lead that wants each result at once', async () => {
    const note = { id: 'n', squad: 'squad_1', kind: 'stall', text: 'Silent' };
    expect(await runtime.reports.acceptNote('ses_other', note)).toBe(false);
    await runtime.execute(owner, 'watch.start', { mode: 'immediate' });
    expect(await runtime.reports.acceptNote(owner, note)).toBe(false);
  });

  it('holds a report until the server knows whether its owner is a lead', async () => {
    runtime.stop();
    const index = Promise.withResolvers();
    runtime = createWatchRuntime({
      dataDir: directory, now: () => now, lead: { known: () => false, check: () => index.promise }, send: async () => {},
      archiveState: async () => 'active', recordReport: () => {}, readUsage: async () => undefined,
    });
    const admission = accept('a');
    index.resolve(true);
    expect(await admission).toBe(true);
  });

  it('gets one child at once, its pending report included, while the others stay batched', async () => {
    await accept('a', 'done', 'ses_one');
    await accept('b', 'done', 'ses_two');
    await runtime.execute(owner, 'watch.start', { mode: 'immediate', childIds: ['ses_one'] });
    await drained();
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain('ses_one');
    expect(sent[0].text).not.toContain('ses_two');
    expect(await accept('c', 'done', 'ses_one')).toBe(false);
    expect(await accept('d', 'done', 'ses_two')).toBe(true);
    await later(20);
    expect(sent.slice(1).map((batch) => batch.metadata.count)).toEqual([2]);
  });

  it('changes its cadence with minutes alone and returns to the default after watch.stop', async () => {
    await accept('a');
    const { watchId } = await runtime.execute(owner, 'watch.start', { minutes: 5 });
    expect(runtime.subscriptions(owner)).toEqual([expect.objectContaining({ watchId, mode: 'batch', minutes: 5, nextDueAt: null })]);
    await drained();
    expect(sent).toHaveLength(1);
    await accept('b');
    await later(4);
    expect(sent).toHaveLength(1);
    await later(1);
    expect(sent).toHaveLength(2);
    await runtime.execute(owner, 'watch.stop', {});
    expect(runtime.subscriptions(owner)).toEqual([]);
    await accept('c');
    expect(runtime.subscriptions(owner)).toEqual([expect.objectContaining({ watchId: 'lead-default', minutes: 2 })]);
  });

  it('keeps its default id for the watch over every session', async () => {
    await expect(runtime.execute(owner, 'watch.start', { watchId: 'lead-default', mode: 'batch', minutes: 5, childIds: ['ses_one'] }))
      .rejects.toMatchObject({ statusCode: 400 });
  });

  it('reads one long report whole and shares the message between several', async () => {
    await accept('a', 'done', 'ses_one', 'x'.repeat(6000));
    await later(20);
    expect(sent[0].text).toContain('x'.repeat(6000));
    for (const child of ['ses_one', 'ses_two', 'ses_three']) await accept(child, 'done', child, child === 'ses_three' ? 'short' : child.repeat(2000));
    await later(20);
    expect(sent[1].text.length).toBeLessThanOrEqual(8000);
    const lines = sent[1].text.split('\n').slice(-3);
    expect(lines[0]).toBe('ses_three (done): short');
    expect(lines[1].length).toBeGreaterThan(2800);
    expect(Math.abs(lines[1].length - lines[2].length)).toBeLessThan(5);
  });

  it('gets what pends when every session stopped', async () => {
    await accept('a');
    runtime.reports.flush(owner, { everyoneStopped: true });
    await drained();
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toMatch(/^The board\n/);
    expect(runtime.subscriptions(owner)[0].nextDueAt).toBeNull();
  });
});

it('reads stored overview and intervention watches as batch, and an unreadable one holds up nobody', async () => {
  runtime.stop();
  const db = openOrchestrator(directory);
  const store = (id, sub, due) => db.run('INSERT INTO watch_subscriptions VALUES(?,?,?,?)', [id, 'w', due, JSON.stringify(sub)]);
  const stored = (id, config, due) => store(id, { owner: id, watchId: 'w', config, revision: 'r', due, sample: null, unavailable: false }, due);
  const event = (id, seen) => db.run('INSERT INTO watch_events(owner,id,watch,child,deferred,pending,payload) VALUES(?,?,?,?,1,1,?)',
    [id, seen, 'w', 'ses_child', JSON.stringify({ id: seen, at: now, watchId: 'w', source: 'session', sessionId: 'ses_child', state: 'done', text: 'stored answer' })]);
  store('ses_broken', { config: { mode: 'unknown' } }, now - 1);
  event('ses_broken', 'broken');
  stored('ses_overview', { mode: 'overview', minutes: 7 }, now);
  event('ses_overview', 'seen');
  stored('ses_intervention', { mode: 'intervention', childIds: ['ses_child'] }, null);
  db.run('INSERT INTO watch_events(owner,id,watch,child,deferred,pending,payload) VALUES(?,?,?,?,0,0,?)',
    ['ses_overview', 'old', 'w', null, JSON.stringify({ id: 'old', at: now, watchId: 'w', source: 'overview', state: 'overview', text: 'Scheduled overview' })]);
  db.run('INSERT INTO watch_deliveries VALUES(?,?,?)', ['queued', 'ses_overview', JSON.stringify({ sessionID: 'ses_overview', id: 'queued', text: 'Queued', description: 'Watch: overview',
    metadata: { source: 'openchamber-watch', watchId: 'w', batchId: 'queued', count: 0, kind: 'overview' } })]);
  db.close();
  runtime = start();
  await drained();
  expect(sent.map((batch) => batch.sessionID).sort()).toEqual(['ses_broken', 'ses_overview', 'ses_overview']);
  expect(sent.filter((batch) => batch.text.includes('stored answer'))).toHaveLength(2);
  expect(runtime.subscriptions('ses_overview')).toEqual([expect.objectContaining({ mode: 'batch', minutes: 7, nextDueAt: null })]);
  expect(runtime.read('ses_overview', {}).events).toContainEqual(expect.objectContaining({ id: 'old', source: 'overview' }));
  expect(runtime.subscriptions('ses_intervention')).toEqual([expect.objectContaining({ mode: 'batch', minutes: 20, childIds: ['ses_child'] })]);
  expect(await runtime.reports.accept('ses_intervention', 'new', report('done'), true)).toBe(true);
  now += 20 * 60_000;
  await drained();
  expect(sent.at(-1)).toMatchObject({ sessionID: 'ses_intervention', metadata: { count: 1, kind: 'batch' } });
  await expect(runtime.execute(owner, 'watch.start', { mode: 'overview', minutes: 5 })).rejects.toMatchObject({ statusCode: 400 });
});

it('reconciles a transient 409 and rotates a frozen batch ID once on a genuine 409 conflict', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await runtime.execute(owner, 'watch.start', { mode: 'batch', minutes: 1 });
  await runtime.reports.accept(owner, 'm1', report('done', 'first'), true);
  runtime.stop();
  let conflictingId = null;
  runtime = start(async (batch) => {
    sent.push(batch);
    conflictingId ??= batch.id;
    if (batch.id === conflictingId) throw Object.assign(new Error('conflict'), { _tag: 'ConflictError' });
  });
  now += 90_000;
  await runtime.reconcile();

  expect(sent).toHaveLength(3);
  expect(sent[0].id).toBe(conflictingId);
  expect(sent[1].id).toBe(conflictingId);
  expect(sent[2].id).not.toBe(conflictingId);
  expect(sent[2].metadata.batchId).toBe(sent[2].id);
  expect(runtime.read(owner, {}).events[0].batchId).toBe(sent[2].id);
  expect(warn).toHaveBeenCalled();

  await runtime.reports.accept(owner, 'm2', report('done', 'second'), true);
  runtime.stop();
  const stuckSent = [];
  runtime = start(async (batch) => {
    stuckSent.push(batch.id);
    throw Object.assign(new Error('conflict'), { status: 409 });
  });
  now += 90_000;
  await runtime.reconcile();
  expect(new Set(stuckSent).size).toBe(2);
  const db = openOrchestrator(directory);
  expect(db.all('SELECT id FROM watch_deliveries')).toHaveLength(1);
  db.close();
  warn.mockRestore();
});
