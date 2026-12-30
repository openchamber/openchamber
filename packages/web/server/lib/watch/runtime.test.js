import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildDispatchResultMessage } from '../dispatch-results/message.js';
import { createResultDelivery } from '../nodes/result-delivery.js';
import { openOrchestrator } from '../orchestrator/database.js';
import { createWatchRuntime } from './runtime.js';
import { createWatchServer } from './server.js';
import { createModelSwitchOwnerNotice } from '../limit-failover/owner-notice.js';
import { prepareWake } from './handoff.js';
import { routeAssignments } from '../openchamber-control/assignment-routing.js';
import { createLeadActions } from '../session-lead/actions.js';
import { createWorkBoard } from '../work-board/board.js';
import { batchResult, rememberEndings } from '../pools/task-ending.js';

const owner = 'ses_parent';
let directory;
let now;
let runtime;
let sent;
let leads;
let work;
const lead = { known: (id) => leads.has(id), check: async (id) => leads.has(id) };
const start = (send = async (batch) => sent.push(batch), onDeferred) => createWatchRuntime({
  onDeferred, lead, readWork: async () => work,
  dataDir: directory, now: () => now, send, archiveState: async () => 'active',
  recordReport: async () => {}, readUsage: async () => null,
});
beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), 'oc-watch-'));
  now = Date.now();
  sent = [];
  leads = new Set();
  work = { busy: true, completed: [] };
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
  runtime.reports.check(owner);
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

  const live = (active = {}, inbox = [], time = {}, check = async () => work, get = async () => ({ time })) => {
    runtime.stop();
    const session = {
      active: async () => active, inbox: { list: async () => inbox }, get,
      synthetic: async message => sent.push(message),
    };
    runtime = createWatchServer({
      client: () => ({ session }), lead, dataDir: directory, archiveState: async () => 'active',
      recordReport: () => {}, broadcast: () => {}, readWork: check,
    });
    work.busy = false;
  };

  it('wakes the lead once when a quiet fallback notice is still in the inbox', async () => {
    const inbox = [];
    const tell = createModelSwitchOwnerNotice(() => ({ session: {
      get: async () => ({ id: 'ses_child', metadata: { openchamber: { kind: 'operator-child', parentID: owner } } }),
      synthetic: async ({ sessionID, resume, text, metadata }) => {
        expect(sessionID).toBe(owner);
        expect(resume).toBe(false);
        inbox.push({ type: 'synthetic', payload: { text, metadata } });
      },
    } }));
    live({}, inbox);
    expect(await tell({ kind: 'model', sessionId: 'ses_child', providerId: 'a', modelId: 'one', toProviderId: 'b', toModelId: 'two' })).toBe(true);
    await accept('stop');
    await drained();
    expect(sent).toMatchObject([{ resume: true, text: expect.stringContaining('The last work') }]);
  });

  it.each(['active', 'queued', 'finished'])('consumes the last stop when a lead is already %s', async state => {
    const active = state === 'active' ? { [owner]: { type: 'running' } } : {};
    const inbox = state === 'queued' ? [{ type: 'synthetic', payload: { metadata: { source: 'shell' } } }] : [];
    const time = {};
    live(active, inbox, time, async () => {
      if (state === 'finished') time.idle = Date.now() + 1;
      return work;
    });
    await accept('stop');
    await drained();
    delete active[owner];
    inbox.length = 0;
    await drained();
    expect(sent).toEqual([]);
  });

  it.each(['active', 'queued'])('combines alerts behind an %s turn', async state => {
    const active = state === 'active' ? { [owner]: { type: 'running' } } : {};
    const inbox = state === 'queued' ? [{ type: 'user' }] : [];
    live(active, inbox);
    await accept('decision', 'needs-decision', 'ses_question');
    await runtime.reports.accept(owner, 'missing', report(undefined, 'Stopped', 'ses_missing'), true);
    prepareWake('session.send', { wakeOnDone: true }, owner, true, runtime).assigned({ sessionId: 'ses_one', promptDispatched: true });
    await accept('requested', 'done', 'ses_one');
    await drained();
    expect(sent).toHaveLength(0);
    delete active[owner];
    inbox.length = 0;
    runtime.processPayload({ type: 'session.idle', properties: { sessionID: owner } });
    await drained();
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toMatch(/decision[\s\S]*without a result[\s\S]*ses_one/);
    expect(sent.every(message => message.delivery === 'queue' && message.resume)).toBe(true);
  });

  it('checks for a later turn before retrying a stop across restart', async () => {
    const get = vi.fn().mockRejectedValue(new Error('offline'));
    live({}, [], {}, undefined, get);
    await accept('stop');
    await drained();
    expect(get).toHaveBeenCalled();
    live({}, [], { idle: Date.now() });
    await drained();
    expect(sent).toEqual([]);
  });

  it('withdraws a pending stop when new work starts during the final owner check', async () => {
    const checking = Promise.withResolvers();
    const read = Promise.withResolvers();
    live({}, [], {}, undefined, () => { checking.resolve(); return read.promise; });
    await accept('earlier');
    await checking.promise;
    work.busy = true;
    runtime.started(owner);
    read.resolve({ time: {} });
    await drained();
    expect(sent).toEqual([]);
    work.busy = false;
    await accept('later', 'done', 'ses_next');
    await drained();
    expect(sent.map(s => s.text)).toEqual([expect.stringContaining('ses_next')]);
  });

  it('still wakes an idle lead for the last child or squad even after an earlier turn', async () => {
    live({}, [], { idle: Date.now() - 500 });
    await accept('child');
    await drained();
    runtime.started(owner);
    await drained();
    expect(sent.map(s => s.text)).toEqual([expect.stringContaining('The last work'), expect.stringContaining('The last work')]);
  });

  it('keeps finished work and negative results off the lead’s session while other work runs', async () => {
    expect(await accept('a')).toBe(true);
    expect(await accept('b', 'failed')).toBe(true);
    await later(120);
    expect(sent).toEqual([]);
    expect(runtime.subscriptions(owner)).toEqual([]);
    expect(runtime.read(owner, {}).events.map(e => e.state)).toEqual(['done', 'failed']);
  });

  const caused = (cause, status, state = 'completed') => {
    const message = report(status);
    Object.assign(message.metadata, { cause, state, wakesLead: true });
    return message;
  };

  it('hears a decision immediately, while an older answer or indirect request stays on the board', async () => {
    for (const [id, message] of [report('needs-decision'), caused('asks', 'waiting'), caused('answer', 'done')].entries()) {
      expect(await runtime.reports.accept(owner, String(id), message, true)).toBe(true);
    }
    await drained();
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain('needs a decision');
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

  it('records legacy waiting notes without delivering a batch', async () => {
    for (const [id, message] of [caused('reply', 'waiting'), caused(undefined, 'waiting'), caused('hung', 'waiting')].entries()) {
      expect(await runtime.reports.accept(owner, String(id), message, true)).toBe(true);
    }
    await later(2);
    expect(sent).toEqual([]);
  });

  it('keeps a waiting note from an older machine out of the lead session', async () => {
    const message = caused(undefined, 'waiting');
    message.text += '\nSomething it runs waits on an answer or an approval right now.';
    expect(await runtime.reports.accept(owner, 'old', message, true)).toBe(true);
  });

  it('distinguishes a failed report from a missing report and a failed turn', async () => {
    const stopped = [report('done'), report('failed'), report(undefined), caused('stopped', 'waiting'), caused(undefined, undefined, 'error')];
    for (const [id, message] of stopped.entries()) expect(await runtime.reports.accept(owner, String(id), message, true)).toBe(true);
    const note = { id: 'squad-note', squad: 'squad_1', kind: 'result', text: 'All 3 tasks are done' };
    expect(await runtime.reports.acceptNote(owner, note)).toBe(true);
    expect(await runtime.reports.acceptNote(owner, note)).toBe(true);
    await later(2);
    expect(sent.reduce((n, m) => n + m.metadata.count, 0)).toBe(2);
    expect(sent.every(m => m.text.includes('stopped without a result'))).toBe(true);
    expect(sent.every(m => m.text.includes('Last assistant message') && !m.text.includes('Full report'))).toBe(true);
    expect(runtime.reports.pendingChildren(owner)).toEqual([]);
    await later(30);
    expect(sent.reduce((n, m) => n + m.metadata.count, 0)).toBe(2);
  });

  it('leaves a regular owner’s squad alone and blocks batch and immediate report subscriptions for leads', async () => {
    const note = { id: 'n', squad: 'squad_1', kind: 'stall', text: 'Silent' };
    expect(await runtime.reports.acceptNote('ses_other', note)).toBe(false);
    await expect(runtime.execute(owner, 'watch.start', { mode: 'immediate' })).rejects.toMatchObject({ statusCode: 400 });
    expect(await runtime.reports.acceptNote(owner, note)).toBe(true);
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

  const dispatch = execute => routeAssignments({ watchRuntime: runtime }, {
    assertAllowed: async () => ({ openchamber: { lead: { at: 1 } } }),
  }, execute);
  const send = (execute, sessionId, wakeOnDone) => dispatch(execute)('session.send', { sessionId, prompt: 'Build', wakeOnDone }, '/repo', { contextSessionId: owner });

  it.each([true, false])('changes a running session from %s while retaining its report', async initial => {
    const db = openOrchestrator(directory);
    const member = { sessionId: 'ses_one', state: 'working', stateSince: now, subtree: {}, assignments: 1 };
    const createError = message => new Error(message);
    const board = createWorkBoard({
      database: () => db, createError,
      readTeam: async () => ({ complete: true, members: [member], totals: { lead: {} } }),
      readRuns: async () => [], readSquads: () => ({ squads: [], closedTasks: 0, followUps: new Set() }),
    });
    const actions = createLeadActions({ board, createError, getSession: async id => ({ id, metadata: { openchamber: { lead: { at: 1 } } } }) });
    const call = (name, input = {}) => actions.execute(name, input, owner, undefined, runtime.wakes);
    try {
      await send(async () => ({ sessionId: member.sessionId, promptDispatched: true, resultDelivery: { status: 'scheduled' } }), member.sessionId, initial ? undefined : false);
      expect((await call('lead.board')).board).toContain(`finish wake: ${initial ? 'on' : 'off'}`);
      await call('lead.wake', { item: member.sessionId, wakeOnDone: !initial });
      await expect(call('lead.wake', { item: 'ses_stranger', wakeOnDone: true })).rejects.toThrow(/running session/);
      await accept('built', 'done', member.sessionId, 'Built the app');
      await drained();
      expect(sent).toHaveLength(initial ? 0 : 1);
      expect(runtime.read(owner, {}).events[0].text).toContain('Built the app');
    } finally {
      db.close();
    }
  });

  it('can leave a continuation on the board even when its earlier prompt requested a wake', async () => {
    const sentPrompt = async () => ({ sessionId: 'ses_one', promptDispatched: true, resultDelivery: { status: 'pending' } });
    await send(sentPrompt, 'ses_one', true);
    await accept('asks', 'needs-decision', 'ses_one');
    await drained();
    await send(sentPrompt, 'ses_one', false);
    await accept('built', 'done', 'ses_one');
    await drained();
    expect(sent).toHaveLength(1);
    expect(runtime.read(owner, {}).events.map(event => event.state)).toEqual(['needs-decision', 'done']);
  });

  it('accounts for a silent remote machine and cancellation, without waiting for rework or follow-ups', async () => {
    const item = 'squad_abc#1';
    const pool = { poolId: 'pool_abc', goal: 'Test build', tasks: [
      { key: 'a', batch: 1, state: 'done', outcome: 'pass' },
      { key: 'b', batch: 1, state: 'running', attempt: { placed: { name: 'Linux' }, progressAt: 1 } },
      { key: 'c', batch: 1, state: 'cancelled', reason: 'withdrawn' },
      { key: 'extra', state: 'running' },
    ] };
    runtime.started(owner, [{ item, choice: {} }]);
    rememberEndings(pool);
    expect(batchResult(pool, item)).toBeUndefined();
    pool.tasks[0].state = 'queued';
    pool.tasks[1].attempt.stallAt = 10;
    rememberEndings(pool);
    work.completed.push({ item, text: batchResult(pool, item) });
    work.busy = false;
    await drained();
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toMatch(/2 of 3 finished[\s\S]*Linux silent[\s\S]*withdrawn/);
  });

  it('releases a group slot if a member never starts and ignores subsequent unrelated results from it', async () => {
    const choice = { group: 'retry', total: 2, note: 'Compare targets' };
    await expect(send(vi.fn(), 'ses_one', choice)).rejects.toThrow(/true, false/);
    runtime.started(owner, [{ item: 'ses_one', choice }]);
    await accept('one', 'done', 'ses_one');
    await expect(send(async () => { throw new Error('No slot'); }, 'ses_rejected', choice)).rejects.toThrow('No slot');
    await send(async () => ({ sessionId: 'ses_failed', promptDispatched: false }), 'ses_failed', choice);
    await accept('unrelated', 'done', 'ses_failed');
    await drained();
    expect(sent).toEqual([]);
    await send(async () => ({ sessionId: 'ses_two', promptDispatched: true }), 'ses_two', choice);
    await accept('two', 'done', 'ses_two');
    await drained();
    expect(sent.map(s => s.text)).toEqual([expect.stringContaining('Compare targets')]);
  });

  it('reconciles only the new answer when a create receipt first identifies the session', async () => {
    await accept('old', 'done', 'ses_fast', 'Previous response');
    const call = prepareWake('session.create', { wakeOnDone: { note: 'Read the new build' } }, owner, true, runtime);
    await accept('wait', 'waiting', 'ses_fast');
    await accept('fresh', 'done', 'ses_fast', 'New response');
    await drained();
    call.assigned({ sessionId: 'ses_fast', promptDispatched: true });
    await drained();
    expect(sent.map(s => s.text)).toEqual([expect.stringContaining('New response')]);
    expect(sent[0].text).toContain('Read the new build');
  });

  it('keeps a requested single wake across a restart before the dispatch returns', async () => {
    work.busy = false;
    await send(async () => {
      runtime.stop();
      runtime = start();
      await drained();
      expect(sent).toEqual([]);
      await accept('early', 'done', 'ses_fast');
      return { sessionId: 'ses_fast', promptDispatched: true };
    }, 'ses_fast', { note: 'Compare packages' });
    await drained();
    expect(sent.map(s => s.text)).toEqual([expect.stringContaining('Compare packages')]);
  });

  it.each(['failed', 'cancelled'])('wakes by default even when a %s member beats its dispatch receipt', async state => {
    await send(async () => {
      if (state === 'failed') await accept('early', state, 'ses_fast');
      else {
        const message = report(undefined, 'Cancelled', 'ses_fast');
        message.metadata.state = 'cancelled';
        await runtime.reports.accept(owner, 'early', message, true);
      }
      return { sessionId: 'ses_fast', promptDispatched: true };
    }, 'ses_fast');
    await drained();
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain('ses_fast');
  });

  it('waits for a whole mixed group even when the first result beats registration of the second and the server restarts', async () => {
    const wakeOnDone = { group: 'release', total: 2, note: 'Compare both builds' };
    runtime.started(owner, [{ item: 'ses_one', choice: wakeOnDone }]);
    expect(() => prepareWake('session.send', { wakeOnDone: { ...wakeOnDone, total: 3 } }, owner, true, runtime)).toThrow(/expects 2/);
    await accept('a', 'done', 'ses_one');
    runtime.started(owner, [{ item: 'squad_1/build', choice: wakeOnDone }]);
    await drained();
    expect(sent).toEqual([]);
    runtime.stop();
    runtime = start();
    work.completed.push({ item: 'squad_1/build', text: 'Linux passed' });
    await drained();
    await drained();
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain('Compare both builds');
    expect(sent[0].text).toContain('Linux passed');
  });

  it('keeps its default id for the watch over every session', async () => {
    await expect(runtime.execute(owner, 'watch.start', { watchId: 'lead-default', mode: 'batch', minutes: 5, childIds: ['ses_one'] }))
      .rejects.toMatchObject({ statusCode: 400 });
  });

  it('bounds the requested answer, preserves the full report and does not send a second alert for the final stop', async () => {
    work.busy = false;
    prepareWake('session.send', { wakeOnDone: true }, owner, true, runtime).assigned({ sessionId: 'ses_one', promptDispatched: true });
    await accept('a', 'done', 'ses_one', 'x'.repeat(6000));
    await later(20);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain('lead.board');
    expect(sent[0].text.length).toBeLessThan(4200);
    expect(runtime.read(owner, {}).events[0].text).toHaveLength(6000);
  });

  it('wakes again for a background command that finishes after a requested answer', async () => {
    work.independentWork = true;
    prepareWake('session.send', { wakeOnDone: true }, owner, true, runtime).assigned({ sessionId: 'ses_child', promptDispatched: true });
    await accept('a');
    await drained();
    expect(sent).toHaveLength(1);
    work = { busy: false, completed: [] };
    await drained();
    expect(sent.map(s => s.text)).toEqual([expect.stringContaining('Your assignment'), 'The last work you had running stopped.']);
  });

  it('retires a pending legacy batch without losing the report or sending a prompt', async () => {
    leads.delete(owner);
    await runtime.execute(owner, 'watch.start', { mode: 'batch', minutes: 1 });
    await accept('old');
    await drained();
    runtime.stop();
    leads.add(owner);
    runtime = start();
    await later(2);
    expect(runtime.read(owner, {}).events[0].id).toBe('old');
    expect(runtime.subscriptions(owner)).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('wakes once when work stops, across restart, and rearms only for new work', async () => {
    await accept('a');
    await drained();
    runtime.stop();
    runtime = start();
    work.busy = false;
    await drained();
    await accept('a');
    await accept('w', 'waiting');
    await drained();
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toMatch(/^The last work/);
    runtime.started(owner);
    await drained();
    expect(sent).toHaveLength(2);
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
