import fsPromises, { mkdtemp, rm, writeFile } from 'node:fs/promises';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLeadJournal } from './journal.js';
import { measureAssignment } from '../dispatch-results/assignment.js';
import { createLeadOverview } from './overview.js';
import { summaryChanges, summaryFacts, summaryLeak, summaryPrompt, userLanguage } from './summary.js';
import { createDirections } from './directions.js';
import { createStrategy } from './strategy.js';
import { createLeadTeam } from './team.js';
import { createLeadActions } from './actions.js';
import { createSessionLeadServer } from './server.js';
import { createSessionKnowledgeRuntime, KNOWLEDGE_ENTRY_KEYS } from '../session-knowledge/runtime.js';
import { reviewContext, reviewRecords } from './review.js';
import { reviewWindow } from './review-window.js';
import { REVIEW_AGENT, REVIEW_SYSTEM } from '../opencode/review-plugin.js';
import { createPoolStore } from '../pools/store.js';
import { create } from '../pools/queue.js';
import { createRoster } from './roster.js';
import { createPublications } from './publication.js';
import { createSessionActivityProbe } from '../opencode/session-activity.js';
import { mergeMetadataPatch } from '../openchamber-sessions/session-metadata-store.js';
import { createSettingsRuntime, readPersistedLocale } from '../settings/settings-runtime.js';
import { isString } from '../shared/object-guards.js';

const HOUR = 3_600_000;
const owner = 'ses_owner';
const message = { text: 'Passed on the phone', metadata: { sessionID: 'ses_child', state: 'completed', origin: { name: 'node' } } };
const createError = (message, status) => Object.assign(new Error(message), { status });
let dataDir;
let journal;

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), 'lead-journal-'));
  journal = createLeadJournal(dataDir, createError);
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  journal.close();
  await rm(dataDir, { force: true, recursive: true });
});

const facts = (...titles) => ({
  questions: [], published: [],
  board: {
    at: HOUR, complete: true, closedTasks: 0, unread: [],
    spend: { tokens: null, cost: null, missing: 0, own: null },
    items: titles.map((title, index) => ({
      id: `squad_a/part-${index}`, kind: 'task', title, state: 'working', since: 0, attempts: 1,
    })),
  },
});
const localeSources = {
  readWaits: async () => [], readPoolStatus: () => [], ready: async () => true,
  buildOpenCodeUrl: (route) => `http://localhost${route}`, getOpenCodeAuthHeaders: () => ({}),
  listLeads: async () => [{ id: owner, directory: dataDir }], pendingRequests: () => ({}),
  readInstanceSettings: async () => ({ leadsAutoCompact: false }),
};
const startOverview = async (server, replies = {}, users = []) => {
  vi.stubGlobal('fetch', async input => {
    const url = new URL(input instanceof Request ? input.url : input);
    const id = url.pathname.split('/').pop();
    if (url.searchParams.get('type') === 'user') return Response.json({ data: users });
    if (Object.hasOwn(replies, id)) return Response.json({ data: replies[id] });
    return Response.json({ data: url.pathname.endsWith('/active') ? {} : [] });
  });
  server.onStreamStatus({ type: 'connect' });
  await vi.advanceTimersByTimeAsync(100);
  journal.add(owner, { topic: 'Phones', decision: 'Support offline reading', reason: 'Travel' }, HOUR);
};

const sources = {
  readDirections: () => new Map(),
  listPools: () => [],
  readWatch: () => [],
  clock: () => ({ active: false, activeMs: 0 }),
  eligible: () => true,
};

describe('lead history', () => {
  it('refreshes the open panel and current instructions after ordinary edits, replacement and removal without compaction', async () => {
    const held = new Map();
    const writes = [];
    const broadcast = vi.fn();
    const onTeamRulesChanged = vi.fn();
    const readSessionMetadata = async id => id === owner ? { openchamber: { lead: { at: 1 } } } : {};
    const server = createSessionLeadServer({
      ...localeSources, ...sources, dataDir, readSessionMetadata, createError, broadcast, onTeamRulesChanged,
      indexed: () => null,
      resolveSessionDirectory: async () => dataDir, readOverviewLocale: async () => 'en',
      syncBriefEntry: (...args) => knowledge.syncLeadBrief(...args),
    });
    const knowledge = createSessionKnowledgeRuntime({
      readSessionMetadata, readLeadBrief: server.readBriefForEntry, resolveProjectId: async () => null,
      isMemoryToolAvailable: async () => false, isSessionLinkingAvailable: async () => true,
      instructionEntries: {
        list: async () => [...held].map(([key, value]) => ({ key, value })),
        put: async (id, directory, key, value) => { writes.push({ id, directory, key, value }); held.set(key, value); },
        remove: async (_id, _dir, key) => held.delete(key),
      },
    });
    const { leadBrief, leadDecisions } = KNOWLEDGE_ENTRY_KEYS;
    try {
      expect(await knowledge.sync(owner, dataDir)).toBe(true);
      const { file } = await server.actions.execute('lead.brief', {}, owner);
      const rules = path.join(dataDir, 'leads', `${owner}.team.md`);
      expect(held.get(leadBrief)).toContain(file);
      expect(held.get(leadBrief)).toContain(rules);
      await knowledge.syncLeadBrief(owner, dataDir, 'Recorded decision');
      writes.length = 0;
      await writeFile(file, 'Ship');
      await vi.waitFor(() => expect(held.get(leadBrief)).toContain('Current brief:\nShip'));
      expect(broadcast).toHaveBeenCalledWith({ type: 'openchamber:lead-brief-changed', properties: { sessionId: owner } });
      expect(held.get(leadBrief)).not.toContain('Recorded decision');
      expect(held.get(leadDecisions)).toBe('Recorded decision');
      await knowledge.sync(owner, dataDir);
      await knowledge.syncLeadBrief(owner, dataDir);
      expect(writes).toEqual([{ id: owner, directory: dataDir, key: leadBrief, value: held.get(leadBrief) }]);
      await writeFile(`${file}.tmp`, 'Test first');
      await fsPromises.rename(`${file}.tmp`, file);
      await vi.waitFor(() => expect(held.get(leadBrief)).toContain('Test first'));
      expect(held.get(leadBrief)).not.toContain('Ship');
      expect(await server.actions.execute('lead.readBrief', { sessionId: owner }, null)).toEqual({ sessionId: owner, brief: 'Test first' });
      await writeFile(rules, 'Team only');
      await vi.waitFor(() => expect(onTeamRulesChanged).toHaveBeenCalledWith(owner));
      expect(writes).toHaveLength(2);
      await rm(file);
      await vi.waitFor(() => expect(held.get(leadBrief)).toContain('No brief yet'));
      expect(writes).toHaveLength(3);
      expect(await knowledge.syncLeadBrief('ses_child', dataDir)).toBe(false);
      expect(writes).toHaveLength(3);
    } finally {
      server.stop();
    }
  });

  it('shares a large inventory across compact readers, retaining closed history and updating only the active assignment', () => {
    vi.useFakeTimers();
    vi.setSystemTime(100);
    const rows = Array.from({ length: 1726 }, (_, i) => ({ id: `w${i}`, title: `Worker ${i}`, parentID: owner, tokens: 1, created: 1 }));
    const entries = vi.fn(() => [{ id: owner, tokens: 10 }, ...rows]);
    const tracks = createDirections({ journal, entries, complete: () => true, createError, ...sources });
    const roster = createRoster(journal, () => {}, tracks);
    const actions = createLeadActions({ journal, directions: tracks, changedOverview: () => {} });
    const items = Array.from({ length: 8 }, (_, i) => ({ id: `d${i}`, title: `Title ${i}`, line: 'Ready' }));
    tracks.save(owner, undefined, items, 1);
    tracks.save(owner, undefined, items.slice(3).map(({ id }) => ({ id, close: true })), 50);
    journal.database().transaction(() => rows.forEach(({ id }, i) => {
      actions.assign(owner, `a${i}`, id, `d${i % 8}`, 10);
      journal.database().run('INSERT INTO lead_intervals VALUES(?,?,?,?)', [owner, id, 2, 8]);
    }));
    const read = (compact = true, directionId) => tracks.project(owner, undefined, [], 20, roster.live(owner), () => true,
      undefined, undefined, { compact, directionId });
    const cold = read();
    const closed = cold.directions.find(item => item.id === 'd5');
    expect(closed).not.toHaveProperty('evidence');
    roster.transition(owner, 'w0', true);
    vi.setSystemTime(120);
    for (let client = 0; client < 3; client++) {
      const view = read();
      expect(view.stats).toMatchObject({ activeAgents: 1, agents: 1726, tokens: 1736 });
      expect(view.directions.find(item => item.id === 'd5')).toBe(closed);
      expect(view.directions.find(item => item.id === 'd0').stats).toMatchObject({ activeAgents: 1, activeMs: 20 });
    }
    vi.setSystemTime(130);
    expect(read().directions.find(item => item.id === 'd0').stats.activeMs).toBe(30);
    expect(read(true, 'd0').directions[0].sessions[0]).toMatchObject({ sessionId: 'w0', active: true });
    roster.transition(owner, 'w0', false);
    tracks.usageChanged({ ...rows[0], tokens: 9 });
    const idle = read();
    expect(idle.stats).toMatchObject({ activeAgents: 0, tokens: 1744 });
    expect(entries).toHaveBeenCalledTimes(1);
    rows[0].tokens = 9;
    expect(idle.stats).toEqual(read(false).stats);
    actions.assign(owner, 'later', 'w0', 'd2', 140);
    vi.setSystemTime(150);
    roster.transition(owner, 'w0', true);
    expect(read().directions.find(item => item.id === 'd2').stats.activeAgents).toBe(1);
    expect(read().directions.find(item => item.id === 'd0').stats.activeAgents).toBe(0);
  });

  it('recovers multiple publications in one descending walk across page boundaries and concurrent idle signals', async () => {
    const answer = id => ({ id, type: 'assistant', content: [{ type: 'text', text: id }], finish: 'stop', time: { completed: 1 } });
    const idle = { id: 'idle', type: 'idle', outcome: 'succeeded' };
    const list = vi.fn(async ({ cursor }) => cursor
      ? { data: [answer('step1'), { ...idle, id: 'earlier' }, answer('second'), answer('step2')] }
      : { data: [idle, answer('first')], cursor: { next: 'next' } });
    const published = [];
    const runtime = createPublications(journal, () => ({ message: { list } }), async () => dataDir, async (_, decide) => {
      published.push(...Object.keys(decide({ openchamber: { lead: { at: 1 } } }).openchamber.leadPublished));
      return { changed: true };
    });
    journal.stagePublication(owner, 'step1', 1);
    journal.stagePublication(owner, 'step2', 1);
    runtime.recover();
    runtime.idle(owner);
    await vi.waitFor(() => expect(journal.publications.has(owner)).toBe(false));
    expect(published.sort()).toEqual(['first', 'second']);
    expect(list).toHaveBeenCalledTimes(2);
    runtime.stop();
  });
  it('orders working agents by the same assignment-scoped membership as the footer', () => {
    const entries = () => [{ id: owner }, { id: 'worker', parentID: owner }, { id: 'idle', parentID: owner }];
    const tracks = createDirections({ journal, entries, complete: () => true, createError, ...sources });
    const roster = createRoster(journal, () => {});
    roster.record(owner, { sessionId: 'worker', nodeId: 'node', parentSessionId: owner, settled: false });
    const actions = createLeadActions({ journal, changedOverview: () => {} });
    tracks.save(owner, undefined, [
      { id: 'a', title: 'First', line: 'First' },
      { id: 'b', title: 'Second', line: 'Second', sessionIds: ['worker'] },
    ], 1);
    actions.assign(owner, 'local', 'worker', 'a', 2);
    actions.assign(owner, 'remote', 'node:worker', 'a', 3);
    actions.assign(owner, 'idle', 'idle', 'a', 4);
    const read = (id) => tracks.project(owner, undefined, [], 0, roster.live(owner), () => true).directions.find((d) => d.id === id);
    roster.transition(owner, 'worker', true);
    roster.transition(owner, 'node:worker', true);
    expect(read('a')).toMatchObject({ stats: { activeAgents: 2 }, sessions: [
      { machineId: 'node', active: true }, { machineId: null, active: true }, { sessionId: 'idle', active: false },
    ] });
    expect(read('b').sessions.every((session) => !session.active)).toBe(true);
    actions.assign(owner, 'reuse', 'worker', 'b', 5);
    expect(read('a')).toMatchObject({ stats: { activeAgents: 1 }, sessions: [
      { machineId: 'node', active: true }, { sessionId: 'idle', active: false }, { sessionId: 'worker', active: false },
    ] });
    roster.transition(owner, 'node:worker', false);
    expect(read('a').stats.activeAgents).toBe(0);
    expect(read('a').sessions.every((session) => !session.active)).toBe(true);
  });

  it('separates reused workers by prompt across restart and allows a citation without importing its session', () => {
    const entries = () => [
      { id: owner, tokens: 1 }, { id: 'w', parentID: owner, tokens: 900, idle: 40 },
      { id: 'old', parentID: 'w', created: 2, idle: 8, tokens: 80 },
      { id: 'check', parentID: 'w', created: 12, idle: 18, tokens: 7, cost: 0.25 },
    ];
    const make = () => createDirections({ journal, entries, complete: () => true, createError, ...sources });
    const tracks = make();
    const overview = createLeadOverview({ journal, ...sources });
    const actions = createLeadActions({ journal, changedOverview: () => {} });
    const record = (id, assignment) => overview.recordReport(owner, id, { text: id,
      metadata: { sessionID: 'w', state: 'completed', assignment } });
    record('legacy', undefined);
    for (const [id, start] of [['a', 10], ['b', 30]]) {
      tracks.save(owner, undefined, [{ id, title: id, line: id }], start);
      actions.assign(owner, id, 'w', id, start);
      journal.database().run('INSERT INTO lead_intervals VALUES(?,?,?,?)', [owner, 'w', start, start + 10]);
      const measured = measureAssignment([
        { type: 'idle', id: 'stop', time: { created: start + 10 } },
        { type: 'assistant', id: 'answer', time: { created: start + 1 }, cost: 1,
          tokens: { input: start, output: 1, reasoning: 0, cache: { read: 1, write: 0 } } },
        { type: 'user', id, time: { created: start } },
      ]);
      record(id, measured);
      record(id, measured);
    }
    tracks.save(owner, undefined, [{ id: 'a', close: true }], 21);
    tracks.save(owner, undefined, [
      { id: 'old', title: 'Old', line: 'Old', sessionIds: ['w'] },
      { id: 'cite', title: 'Cite', line: 'Cite', assignmentIds: ['b'], reportIds: ['legacy'] },
    ], 45);
    journal.close();
    journal = createLeadJournal(dataDir, createError);
    const result = make().project(owner, undefined, [], 20, new Map([['w', Date.now()]]), () => true);
    const find = (id) => result.directions.find((row) => row.id === id);
    expect(find('a')).toMatchObject({ evidence: [{ id: 'a' }], stats: { agents: 2, activeAgents: 0, tokens: 19, cost: 1.25, activeMs: 10 } });
    expect(find('b')).toMatchObject({ evidence: [{ id: 'b' }], stats: { agents: 1, tokens: 32, cost: 1 } });
    expect(find('old')).toMatchObject({ sessions: [{ sessionId: 'w' }], evidence: [], stats: { agents: 0, tokens: null } });
    expect(find('cite')).toMatchObject({ evidence: [{ id: 'b' }, { id: 'legacy' }], stats: { agents: 1, tokens: 32 } });
    expect(result.stats).toMatchObject({ agents: 3, tokens: 988, activeAgents: 1 });
    expect(() => make().validate('another', undefined, { questions: [], tracks: [{ id: 'x', assignmentIds: ['a'] }] })).toThrow();
  });
  it('keeps the team clock moving across an idle shell without adding an active agent', async () => {
    vi.useFakeTimers();
    const job = { sessionID: 'child', kind: 'shell', id: 'sh_one', status: 'running', time: { started: Date.now() } };
    const probe = createSessionActivityProbe({
      buildOpenCodeUrl: (route) => `http://localhost${route}`, getOpenCodeAuthHeaders: () => ({}),
      fetchImpl: vi.fn().mockResolvedValueOnce(Response.json({ data: [job] }))
        .mockResolvedValueOnce(new Response(null, { status: 503 })).mockImplementation(async () => Response.json({ data: [job] })),
    });
    const roster = createRoster(journal, () => {});
    const strategy = createStrategy({ journal, eligible: () => true, checkpointMembers: roster.flush });
    const team = createLeadTeam({
      journal, roster, probe, strategy, overview: createLeadOverview({ journal, ...sources }), isQuiet: () => false,
      indexed: (id) => id === owner ? { id, leadDirectory: '/repo' } : id === 'child' ? { id, leadDirectory: null, parentID: owner } : null,
    });
    const status = (type) => team.observe({ type: 'session.status', properties: { sessionID: 'child', status: { type } } });
    try {
      strategy.toggle(owner, true);
      status('busy');
      await team.background.recover();
      await vi.advanceTimersByTimeAsync(500);
      status('idle');
      expect(team.activity(owner)).toMatchObject({ executing: 0, observedBackgroundOwners: 1 });
      await team.background.recover();
      expect(team.activity(owner).localJobSnapshot).toBe('unknown');
      // A failed read retries a full minute after it failed.
      await vi.advanceTimersByTimeAsync(59_999);
      expect(team.activity(owner).localJobSnapshot).toBe('unknown');
      await vi.advanceTimersByTimeAsync(1);
      expect(team.activity(owner)).toMatchObject({ localJobSnapshot: 'known', observedBackgroundOwners: 1 });
      await vi.advanceTimersByTimeAsync(500);
      team.background.observe({ data: { info: { ...job, status: 'completed' } } });
      await vi.advanceTimersByTimeAsync(HOUR * 4);
      expect(strategy.clock(owner)).toEqual({ active: false, activeMs: 1000 });
      expect(strategy.state(owner).activeMs).toBe(1000);
    } finally {
      team.disconnect();
    }
  });

  it('separates repeated reports from elapsed time and validates only advice about the wait against its start', () => {
    let at = 100;
    const overview = createLeadOverview({ journal, ...sources, now: () => at });
    const add = (id, state) => overview.recordReport(owner, id, { text: id, metadata: { sessionID: 'worker', status: state, state: 'completed' } });
    add('initial', 'waiting');
    for (let i = 0; i < 50; i++) {
      at += 10;
      add(`repeat-${i}`, 'waiting');
    }
    overview.recordReport('other', 'foreign', message);
    const context = reviewContext(journal, owner, 'Release', overview.inputs(owner), at);
    const snapshot = JSON.parse(context.prompt);
    expect(snapshot.interval.waits).toMatchObject({ episodes: 1, maxReportsInOneEpisode: 51, oldestUnresolvedStatusAgeMs: 500 });
    expect(snapshot.waitingStarts[0].id).toBe('initial');
    const item = { action: 'Remove the relay', reason: 'Independent work', check: 'Verify output', evidenceIds: ['repeat-49'] };
    const accept = (recommendations) => context.accept({ recommendations }).recommendations;
    expect(accept([])).toEqual([]);
    expect(accept([{ kind: 'method', ...item }])).toHaveLength(1);
    expect(accept([{ kind: 'waiting', ...item }])).toHaveLength(0);
    expect(accept([{ kind: 'waiting', ...item, evidenceIds: ['initial', 'repeat-49'] }])).toHaveLength(1);
    expect(accept([{ kind: 'method', ...item, evidenceIds: ['repeat-1'] }])).toHaveLength(0);
    const page = JSON.parse(context.read({ read: 'reports', order: 'oldest', offset: 0 }));
    expect(page.reports.map((row) => row.id)).toEqual(['initial', 'repeat-0', 'repeat-1', 'repeat-2', 'repeat-3']);
    expect(accept([{ kind: 'method', ...item, evidenceIds: ['repeat-1'] }])).toHaveLength(1);
    expect(accept([{ kind: 'method', ...item, evidenceIds: ['foreign'] }])).toHaveLength(0);
    journal.database().run('INSERT INTO lead_strategy(owner,enabled,windowStart) VALUES(?,1,?)', [owner, at - 10]);
    at += 10;
    add('done', 'done');
    const closed = reviewWindow(journal, owner, overview.inputs(owner).through, at);
    expect(closed.snapshot.waits).toMatchObject({ episodes: 1, longestClosedStatusMs: 20, oldestUnresolvedStatusAgeMs: null });
    expect(closed.starts[0].id).toBe('initial');
    journal.database().run('UPDATE lead_strategy SET windowStart=? WHERE owner=?', [at + 1, owner]);
    const empty = reviewWindow(journal, owner, overview.inputs(owner).through, at + 2);
    expect(empty.snapshot.waits.episodes).toBe(0);
    expect(empty.starts).toEqual([]);
  });

  it('counts nested live agents once, recovers remote edges and preserves closed work', async () => {
    const metadata = { openchamber: { lead: { at: 1 } } };
    const rows = [owner, 'child', 'nested', 'archived'].map((id) => ({
      id, parentID: id === owner ? null : id === 'nested' ? 'child' : owner, leadDirectory: id === owner ? dataDir : null,
      archived: id === 'archived' ? 1 : null, tokens: 10, cacheReadTokens: 7, cost: 0.5,
    }));
    const make = () => createSessionLeadServer({
      dataDir, createError, listPools: () => [], readWatch: () => [], isQuiet: () => false,
      entries: () => rows, complete: () => true, indexed: (id) => rows.find((row) => row.id === id),
      resolveSessionDirectory: async () => dataDir, readSessionMetadata: async () => metadata,
      updateMetadata: async (_, decide) => {
        Object.assign(metadata.openchamber.lead, decide(metadata).openchamber.lead);
        return { changed: true };
      },
    });
    vi.useFakeTimers();
    let server = make();
    const read = () => server.actions.execute('lead.overview', { sessionId: owner }, null);
    const status = (sessionID, type) => ({ type: 'session.status', properties: { sessionID, status: { type } } });
    const change = (track) => server.actions.execute('lead.digest', { tracks: [track] }, owner);
    try {
      await server.readBriefForEntry(owner);
      await writeFile((await server.actions.execute('lead.brief', {}, owner)).file, 'Goal');
      await expect(change({ id: 'bad', title: 'Wrong', line: 'No', sessionId: 'foreign' })).rejects.toMatchObject({ status: 409 });
      await change({ id: 'api', title: 'API', line: 'Testing', sessionIds: ['child', 'nested'], goal: 'Ship' });
      server.processPayload(status('child', 'busy'), dataDir);
      await vi.advanceTimersByTimeAsync(1000);
      server.processPayload(status('nested', 'busy'), dataDir);
      await vi.advanceTimersByTimeAsync(1000);
      expect((await read()).stats).toMatchObject({ agents: 3, activeAgents: 2, tokens: 40, cost: 2, activeMs: 2000 });
      server.waitingPage({ type: 'waiting', sessionId: 'child', callId: 'page' });
      expect((await read()).stats.activeAgents).toBe(1);
      server.processPayload(status('nested', 'idle'), dataDir);
      await change({ id: 'api', close: true, results: ['Passed'] });
      server.stop();
      server = make();
      expect((await read()).directions[0]).toMatchObject({
        state: 'closed', goal: 'Ship', results: ['Passed'], stats: { activeAgents: 0, agents: 0, activeMs: 0, tokens: null },
      });
      server.observeRemote(status('remote', 'busy'), 'node', owner);
      server.observeRemote({ type: 'session.created', properties: { sessionID: 'sub', info: { parentID: 'remote' } } }, 'node', null);
      server.observeRemote(status('sub', 'busy'), 'node', null);
      const snapshot = (await read()).stats;
      expect(snapshot).toMatchObject({ agents: 5, activeAgents: 2, coverage: { agents: 'complete', tokens: 'partial' } });
      server.dropNode('other');
      expect((await read()).stats).toEqual(snapshot);
      server.dropNode('node');
      expect(server.needsRemoteStatus('node', 'sub')).toBe(true);
      expect((await read()).stats).toMatchObject({
        activeAgents: 0, tokens: 40, coverage: { activeAgents: 'partial' },
        gaps: { unknownRemoteActive: 2, missingTokens: 2, missingCost: 2, usageSessions: 6, cacheReadTokens: 28 },
      });
      server.observeRemote(status('sub', 'busy'), 'node', null);
      expect((await read()).stats.activeAgents).toBe(1);
      server.recordReport(owner, 'remote-result', { text: 'Done', metadata: {
        sessionID: 'remote', state: 'completed', origin: { id: 'node', name: 'Preview machine' },
      } });
      await change({ id: 'remote', title: 'Remote', line: 'Done', sessionId: 'remote' });
      expect((await read()).directions.find((item) => item.id === 'remote').sessions).toContainEqual(
        expect.objectContaining({ sessionId: 'remote', machine: 'Preview machine', machineId: 'node' }),
      );
    } finally {
      server.stop();
    }
  });

  it('reviews the live board, team rules, unanswered questions and marked replies even before a worker reports', async () => {
    const overview = createLeadOverview({ journal, ...sources });
    const { board } = facts('Check sign-in');
    board.spend = { tokens: 54000, cost: 2, own: 1000, missing: 0 };
    const questions = ['Asked', 'Answered'].map((title, i) => ({ id: `q${i}`, title, about: 'Check sign-in', question: 'Which device?', at: 1, options: [] }));
    const snapshot = summaryFacts({ openchamber: { leadPublished: { old: true, draft: false, final: true },
      lead: { at: 1, answered: ['q1@1'], digest: { questions, updatedAt: 1, news: ['Old news'] } } } }, board);
    const read = vi.fn(async id => {
      if (id === 'old') throw new Error('Unavailable');
      return { id, type: 'assistant', finish: 'stop', time: { completed: 100 }, content: [{ type: 'text', text: 'On the phone' }] };
    });
    const records = await reviewRecords(snapshot, 'Test on device', read);
    expect(read.mock.calls.flat()).toEqual(['old', 'final']);
    const context = reviewContext(journal, owner, 'Ship', overview.inputs(owner), HOUR, undefined, records);
    const prompt = JSON.parse(context.prompt);
    expect(prompt).toMatchObject({ teamRules: 'Test on device', partialSources: true,
      board: { spend: board.spend, text: expect.stringContaining('Check sign-in') },
      openQuestions: [expect.objectContaining({ title: 'Asked' })], publishedReplies: [expect.objectContaining({ text: 'On the phone' })] });
    expect(context.prompt).not.toMatch(/Old news|Answered/);
    const item = { kind: 'method', action: 'Check once', reason: 'Repeated work', check: 'Count runs', evidenceIds: [prompt.board.id] };
    expect(context.accept({ recommendations: [item] }).recommendations).toEqual([item]);
  });

  it('bounds the serialized review and pages, excludes old work notes and keeps the latest correction', () => {
    const overview = createLeadOverview({ journal, ...sources, now: () => 1 });
    const long = '"\n\\'.repeat(30000);
    journal.rememberObjective(owner, 'Ship\n<!-- lead strands: set and closed with lead.brief strands -->\n## Strands\n### obsolete\nOld task');
    for (let i = 0; i < 5; i++) {
      journal.add(owner, { directionId: 'obsolete', topic: 'Proof', decision: 'Device', reason: 'Real input' }, i);
      overview.recordReport(owner, `msg_${i}`, { ...message, text: long });
    }
    const context = reviewContext(journal, owner, `Ship${long}Keep offline`, overview.inputs(owner), HOUR);
    expect(context.prompt.length).toBeLessThanOrEqual(48000);
    expect(JSON.parse(context.prompt).goal).toMatch(/^Ship.*Keep offline$/s);
    expect(context.prompt).not.toMatch(/obsolete|Old task|directionId/);
    expect(context.read({ read: 'decisions', order: 'oldest', offset: 0 })).not.toContain('directionId');
    const page = context.read({ read: 'reports', order: 'oldest', offset: 0 });
    expect(page.length).toBeLessThanOrEqual(6500);
    expect(JSON.parse(page).reports[0].id).toBe('msg_0');
    const next = JSON.parse(page).next;
    expect(next).toBeGreaterThan(0);
    expect(JSON.parse(context.read({ read: 'reports', order: 'oldest', offset: next })).reports[0].id).toBe(`msg_${next}`);
  });

  it('keeps the board and goal when squad records exceed the budget and validates only visible citations', async () => {
    const pools = Array.from({ length: 12 }, (_, i) => ({ poolId: `pool_${i}`, revision: 1, goal: '\u0001'.repeat(400),
      state: 'running', running: 1, done: 0, blocked: 0, total: 3 }));
    const overview = createLeadOverview({ journal, ...sources, listPools: () => pools });
    const snapshot = facts(...Array(100).fill('Check on device'));
    const records = await reviewRecords(snapshot, 'x'.repeat(2400), vi.fn());
    const context = reviewContext(journal, owner, 'a'.repeat(12000), overview.inputs(owner), HOUR, undefined, records);
    const prompt = JSON.parse(context.prompt);
    expect(context.prompt.length).toBeLessThanOrEqual(48000);
    expect(prompt.goal).toHaveLength(12000);
    expect(prompt.board.text).toContain('Check on device');
    expect(prompt.omittedSquads).toBeGreaterThan(0);
    expect(prompt.squads.length + prompt.omittedSquads).toBe(12);
    expect(context.ids).toEqual(expect.arrayContaining(prompt.squads.map(item => item.id)));
    expect(context.ids).toHaveLength(new Set([...prompt.squads, ...prompt.evidence, prompt.board].map(item => item.id)).size);
  });

  it('requires a ready task, explicit objective and cited feasibility for a capacity experiment', () => {
    const store = createPoolStore(dataDir);
    const pool = create(owner, dataDir, { goal: 'Release', approvedModels: ['opencode-go/deepseek-v4.1-flash'],
      tasks: [{ key: 'build', brief: 'Build' }, { key: 'verify', brief: 'Check', authority: 'Pick device', dependsOn: ['build'] }] });
    const run = (goal, stale = false) => {
      store.transaction((save) => save(pool));
      const context = reviewContext(journal, owner, goal, { stale, pools: store.owned(owner),
        evidence: [{ id: 'fact', source: 'session', text: 'Isolated runner available now' },
          { id: `pool:${pool.poolId}:1`, source: 'pool', text: '1/2 done' }] });
      expect(context.prompt).not.toMatch(/pool/i);
      if (!stale && pool.tasks[0].state === 'done') expect(JSON.parse(context.prompt).squads[0].demand.candidates[0])
        .toMatchObject({ outcome: 'Check', authority: 'Pick device' });
      const experiment = { kind: 'capacity', action: 'Run verify', check: 'Compare validation latency', reason: 'Avoid delay',
        objectiveQuote: 'Verify in parallel', taskKey: 'verify', feasibilityQuote: 'Isolated runner available now',
        evidenceIds: ['fact', `squad:${pool.poolId.replace('pool_', 'squad_')}:${pool.revision}`] };
      expect(context.accept({ recommendations: [] }).recommendations).toEqual([]);
      return context.accept({ recommendations: [experiment] }).recommendations;
    };
    try {
      pool.tasks[0].state = 'blocked';
      expect(run('Verify in parallel')).toHaveLength(0);
      pool.tasks[0].state = 'done';
      expect(run('Verify in parallel')).toHaveLength(1);
      expect(run('Verify in parallel', true)).toHaveLength(0);
      expect(run('Release')).toHaveLength(0);
    } finally {
      store.close();
    }
  });

  it('invalidates the open panel only for new reports and changed Pool snapshots', async () => {
    const pools = [];
    const broadcast = vi.fn();
    const server = createSessionLeadServer({
      dataDir, createError, broadcast, listPools: () => pools, readWatch: () => [], isQuiet: () => false,
      entries: () => [{ id: owner }], complete: () => true,
      indexed: (id) => ({ id, leadDirectory: dataDir }), resolveSessionDirectory: async () => dataDir,
      readSessionMetadata: async () => ({ openchamber: { lead: { at: 1 } } }),
    });
    const read = () => server.actions.execute('lead.overview', { sessionId: owner }, null);
    try {
      server.recordReport(owner, 'original', message);
      server.recordReport(owner, 'original', message);
      expect((await read()).evidence).toHaveLength(1);
      expect((await server.actions.execute('lead.overview', { sessionId: owner, compact: true }, null)).evidence).toEqual([]);
      expect(broadcast).toHaveBeenCalledExactlyOnceWith({ type: 'openchamber:lead-overview-changed', properties: { sessionId: owner } });
      pools.push({ poolId: 'pool', goal: 'Verify', revision: 1, state: 'running', total: 1, running: 1, done: 0, blocked: 0,
        title: 'Pages audit', outcome: 'partial', summary: 'Three issues found', accepted: 0 });
      server.poolChanged(owner);
      server.poolChanged(owner);
      expect(await read()).toMatchObject({ active: true, pools });
      expect(broadcast).toHaveBeenCalledTimes(2);
      Object.assign(pools[0], { revision: 2, state: 'done', running: 0, done: 1, closedAt: 123456 });
      server.poolChanged(owner);
      expect(await read()).toMatchObject({ active: false, pools });
      pools.length = 0;
      server.poolChanged(owner);
      expect((await read()).active).toBe(false);
      expect(broadcast).toHaveBeenCalledTimes(4);
    } finally {
      server.stop();
    }
  });

  it('reads a session on another machine as stopped or waiting by its newest report, once that is later than its newest prompt', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    const child = { nodeId: 'node', sessionId: 'ses_child', parentSessionId: owner, closedAt: null, createdAt: new Date(500).toISOString() };
    const server = createSessionLeadServer({
      dataDir, createError, listPools: () => [], readWatch: () => [], isQuiet: () => false, entries: () => [{ id: owner }], complete: () => true,
      indexed: (id) => (id === owner ? { id, leadDirectory: dataDir } : null),
    });
    const team = () => server.readRemoteTeam(owner);
    const reports = (id, status, wait) => server.recordReport(owner, id, { ...message, metadata: { ...message.metadata, status, wait, origin: { id: 'node', name: 'Worker' } } });
    const status = (type) => server.observeRemote({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type } } }, 'node', owner);
    try {
      expect(await team()).toBeNull();
      server.observeDelegations(() => [child], async () => {});
      expect(await team()).toEqual([expect.objectContaining({ sessionId: 'ses_child', state: 'working' })]);
      reports('first', 'done');
      const stopped = [{ sessionId: 'ses_child', machine: 'Worker', state: 'stopped' }];
      expect(await team()).toEqual(stopped);
      status('busy');
      expect(await team()).toEqual([expect.objectContaining({ state: 'working' })]);
      status('idle');
      expect(await team()).toEqual(stopped);
      server.actions.assign(owner, 'next', 'node:ses_child', null, 2000);
      expect(await team()).toEqual([expect.objectContaining({ state: 'working' })]);
      vi.setSystemTime(3000);
      const wait = { since: 2500, at: 3000, minutes: 5, first: 3, reports: 2, waitingFor: 'the build' };
      reports('second', 'waiting', wait);
      expect(await team()).toEqual([{ sessionId: 'ses_child', machine: 'Worker', state: 'waiting', wait }]);
      reports('third', 'done');
      expect(await team()).toEqual(stopped);
    } finally {
      server.stop();
    }
  });

  it('tells a lead from its own record while the session index cannot be read', async () => {
    let metadata = { openchamber: { lead: { at: 1 } } };
    const server = createSessionLeadServer({
      dataDir, createError, listPools: () => [], readWatch: () => [], isQuiet: () => false, entries: () => [], complete: () => false,
      indexed: () => null, ready: async () => false, readSessionMetadata: async () => metadata,
    });
    try {
      expect(await server.isLead(owner)).toBe(true);
      metadata = {};
      expect(await server.isLead(owner)).toBe(false);
    } finally {
      server.stop();
    }
  });

  it('notifies a cold Overview when the index arrives and recovers an unavailable activity snapshot without a session event', async () => {
    vi.useFakeTimers();
    const broadcast = vi.fn();
    const rows = [{ id: owner, leadDirectory: dataDir, tokens: 10 }, { id: 'child', parentID: owner, leadDirectory: null, tokens: 20 }];
    let ready = false;
    let unavailable = true;
    vi.stubGlobal('fetch', async (input) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.pathname.endsWith('/active')) return unavailable ? new Response(null, { status: 503 }) : Response.json({ data: {} });
      return Response.json({ data: [] });
    });
    const server = createSessionLeadServer({
      dataDir, createError, broadcast, listPools: () => [], readWatch: () => [], isQuiet: () => false,
      entries: () => ready ? rows : [], complete: () => ready, ready: async () => ready,
      indexed: (id) => ready ? rows.find((row) => row.id === id) : null, resolveSessionDirectory: async () => dataDir,
      readSessionMetadata: async () => ({ openchamber: { lead: { at: 1 } } }),
      buildOpenCodeUrl: (route) => `http://localhost${route}`, getOpenCodeAuthHeaders: () => ({}),
      listLeads: async () => [{ id: owner, directory: dataDir }], pendingRequests: () => ({}),
      readInstanceSettings: async () => ({ leadsAutoCompact: false }),
    });
    const read = async () => (await server.actions.execute('lead.overview', { sessionId: owner }, null)).stats;
    try {
      server.onStreamStatus({ type: 'connect' });
      expect(await read()).toMatchObject({ tokens: null, coverage: { activeAgents: 'unknown' } });
      ready = true;
      server.indexChanged();
      await vi.advanceTimersByTimeAsync(100);
      expect(broadcast).toHaveBeenCalledWith({ type: 'openchamber:lead-overview-changed', properties: { sessionId: owner } });
      expect(await read()).toMatchObject({ tokens: 30, coverage: { activeAgents: 'unknown' } });
      broadcast.mockClear();
      unavailable = false;
      await vi.advanceTimersByTimeAsync(2000);
      expect(broadcast).toHaveBeenCalled();
      expect(await read()).toMatchObject({ activeAgents: 0, coverage: { activeAgents: 'complete' } });
    } finally {
      server.stop();
      vi.unstubAllGlobals();
    }
  });

  it('recovers only matching admitted replies when both acknowledgements were lost', async () => {
    const ids = ['queued', 'history', 'different', 'absent'];
    const replies = new Map();
    for (const id of ids) {
      const card = { id, title: id, question: 'Choose', at: 1, options: [{ label: 'A' }] };
      const reply = { answers: [{ id, question: id, answer: 'A', at: 1 }], suggestions: [] };
      replies.set(id, reply);
      journal.stage(owner, { digest: { questions: [card] } }, id, reply, 1);
    }
    journal.close();
    const metadata = (id) => ({ openchamberLeadAnswer: replies.get(id) });
    vi.stubGlobal('fetch', async (input) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const id = url.pathname.split('/').pop();
      const send = (data) => Response.json({ location: { directory: dataDir, project: { id: 'p', directory: dataDir, canonical: dataDir } }, data });
      if (id === 'active') return send({});
      if (id === 'inbox') return send([{ id: 'queued', type: 'synthetic', payload: { metadata: metadata('queued') } }]);
      if (id === 'absent') return Response.json({ _tag: 'MessageNotFoundError' }, { status: 404 });
      return send({ id, type: 'synthetic', metadata: metadata('history') });
    });
    try {
      for (let pass = 0; pass < 2; pass++) {
        const server = createSessionLeadServer({
          dataDir, createError, buildOpenCodeUrl: (route) => `http://localhost${route}`, getOpenCodeAuthHeaders: () => ({}),
          complete: () => true, ready: async () => true, listLeads: async () => [], pendingRequests: () => ({}), resolveSessionDirectory: async () => dataDir,
        });
        try {
          server.onStreamStatus({ type: 'connect' });
          await vi.waitFor(() => expect(journal.page(owner).decisions.map((d) => d.messageId).sort()).toEqual(['history', 'queued']));
          expect(journal.pending().map((row) => row.id).sort()).toEqual(['absent', 'different']);
        } finally {
          server.stop();
        }
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([true, false])('reconciles only the staged answer after a lost response (admitted: %s)', async (admitted) => {
    const card = { id: 'q', title: 'Layout', about: 'The layout', question: 'Which layout?', at: 1, options: [{ label: 'List' }] };
    let metadata = { openchamber: { lead: { at: 1, digest: { questions: [card], tracks: [], suggestions: [], news: [], updatedAt: 1 } } } };
    const actions = createLeadActions({
      journal, createError, getSession: async () => ({ id: owner, directory: '/repo', metadata }),
      updateMetadata: async (_id, decide) => {
        const patch = decide(metadata);
        if (patch) metadata = mergeMetadataPatch(metadata, patch);
        return { changed: Boolean(patch) };
      },
      answerAdmitted: async (_session, _directory, messageId) => admitted && messageId === 'msg',
    });
    const send = (params) => actions.execute('lead.answer', { sessionId: owner, messageId: 'msg', ...params }, null);
    await send({ reply: { answers: [{ id: 'q', at: 1, question: 'Layout', answer: 'List' }], suggestions: [] } });
    await send({ messageId: 'unrelated', remove: ['q@1'] });
    expect(metadata.openchamber.lead.answered).toEqual(['q@1']);
    const result = admitted ? { confirmed: true } : { answered: [] };
    expect(await send({ remove: ['q@1'] })).toMatchObject(result);
    expect(await send({ remove: ['q@1'] })).toMatchObject(result);
    expect(metadata.openchamber.lead.answered).toEqual(admitted ? ['q@1'] : []);
    expect(journal.pending()).toEqual([]);
    expect(journal.page(owner).decisions).toHaveLength(admitted ? 1 : 0);
  });

  it('resumes quota history at the committed cursor across pages and read failure', () => {
    const events = Array.from({ length: 83 }, (_, index) => ({
      seq: index + 1, watchId: 'watch', id: String(index), state: 'quota', at: index, text: `Quota ${index}`,
    }));
    let failed = false;
    const readWatch = (_, cursor) => {
      if (cursor === 40 && !failed) {
        failed = true;
        throw new Error('Unavailable');
      }
      return events.slice(cursor, cursor + 40);
    };
    const overview = createLeadOverview({ ...sources, journal, readWatch });
    expect(overview.overview(owner, undefined, facts())).toMatchObject({ stale: true, evidence: expect.arrayContaining([expect.objectContaining({ text: 'Quota 39' })]) });
    expect(overview.overview(owner, undefined, facts()).evidence[0].text).toBe('Quota 82');
    expect(overview.overview(owner, undefined, facts()).evidence).toHaveLength(40);
  });

  it('restores blocked executions without counting them as working', async () => {
    const overview = createLeadOverview({ journal, ...sources });
    let time = 0;
    const strategy = createStrategy({ journal, now: () => time, eligible: () => true });
    const team = createLeadTeam({
      journal, strategy, overview, isQuiet: () => false, live: async () => [owner], ready: async () => true,
      leads: async () => [{ id: owner }], indexed: (id) => ({ id, leadDirectory: '/repo' }),
      pendingRequests: () => ({ [owner]: { permissions: [{ id: 'p' }], forms: [{ id: 'f' }] } }),
    });
    await team.recover();
    time += 4 * HOUR;
    team.observe({ type: 'permission.replied', properties: { sessionID: owner, requestID: 'p' } });
    expect(strategy.clock(owner)).toEqual({ active: false, activeMs: 0 });
    team.observe({ type: 'form.settled', properties: { sessionID: owner, formID: 'f' } });
    time += HOUR;
    expect(strategy.clock(owner)).toEqual({ active: true, activeMs: HOUR });
    team.disconnect();
  });

  it('keeps the reasons but only indexes current decisions and refuses a second replacement', () => {
    const initial = journal.add(owner, { topic: 'Layout', decision: 'List', reason: 'One item per row' }, 1);
    const changed = { topic: 'Layout', decision: 'Grid', reason: 'Items have previews', supersedes: initial.id };
    const next = journal.add(owner, changed, 2);
    expect(() => journal.add(owner, changed, 3)).toThrow();
    expect(() => journal.add('ses_other', changed, 3)).toThrow();
    expect(journal.index(owner)).not.toContain('List');
    expect(journal.page(owner).decisions).toMatchObject([next, { ...initial, supersededBy: next.id }]);
    for (let i = 0; i < 40; i++) journal.add(owner, { topic: 'Choices', decision: 'x'.repeat(400), reason: String(i) }, i);
    expect(journal.index(owner).length).toBeLessThanOrEqual(2000);
    expect(journal.page(owner, journal.page(owner).nextBefore).decisions).toHaveLength(12);
  });

  it('records a user choice only on delivery and does not let the lead replace it', () => {
    const card = { id: 'q', title: 'Layout', question: 'Which layout?', at: 1, options: [{ label: 'List' }] };
    const lead = { digest: { questions: [card] } };
    const reply = { answers: [{ id: 'q', at: 1, question: card.title, answer: 'List', note: 'On phones' }], suggestions: [] };
    journal.stage(owner, lead, 'failed', reply, 10);
    journal.discard(owner, 'failed');
    journal.confirm(owner, 'failed');
    journal.stage(owner, lead, 'ok', reply, 20);
    expect(journal.page(owner).decisions).toEqual([]);
    journal.close();
    journal = createLeadJournal(dataDir, createError);
    journal.confirm(owner, 'ok');
    journal.confirm(owner, 'ok');
    const { decisions } = journal.page(owner);
    expect(decisions).toMatchObject([{ authority: 'user', decision: 'List', note: 'On phones', questionRevision: 'q@1', messageId: 'ok' }]);
    expect(() => journal.add(owner, { topic: 'Layout', decision: 'Grid', reason: 'Cards', supersedes: decisions[0].id }, 21)).toThrow();
    journal.remove(owner);
    expect(journal.page(owner).decisions).toEqual([]);
  });

  it('forwards the requested locale when refreshing an Overview', async () => {
    const refreshOverview = vi.fn(async () => ({ direction: null }));
    const actions = createLeadActions({
      journal, createError, refreshOverview,
      getSession: async () => ({ id: owner, directory: '/repo', metadata: { openchamber: { lead: { at: 1 } } } }),
    });
    await actions.execute('lead.refreshOverview', { sessionId: owner, locale: 'zh-CN' }, null);
    expect(refreshOverview).toHaveBeenCalledWith(owner, '/repo', { openchamber: { lead: { at: 1 } } }, false, 'zh-CN');
  });

  it('rejects a non-string Overview locale before refreshing', async () => {
    const refreshOverview = vi.fn(async () => ({ direction: null }));
    const actions = createLeadActions({
      journal, createError, refreshOverview,
      getSession: async () => ({ id: owner, directory: '/repo', metadata: { openchamber: { lead: { at: 1 } } } }),
    });
    await expect(actions.execute('lead.refreshOverview', { sessionId: owner, locale: 42 }, null))
      .rejects.toMatchObject({ status: 400 });
    expect(refreshOverview).not.toHaveBeenCalled();
  });

  it('rejects a non-string locale on Overview reads and strategy updates', async () => {
    const overview = vi.fn(() => ({ direction: null }));
    const strategy = vi.fn(async () => ({ direction: null }));
    const actions = createLeadActions({
      journal, createError, overview, strategy,
      getSession: async () => ({ id: owner, directory: '/repo', metadata: { openchamber: { lead: { at: 1 } } } }),
    });
    await expect(actions.execute('lead.overview', { sessionId: owner, locale: 42 }, null))
      .rejects.toMatchObject({ status: 400 });
    await expect(actions.execute('lead.strategy', { sessionId: owner, enabled: true, locale: 42 }, null))
      .rejects.toMatchObject({ status: 400 });
    expect(overview).not.toHaveBeenCalled();
    expect(strategy).not.toHaveBeenCalled();
  });

  it('requests the selected language without suggesting an unrelated product story', async () => {
    const generate = vi.fn(async () => ({ text: '正在等待构建。' }));
    const overview = createLeadOverview({ journal, ...sources, generate });
    overview.recordReport(owner, 'locale-report', message);
    await overview.refreshOverview(owner, '/repo', facts('Build'), 'zh-CN');
    const { system } = generate.mock.calls[0][0];
    expect(system).toContain('two or three short sentences in Simplified Chinese');
    expect(system).toContain('If nothing changed for the user since the previous summary, one sentence is the whole answer: what still holds.');
    expect(system).not.toContain('stop a task manually');
    expect(system).not.toContain("the user's language");
  });

  it('needs a summary for a lead that has only an open squad so far', () => {
    const needed = (snapshot) => createLeadOverview({ journal, ...sources }).overview(owner, undefined, snapshot).refresh.needed;
    expect(needed(facts())).toBe(false);
    expect(needed(facts('Port it'))).toBe(true);
  });

  it.each([false, true])('copies a saved summary without opening it or calling a model (archived on startup: %s)', async archived => {
    vi.useFakeTimers();
    journal.database().run('INSERT INTO lead_summaries(owner,attempted,generated,summary) VALUES(?,?,?,?)', [owner, HOUR, HOUR, 'Saved before restart']);
    const metadata = { openchamber: { lead: { at: 1 } } };
    const entry = { id: owner, leadDirectory: archived ? null : dataDir, archived };
    const other = { id: 'ses_other', leadDirectory: dataDir };
    const generateOverview = vi.fn();
    const updateMetadata = vi.fn(async (_id, decide) => {
      const patch = decide(metadata);
      if (patch) Object.assign(metadata.openchamber.lead, patch.openchamber.lead);
      return { changed: !!patch };
    });
    const server = createSessionLeadServer({
      ...localeSources, ...sources, dataDir, createError, generateOverview, updateMetadata,
      entries: () => [entry, other], complete: () => true, isQuiet: () => false,
      indexed: id => [entry, other].find(row => row.id === id) ?? null,
      resolveSessionDirectory: async () => dataDir, readSessionMetadata: async () => metadata,
    });
    try {
      await startOverview(server);
      if (archived) {
        expect(updateMetadata).not.toHaveBeenCalled();
        Object.assign(entry, { archived: false, leadDirectory: dataDir });
        server.indexChanged(owner);
        await vi.advanceTimersByTimeAsync(100);
      }
      expect(metadata.openchamber.lead.summary).toEqual({ sessionId: owner, text: 'Saved before restart', at: HOUR });
      server.onStreamStatus({ type: 'connect' });
      await vi.advanceTimersByTimeAsync(100);
      expect(updateMetadata).toHaveBeenCalledTimes(1);
      expect(generateOverview).not.toHaveBeenCalled();
    } finally {
      server.stop();
    }
  });

  it('uses only published Chat text and open cards, and retries the same delta after a failed generation', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(HOUR);
    const card = (id, at = 1) => ({ id, at, about: 'Background', title: id, question: `Choose ${id} revision ${at}?`, options: [] });
    const digest = { questions: [card('theme'), card('closed'), card('icons')], news: ['Obsolete news'], updatedAt: 1 };
    const leadPublished = { first: true, private: false };
    const metadata = { openchamber: { lead: { at: 1, digest, answered: ['closed@1'] }, leadPublished } };
    const reply = (id, text) => ({
      type: 'assistant', id, finish: 'stop', time: { completed: HOUR },
      content: [{ type: 'reasoning', text: 'Private reasoning' }, { type: 'text', text }],
    });
    const generateOverview = vi.fn().mockResolvedValueOnce({ text: 'Offline support' })
      .mockRejectedValueOnce(new Error('Offline')).mockResolvedValue({ text: 'New settings' });
    const server = createSessionLeadServer({
      ...localeSources, ...sources, dataDir, createError, generateOverview, readOverviewLocale: async () => 'en',
      updateMetadata: async (id, decide) => {
        expect(id).toBe(owner);
        const patch = decide(metadata);
        if (patch) Object.assign(metadata.openchamber.lead, patch.openchamber.lead);
        return { changed: !!patch };
      },
      entries: () => [{ id: owner, leadDirectory: dataDir }], complete: () => true, isQuiet: () => false,
      indexed: id => id === owner ? { id, leadDirectory: dataDir } : null,
      resolveSessionDirectory: async () => dataDir, readSessionMetadata: async () => metadata,
    });
    const call = action => server.actions.execute(action, { sessionId: owner }, null);
    try {
      await startOverview(server, { first: reply('first', 'Public reply one'), second: reply('second', 'Public reply two') }, [
        { type: 'user', text: '<background-result>New release shipped.</background-result>' },
        { type: 'user', metadata: { openchamber: { promptedBy: { sessionID: 'ses_worker' } } }, text: 'English report' },
        { type: 'user', text: 'Як там справи з випуском?' },
        { type: 'user', text: 'Please start the release.' },
      ]);
      expect((await call('lead.overview')).refresh.needed).toBe(true);
      expect(generateOverview).not.toHaveBeenCalled();
      expect((await call('lead.refreshOverview')).summary).toBe('Offline support');
      expect(metadata.openchamber.lead.summary).toEqual({ sessionId: owner, text: 'Offline support', at: HOUR + 100 });
      const first = generateOverview.mock.calls[0][0];
      expect(first.selection).toBe('configured-only');
      expect(first.system).toContain('Ukrainian');
      expect(first.prompt).toContain('Support offline reading');
      expect(first.prompt).toContain('Public reply one');
      expect(first.prompt).toContain('Choose theme revision 1');
      expect(first.prompt).not.toMatch(/Private reasoning|Obsolete news|Choose closed/);
      leadPublished.second = true;
      expect((await call('lead.overview')).refresh.needed).toBe(true);
      digest.questions[0] = card('theme', 2);
      journal.add(owner, { topic: 'Settings', decision: 'Keep the switch', reason: 'Compatibility' }, HOUR);
      vi.setSystemTime(2 * HOUR);
      expect((await call('lead.refreshOverview')).summary).toBe('Offline support');
      vi.setSystemTime(3 * HOUR);
      expect(metadata.openchamber.lead.summary.text).toBe('Offline support');
      expect((await call('lead.refreshOverview')).summary).toBe('New settings');
      expect(metadata.openchamber.lead.summary).toEqual({ sessionId: owner, text: 'New settings', at: 3 * HOUR });
      for (const [{ prompt }] of generateOverview.mock.calls.slice(1)) {
        expect(prompt).toContain('Previous summary, still true unless a record contradicts it:\nOffline support');
        expect(prompt).toContain('Public reply two');
        expect(prompt).toContain('Choose theme revision 2');
        expect(prompt).toContain('Keep the switch');
        expect(prompt).toContain('Choose icons');
        expect(prompt).not.toMatch(/Public reply one|Choose theme revision 1|Support offline reading/);
      }
      expect((await call('lead.overview')).refresh.needed).toBe(false);
      metadata.openchamber.lead.answered.push('theme@2');
      expect((await call('lead.overview')).refresh.needed).toBe(true);
    } finally {
      server.stop();
    }
  });

  it('keeps an older summary through a failed publication read and saves the new cursors across restarts', async () => {
    journal.database().run('INSERT INTO lead_summaries(owner,attempted,generated,summary,basis) VALUES(?,?,?,?,?)',
      [owner, 1, 1, 'Earlier summary', 'f'.repeat(64)]);
    let at = HOUR;
    const generate = vi.fn(async () => ({ text: 'Current summary' }));
    const readReply = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValue({
      id: 'new', type: 'assistant', finish: 'stop', time: { completed: 2 }, content: [{ type: 'text', text: 'Published' }],
    });
    const snapshot = { ...facts(), published: ['new'] };
    const refresh = () => createLeadOverview({ journal, ...sources, now: () => at, generate, readReply }).refreshOverview(owner, '/repo', snapshot);
    expect(await refresh()).toMatchObject({ summary: 'Earlier summary', summaryOutdated: true, refresh: { error: 'failed' } });
    expect(generate).not.toHaveBeenCalled();
    at += HOUR;
    expect(await refresh()).toMatchObject({ summary: 'Current summary', summaryOutdated: false });
    journal.close();
    journal = createLeadJournal(dataDir, createError);
    at += HOUR;
    expect((await refresh()).refresh.needed).toBe(false);
    expect(readReply).toHaveBeenCalledTimes(2);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it.each(['ses_x', 'sh_one', 'task_7', 'squad_a', 'wf_123', 'msg_x', 'pool_12', '["ready"]', '{"ok":true}', '{key:value}', '/tmp', '~/projects',
    'lead.board', 'squad.status', 'wait.start', 'wakeOnDone', 'waitFor', 'C:\\Users\\Test.txt', './build',
    'See src/main.ts.', 'See packages/web/server.ts.', '`Linux`', 'item:"finished"', 'judged:["finished"]', 'dispatch{',
    '247 tasks have landed; 8 are working, 6 planned, 8 ready, and 91 dropped. judged: ["squad_11f971f8-…"]',
  ])('rejects leaked machinery in %s', text => {
    expect(summaryLeak(text)).toBeTruthy();
    const told = facts('Linux');
    const { prompt } = summaryPrompt('en', told, summaryChanges(told, 0, 'en'), [], [{ text, at: 1 }], '');
    expect(summaryLeak(prompt)).toBeNull();
  });

  it.each([
    'The team judged the result ready.', 'Node.js works.', 'Login [including mobile] works.', 'Linux + Windows work 24/7.',
    'The install/native checks passed.', 'Choose email and/or SMS.', 'Stable/Canary/Stable works.', 'See packages/web/server.',
    'The build (including Windows) passed.', 'Next.js is ready.', 'Use the new sign-in screen.', 'Run the preview later.',
    'The item is ready.', 'The name is main.ts.', 'The prefix is ses_.', 'OpenChamber starts.', 'Status: [ready] for testing.',
    'Вхід [з телефона також] працює.', 'Збірка (включно з Linux) готова.', 'Працює Node.js.', 'Версія для iOS готова.',
    'Перевірка пакетів/вебу пройшла.', 'Перемикання Stable/Canary/Stable працює.', 'Запуск триває.', 'Можна вибрати та/або додати.',
    'Доступ є 24/7.', 'Оцінку завершено.', 'Проєкт уже відкривається.', 'Виклик завершено.', 'Сайт на Next.js працює.',
    'Тестування [перший етап] завершено.', 'Збірка готова: лишився підпис.',
  ])('keeps valid recap text: %s', text => {
    expect(summaryLeak(text)).toBeNull();
    const told = facts('Linux');
    const { prompt } = summaryPrompt('en', told, summaryChanges(told, 0, 'en'), [], [{ text, at: 1 }], '');
    expect(prompt).toContain(text);
  });

  it('detects a changed result beyond the excerpt and sends only whole sentences', () => {
    const told = facts('Signing');
    const item = told.board.items[0];
    const prefix = `Linux works. ${'very long detail '.repeat(20)}ends here. `;
    item.result = { conclusion: 'partly', summary: 'Build ready.', remaining: `${prefix}Signing is broken.` };
    item.resultAt = 1;
    const before = summaryChanges(told, 0, 'en');
    item.result.remaining = `${prefix}Signing is fixed.`;
    const after = summaryChanges(told, 0, 'en', before.basis);
    expect(after.needed).toBe(true);
    item.result.remaining = item.result.remaining.replace('ends here', 'ends differently');
    const hidden = summaryChanges(told, 0, 'en', after.basis);
    expect(hidden.needed).toBe(true);
    expect(summaryPrompt('en', told, hidden, [], [], '').prompt).toBe(summaryPrompt('en', told, after, [], [], '').prompt);
    item.resultAt++;
    expect(summaryChanges(told, 0, 'en', hidden.basis).needed).toBe(true);
    const { prompt } = summaryPrompt('en', told, after, [], [], '');
    expect(prompt).toContain('Linux works. [Text omitted] Signing is fixed.');
    expect(prompt).not.toContain('very long detail');
  });

  it.each([['ses_private', 'an internal ID'], ['src/main.ts', 'a file path'], ['lead.board', 'tool words'],
    ['{"ok":true}', 'JSON brackets']])('explains %s once without echoing it', async (leak, reason) => {
    const generate = vi.fn().mockResolvedValueOnce({ text: leak }).mockResolvedValueOnce({ text: 'Linux works.' });
    const overview = createLeadOverview({ journal, ...sources, generate });
    await overview.refreshOverview(owner, '/repo', facts('Linux'));
    expect(generate).toHaveBeenCalledTimes(2);
    const [first, retry] = generate.mock.calls;
    expect(retry[0].prompt).toBe(`${first[0].prompt}\nYour previous answer contained ${reason}; leave it out.`);
    expect(retry[0].system).toBe(first[0].system);
  });

  it('retries leaked tool output once and charges one cooldown', async () => {
    const told = facts('Linux installation');
    Object.assign(told.board.items[0], { kind: 'squad', state: 'submitted',
      result: { conclusion: 'partly', summary: 'Installation works without packages/web.', remaining: 'Signing failed.' },
      why: 'judged: ["squad_a"]' });
    const generate = vi.fn().mockResolvedValueOnce({ text: 'judged: ["squad_a"]' })
      .mockResolvedValueOnce({ text: 'Installation works. Signing failed.' });
    const overview = createLeadOverview({ journal, ...sources, generate, now: () => HOUR });
    expect(await overview.refreshOverview(owner, '/repo', told)).toMatchObject({
      summary: 'Installation works. Signing failed.', refresh: { nextAllowedAt: HOUR + 900_000 },
    });
    expect(generate).toHaveBeenCalledTimes(2);
    const { prompt } = generate.mock.calls[0][0];
    expect(prompt).toContain('Linux installation');
    expect(prompt).toContain('Signing failed.');
    expect(prompt).toContain('without the web package.');
    expect(prompt).not.toMatch(/judged|squad_|lead\.board|wakeOnDone/);
    told.board.items[0].result.remaining = 'Signing works.';
    expect(overview.overview(owner, undefined, told).refresh.needed).toBe(true);
  });

  it('keeps the date and text after two invalid replies and repairs unchanged legacy text only once', async () => {
    let at = HOUR;
    const told = facts('Linux');
    const generate = vi.fn().mockResolvedValueOnce({ text: 'Linux works.' })
      .mockResolvedValueOnce({ text: 'See ses_private' }).mockResolvedValue({ text: 'Use wakeOnDone' });
    const overview = createLeadOverview({ journal, ...sources, generate, now: () => at });
    const refresh = () => overview.refreshOverview(owner, '/repo', told);
    await refresh();
    journal.database().run('UPDATE lead_summaries SET summary=? WHERE owner=?', ['Old msg_bad', owner]);
    at += HOUR;
    expect(overview.overview(owner, undefined, told).refresh.needed).toBe(true);
    expect(await refresh()).toMatchObject({ summary: 'Old msg_bad', summaryAt: HOUR, refresh: { error: 'failed' } });
    at += HOUR;
    await refresh();
    expect(generate).toHaveBeenCalledTimes(3);
    expect(generate.mock.calls[1][0].prompt).not.toContain('msg_bad');
  });

  it('bounds new records on a large board and leaves incomplete boards pending', async () => {
    journal.database().run('INSERT INTO lead_summaries(owner,attempted,generated,summary) VALUES(?,?,?,?)',
      [owner, 1, 1, 'Previous result. '.repeat(200)]);
    const { board } = facts();
    for (let index = 0; index < 320; index++) {
      const task = index < 240;
      board.items.push({
        id: task ? `squad_${Math.floor(index / 10)}/migration-${index}` : `ses_mobile_${index}`,
        kind: task ? 'task' : 'session', title: `Перевірка синхронізації на телефоні ${index}`,
        state: ['needs decision', 'stopped', 'working', 'submitted'][index % 4],
        why: 'Після зміни мережі телефон показує попередню версію файлу.', worker: `worker-${index}`,
        since: 1000 * index, attempts: 2, tokens: 146500, cost: 0.75,
      });
    }
    for (let i = 0; i < 100; i++) journal.add(owner, {
      topic: `Мобільний клієнт ${i}`, decision: 'Повторити синхронізацію після відновлення мережі. '.repeat(30),
      reason: 'Повільне зʼєднання. '.repeat(50),
    }, i);
    const questions = Array.from({ length: 12 }, (_, i) => ({
      id: `q-${i}`, title: `Синхронізація ${i}`, at: i, about: 'Оновлення даних',
      question: 'Чи потрібне окреме попередження про конфлікт, якщо двоє людей редагували той самий файл без мережі?',
    }));
    const leadPublished = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`msg_${i}`, true]));
    const snapshot = summaryFacts({ openchamber: { leadPublished, lead: { at: 1, digest: { questions, updatedAt: 10 } } } }, board);
    const generate = vi.fn(async () => ({ text: 'Зміни перевіряють.' }));
    const readReply = vi.fn(async (_, directory, id) => ({
      id, type: 'assistant', finish: 'stop', time: { completed: 1 },
      content: [{ type: 'text', text: `${id} ${'Доступ без мережі працює лише для збережених файлів. '.repeat(200)}` }],
    }));
    const overview = createLeadOverview({ journal, ...sources, generate, readReply });
    const refresh = () => overview.refreshOverview(owner, '/repo', snapshot, 'uk');
    board.unread.push('squads');
    expect((await refresh()).stale).toBe(true);
    expect(readReply).not.toHaveBeenCalled();
    board.unread.length = 0;
    await refresh();
    expect(readReply).toHaveBeenCalledTimes(4);
    const { system, prompt } = generate.mock.calls[0][0];
    expect(prompt).toContain('Перевірка синхронізації');
    expect(prompt).not.toMatch(/squad_|msg_|ses_|judged/);
    expect(prompt).toContain('Доступ без мережі');
    expect(prompt).toContain('Мобільний клієнт 99');
    expect(prompt).toContain('Синхронізація 11');
    expect(prompt).toContain('Previous result.');
    expect(system.length + prompt.split('Previous summary,')[0].length).toBeLessThan(12_800);
    board.at += HOUR;
    board.spend.tokens = 1e8;
    expect((await refresh()).refresh.needed).toBe(false);
    board.items[0].state = 'landed';
    expect((await refresh()).refresh.needed).toBe(true);
  });

  it('uses published Ukrainian when the lead has no human prose', async () => {
    const generate = vi.fn(async () => ({ text: 'Готово.' }));
    const readReply = async () => ({ id: 'reply', type: 'assistant', finish: 'stop', time: { completed: HOUR },
      content: [{ type: 'text', text: 'Збірка вже працює на обох машинах.' }] });
    const overview = createLeadOverview({ journal, ...sources, generate, readReply });
    await overview.refreshOverview(owner, '/repo', { ...facts('English title'), published: ['reply'] }, 'en');
    expect(generate.mock.calls[0][0].system).toContain('Ukrainian');
  });

  it('puts stalled directions and a still-open question before recent successes, and ages out progress', () => {
    const told = facts('Windows', 'Android', 'Integration');
    const [win, mobile, integration] = told.board.items;
    Object.assign(win, { kind: 'squad', state: 'submitted', resultAt: HOUR, result: { conclusion: 'met', summary: 'Windows built.' } });
    Object.assign(mobile, { kind: 'squad', state: 'working', said: 'Waiting for an emulator.' });
    Object.assign(integration, { kind: 'squad', state: 'submitted', result: { conclusion: 'partly', summary: 'Checking.', remaining: 'Package not built.' } });
    told.questions.push({ id: 'hosts', at: 1, title: 'Devices', question: 'Which Mac is available?' });
    const saved = summaryChanges(told, 0, 'uk');
    told.board.at += 31 * 60_000;
    const after = summaryChanges(told, 0, 'uk', saved.basis);
    expect(after.needed).toBe(true);
    const { prompt } = summaryPrompt('uk', told, after, [], [{ text: 'New Windows success.', at: HOUR }], '');
    for (const fact of ['1 of 3', 'Waiting for an emulator.', 'Package not built.', 'Which Mac is available?', 'No progress']) {
      expect(prompt).toContain(fact);
      expect(prompt.indexOf(fact)).toBeLessThan(prompt.indexOf('New Windows success.'));
    }
  });

  it.each(['creation', 'planning', 'new request', 'claim'])('counts coordinator progress at %s', phase => {
    const input = facts('Build');
    const now = input.board.at;
    Object.assign(input.board.items[0], { id: 'squad_build', kind: 'squad', state: 'working', since: phase === 'creation' ? now : 1 });
    const manager = { key: 'coordinator', state: 'running', startedAt: 1, queuedAt: phase === 'new request' ? now : 1,
      attempt: { claimedAt: phase === 'claim' ? now : 1, progressAt: 0 } };
    const tasks = phase === 'new request' ? [manager, { key: 'old', state: 'done', finishedAt: 1 }] : [manager];
    input.squads = [{ pool: { poolId: 'pool_build', requests: [{ batch: 2 }], tasks },
      status: { tasks: [{ key: 'coordinator', progressAt: phase === 'planning' ? now : 0 }] } }];
    expect(summaryChanges(input, 0, 'uk').work[0]).toMatchObject({ moved: true, status: 'in progress' });
    input.board.at += 31 * 60_000;
    expect(summaryChanges(input, 0, 'uk').work[0].moved).toBe(false);
  });

  const languageOf = (...data) => userLanguage({ message: { list: async () => ({
    data: data.map(value => ({ type: 'user', text: value.text ?? value, metadata: value.metadata })),
  }) } }, owner, new AbortController().signal);

  it.each(['ok.', 'Ok!', 'YES…', 'No?', 'Okay!!', 'thanks.', 'INFO Starting server\nERROR Failed to connect to the database',
    '[ERROR] Failed to connect to the server\n    at start (app.js:1:5)', 'Failed to connect to the server: ECONNREFUSED',
    '2026-12-30 12:00:00 [WARN] The server is not ready', 'Build release candidate successfully completed.'])(
    'skips acknowledgements, logs and guesses: %s', async text => {
      expect(await languageOf(text, 'Перевір це українською')).toBe('uk');
      expect(await languageOf(text)).toBeUndefined();
    });

  it.each([
    'The user selected this fragment of an earlier message in this conversation:\n> The project is ready for the release.\n\nThe user wrote this to you about it:\nПеревір це',
    'The user selected this fragment of `file.md` lines 2-3:\n> The project is ready for the release.\n\nThe user wrote this to you about it:\nПеревір це',
    'The user selected `file.ts` lines 1-2:\n```ts\ntext\n```\n\nThe user wrote this to you about these lines:\nПеревір це',
    'Перевір це\n<pasted_content id="1">The project is ready for the release.</pasted_content>',
    'Перевір це\n<file_mention>The project is ready for the release.</file_mention>',
    'Перевір це\nThe user referenced another OpenChamber session, "The build" (ses_x). Its messages can be read with the openchamber tool (session.messages, sessionId ses_x).',
    'Перевір це\nThe user attached a message from another OpenChamber session, "Build" (ses_x, message msg_x). It was written by the agent of that session. The message:\n\nThe project is ready for the release.',
    { metadata: { openchamberContext: { kind: 'pr-comment', text: 'Перевір це' } }, text: 'Attached pull request comment (Review):\n\nThe project is ready for the release.' },
  ])('reads only the author comment in %j', async text => {
    expect(await languageOf(text, 'Can you check the release?')).toBe('uk');
  });

  it.each([['请检查这个项目的最新进展。', 'zh-CN'], ['Você pode verificar se a versão está pronta?', 'pt-BR'],
    ['Can you check the release?', 'en']])('recognizes %s', async (text, expected) => {
    expect(await languageOf(text)).toBe(expected);
  });

  it('distinguishes a live worker from a repeated wait and includes closed directions', () => {
    const input = facts('Mobile');
    const [item] = input.board.items;
    Object.assign(item, { kind: 'squad', state: 'working', id: 'squad_mobile' });
    const attempt = { progressAt: 1 };
    input.squads = [{ pool: { poolId: 'pool_mobile', tasks: [{ key: 'device', state: 'running', attempt }] },
      status: { tasks: [{ key: 'device', progressAt: input.board.at }] } }];
    const prompt = () => summaryPrompt('uk', input, summaryChanges(input, 0, 'uk', null, [
      { state: 'done', closedAt: 1, outcome: 'pass' },
    ]), [], [], '').prompt;
    expect(prompt()).toContain('1 of 2');
    expect(prompt()).toContain('Progress recorded');
    Object.assign(attempt, { waitSince: 1, updates: [{ state: 'waiting', waitingFor: 'Android emulator' }] });
    expect(prompt()).toContain('No progress recorded');
    expect(prompt()).toContain('Android emulator');
  });

  it('marks an Overview summary outdated and needed when the locale changes', async () => {
    let at = HOUR;
    const generate = vi.fn(async () => ({ text: 'Summary' }));
    const told = facts('Working');
    const overview = createLeadOverview({ journal, ...sources, generate, now: () => at });
    const first = await overview.refreshOverview(owner, '/repo', told, 'en');
    expect(first.summaryOutdated).toBe(false);
    expect(overview.overview(owner, undefined, told, 'zh-CN')).toMatchObject({
      summaryOutdated: true, refresh: { needed: true },
    });
    at += 900_000;
    const second = await overview.refreshOverview(owner, '/repo', told, 'zh-CN');
    expect(second.summaryOutdated).toBe(false);
    expect(second.refresh.needed).toBe(false);
    expect(generate.mock.calls[1][0].system).toContain('Simplified Chinese');
    expect(generate.mock.calls[1][0].prompt).toContain('Previous summary, still true unless a record contradicts it:\nSummary');
  });

  it('shares one generation between overlapping refreshes in different languages', async () => {
    let at = HOUR;
    const pending = Promise.withResolvers();
    const generate = vi.fn().mockResolvedValueOnce({ text: 'Waiting for a build' })
      .mockReturnValueOnce(pending.promise).mockResolvedValue({ text: '构建已完成' });
    let told = facts('Waiting for a build');
    const overview = createLeadOverview({ journal, ...sources, generate, now: () => at });
    const refresh = (language) => overview.refreshOverview(owner, '/repo', told, language);
    await refresh('en');
    told = facts('Build is ready');
    at += 900_000;
    const clients = Promise.all([refresh('en'), refresh('zh-CN')]);
    expect(overview.overview(owner, undefined, told, 'zh-CN')).toMatchObject({
      summary: 'Waiting for a build', summaryOutdated: true, refresh: { running: true },
    });
    pending.resolve({ text: 'Build is ready' });
    const [english, chinese] = await clients;
    expect(english).toMatchObject({ summary: 'Build is ready', summaryOutdated: false, refresh: { needed: false } });
    const retained = { summary: 'Build is ready', summaryAt: at, summaryOutdated: true,
      refresh: { needed: true, nextAllowedAt: at + 900_000 } };
    expect(chinese).toMatchObject(retained);
    at += 899_999;
    expect(await refresh('zh-CN')).toMatchObject(retained);
    expect(generate).toHaveBeenCalledTimes(2);
    at++;
    expect(await refresh('zh-CN')).toMatchObject({ summary: '构建已完成', summaryOutdated: false });
    expect(generate).toHaveBeenCalledTimes(3);
  });

  it('uses the persisted settings locale when an older client omits it', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(HOUR);
    const generateOverview = vi.fn(async () => ({ text: '正在等待构建。' }));
    const server = createSessionLeadServer({
      dataDir, createError, listPools: () => [], readWatch: () => [], isQuiet: () => false,
      entries: () => [{ id: owner, leadDirectory: dataDir }], complete: () => true,
      indexed: (id) => id === owner ? { id, leadDirectory: dataDir } : null,
      resolveSessionDirectory: async () => dataDir,
      readSessionMetadata: async () => ({ openchamber: { lead: { at: 1 } } }),
      ...localeSources, readOverviewLocale: async () => 'zh-CN', generateOverview,
    });
    try {
      await startOverview(server);
      const result = await server.actions.execute('lead.refreshOverview', { sessionId: owner }, null);
      expect(result.summary).toBe('正在等待构建。');
      expect(generateOverview.mock.calls[0][0].system).toContain('Simplified Chinese');
    } finally {
      server.stop();
    }
  });

  it('reads the old-client fallback locale from merged profile settings', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(HOUR);
    const settingsRoot = path.join(dataDir, 'settings');
    await fsPromises.mkdir(settingsRoot, { recursive: true });
    const settingsFilePath = path.join(settingsRoot, 'settings.json');
    await writeFile(settingsFilePath, '{}');
    await writeFile(path.join(settingsRoot, 'preferences.json'), JSON.stringify({
      version: 1, fields: { locale: { value: 'zh-CN', updatedAt: 42 } },
    }));
    const settingsRuntime = createSettingsRuntime({
      fsPromises, path, crypto,
      SETTINGS_FILE_PATH: settingsFilePath,
      sanitizeProjects: (projects) => Array.isArray(projects) ? projects : [],
      sanitizeSettingsUpdate: (settings) => settings,
      mergePersistedSettings: (current, changes) => ({ ...current, ...changes }),
      normalizeSettingsPaths: (settings) => ({ settings, changed: false }),
      normalizeStringArray: (values) => Array.isArray(values) ? values.filter(isString) : [],
      formatSettingsResponse: (settings) => settings,
      resolveDirectoryCandidate: (value) => value,
      normalizeManagedRemoteTunnelHostname: (value) => value,
      normalizeManagedRemoteTunnelPresets: (value) => value,
      normalizeManagedRemoteTunnelPresetTokens: (value) => value,
      syncManagedRemoteTunnelConfigWithPresets: async () => {},
      upsertManagedRemoteTunnelToken: async () => {},
    });
    const generateOverview = vi.fn(async () => ({ text: '正在等待构建。' }));
    const server = createSessionLeadServer({
      dataDir, createError, listPools: () => [], readWatch: () => [], isQuiet: () => false,
      entries: () => [{ id: owner, leadDirectory: dataDir }], complete: () => true,
      indexed: (id) => id === owner ? { id, leadDirectory: dataDir } : null,
      resolveSessionDirectory: async () => dataDir,
      readSessionMetadata: async () => ({ openchamber: { lead: { at: 1 } } }),
      ...localeSources, readOverviewLocale: () => readPersistedLocale(settingsRuntime),
      generateOverview,
    });
    try {
      await startOverview(server);
      await server.actions.execute('lead.refreshOverview', { sessionId: owner }, null);
      expect(generateOverview.mock.calls[0][0].system).toContain('Simplified Chinese');
    } finally {
      server.stop();
    }
  });

  it('falls back to English and records a warning for an unrecognized Overview locale', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(HOUR);
    const generateOverview = vi.fn(async () => ({ text: 'Waiting for a build' }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const server = createSessionLeadServer({
      dataDir, createError, listPools: () => [], readWatch: () => [], isQuiet: () => false,
      entries: () => [{ id: owner, leadDirectory: dataDir }], complete: () => true,
      indexed: (id) => id === owner ? { id, leadDirectory: dataDir } : null,
      resolveSessionDirectory: async () => dataDir,
      readSessionMetadata: async () => ({ openchamber: { lead: { at: 1 } } }),
      ...localeSources, readOverviewLocale: async () => 'zh-CN', generateOverview,
    });
    try {
      await startOverview(server);
      await server.actions.execute('lead.refreshOverview', { sessionId: owner, locale: 'kl' }, null);
      expect(generateOverview.mock.calls[0][0].system).toContain('in English');
      expect(warn).toHaveBeenCalledWith('[session-lead] Unrecognized Overview locale; using English');
    } finally {
      server.stop();
      warn.mockRestore();
    }
  });

  it('uses English and records a warning when the saved locale cannot be read', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(HOUR);
    const generateOverview = vi.fn(async () => ({ text: 'Waiting for a build' }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const server = createSessionLeadServer({
      dataDir, createError, listPools: () => [], readWatch: () => [], isQuiet: () => false,
      entries: () => [{ id: owner, leadDirectory: dataDir }], complete: () => true,
      indexed: (id) => id === owner ? { id, leadDirectory: dataDir } : null,
      resolveSessionDirectory: async () => dataDir,
      readSessionMetadata: async () => ({ openchamber: { lead: { at: 1 } } }),
      ...localeSources, readOverviewLocale: async () => { throw new Error('Unreadable settings'); }, generateOverview,
    });
    try {
      await startOverview(server);
      await server.actions.execute('lead.refreshOverview', { sessionId: owner }, null);
      expect(generateOverview.mock.calls[0][0].system).toContain('in English');
      expect(warn).toHaveBeenCalledWith('[session-lead] Could not read the saved Overview locale; using English');
    } finally {
      server.stop();
      warn.mockRestore();
    }
  });

  it('publishes the starting snapshot and leaves later reports and decisions pending', async () => {
    let at = HOUR;
    let stale = false;
    const pending = Promise.withResolvers();
    let told = facts('Waiting for a build');
    const generate = vi.fn().mockResolvedValueOnce({ text: 'Waiting for a build' })
      .mockReturnValueOnce(pending.promise).mockImplementationOnce(async () => {
        stale = true;
        throw new Error('Offline');
      }).mockResolvedValue({ text: 'Manual stop still needs work' });
    const overview = createLeadOverview({ journal, ...sources, generate, now: () => at,
      readWatch: () => { if (stale) throw new Error('Offline'); return []; },
    });
    const refresh = () => overview.refreshOverview(owner, '/repo', told);
    const read = () => overview.overview(owner, undefined, told);
    expect(read().refresh.needed).toBe(true);
    expect(generate).not.toHaveBeenCalled();
    const answer = `Short result\n\n${'Full answer. '.repeat(400)}`;
    overview.recordReport(owner, 'done', { text: `Status: done\n${answer}`, metadata: { ...message.metadata, status: 'done' } });
    const first = await refresh();
    expect(first.evidence[0].text).toBe(answer);
    expect(first.summaryOutdated).toBe(false);
    told = facts('Chat is clear');
    const previous = { summary: first.summary, summaryAt: first.summaryAt, summaryOutdated: true, refresh: { needed: true } };
    at += 899_999;
    expect(await refresh()).toMatchObject(previous);
    expect(generate).toHaveBeenCalledTimes(1);
    at++;
    const clients = Promise.all([refresh(), refresh()]);
    expect(read().refresh.running).toBe(true);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls[1][0].prompt).toContain('Previous summary, still true unless a record contradicts it:\nWaiting for a build');
    journal.add(owner, { topic: 'Chat', decision: 'Keep manual stop', reason: 'User control' }, at);
    const started = at;
    at += 2580;
    overview.recordReport(owner, 'later', message);
    pending.resolve({ text: 'Chat is clear' });
    const snapshot = { ...previous, summary: 'Chat is clear', summaryAt: started,
      refresh: { needed: true, nextAllowedAt: started + 900_000 } };
    for (const page of await clients) expect(page).toMatchObject(snapshot);
    at = started + 899_999;
    expect(await refresh()).toMatchObject(snapshot);
    expect(generate).toHaveBeenCalledTimes(2);
    at++;
    expect(await refresh()).toMatchObject({ ...previous, summary: snapshot.summary, summaryAt: started, stale: true });
    stale = false;
    at += 900_000;
    expect(await refresh()).toMatchObject({ summary: 'Manual stop still needs work', summaryAt: at, refresh: { needed: false } });
    at += 900_000;
    await refresh();
    expect(generate).toHaveBeenCalledTimes(4);
  });

  it.each(['replacement', 'deletion', 'newer attempt'])('rejects a late summary after %s', async (kind) => {
    let at = HOUR;
    let identity = 'original';
    const pending = Promise.withResolvers();
    const options = { journal, ...sources, identity: () => identity, now: () => at };
    const first = createLeadOverview({ ...options, generate: () => pending.promise });
    first.recordReport(owner, 'first', message);
    const late = first.refreshOverview(owner, '/repo', facts('Build'));
    if (kind === 'replacement') identity = 'other';
    if (kind === 'deletion') journal.remove(owner);
    if (kind === 'newer attempt') {
      at += 900_000;
      const next = createLeadOverview({ ...options, generate: async () => ({ text: 'Fresh' }) });
      await next.refreshOverview(owner, '/repo', facts('Build'));
    }
    pending.resolve({ text: 'Late' });
    expect((await late).summary).toBe(kind === 'newer attempt' ? 'Fresh' : '');
  });

  it('coalesces explicit reads across clients and respects failed attempts on restart', async () => {
    let at = HOUR;
    const generate = vi.fn().mockResolvedValueOnce({ text: 'Working' }).mockRejectedValueOnce(new Error('Offline'));
    const open = () => createLeadOverview({ journal, ...sources, now: () => at, generate });
    const overview = open();
    overview.recordReport(owner, 'original', message);
    overview.recordReport(owner, 'original', message);
    expect(overview.overview(owner, undefined, facts('Build')).evidence).toHaveLength(1);
    expect(generate).not.toHaveBeenCalled();
    const refresh = () => overview.refreshOverview(owner, '/repo', facts('Build'));
    await Promise.all([refresh(), refresh()]);
    at += HOUR;
    await refresh();
    expect(generate).toHaveBeenCalledTimes(1);
    journal.add(owner, { topic: 'Chat', decision: 'Keep manual stop', reason: 'User control' }, at);
    expect(overview.overview(owner, undefined, facts('Build')).summaryOutdated).toBe(true);
    expect(await refresh()).toMatchObject({ summary: 'Working', refresh: { error: 'failed', needed: true } });
    overview.recordReport(owner, 'second', message);
    journal.close();
    journal = createLeadJournal(dataDir, createError);
    await open().refreshOverview(owner, '/repo', facts('Build'));
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it.each(['submitted', 'no-response', 'collision'])('sends current files to a fresh reviewer and handles %s', async outcome => {
    const metadata = { openchamber: { lead: { at: 1 } } };
    const model = { providerID: 'provider', id: 'lead', variant: 'high' };
    const reviewer = { id: 'ses_review', agent: REVIEW_AGENT, model };
    const notices = [];
    let prompt;
    let submit;
    vi.stubGlobal('fetch', async (input, init) => {
      const request = new Request(input, init);
      const route = new URL(request.url).pathname;
      const respond = data => Response.json({ data });
      if (route.endsWith(`/${owner}`)) return respond({ id: owner, model, metadata, time: {} });
      if (route.endsWith('/plugin')) return respond([{}]);
      if (route.endsWith(`/${REVIEW_AGENT}`)) return respond({ id: REVIEW_AGENT, system: REVIEW_SYSTEM, hidden: true });
      if (route.endsWith('/session')) return respond(reviewer);
      if (route.endsWith('/prompt')) {
        prompt = JSON.parse((await request.json()).text.slice('PRIVATE_REVIEW\n'.length));
        if (outcome === 'no-response') return respond({});
        submit({ body: { sessionID: reviewer.id, tool: 'review_submit', input: { recommendations: [{
          kind: 'method', action: 'Check once', reason: 'Duplicate tests', check: 'Count runs', evidenceIds: [prompt.board.id],
        }] } } }, { json: value => value });
      }
      if (route.endsWith('/message')) return respond([{ type: 'idle', outcome: 'succeeded' },
        ...outcome !== 'no-response' ? [{ type: 'assistant', finish: 'stop' }] : []]);
      if (route.endsWith('/synthetic')) {
        const body = await request.json();
        notices.push(body);
        if (outcome === 'collision' && body.id === notices[0].id) {
          return Response.json({ _tag: 'ConflictError', message: 'Incompatible record', resource: body.id }, { status: 409 });
        }
      }
      return respond({});
    });
    const server = createSessionLeadServer({
      ...localeSources, ...sources, dataDir, createError, hide: vi.fn(), isQuiet: () => false,
      entries: () => [{ id: owner }], complete: () => true, readOverviewLocale: async () => 'en',
      indexed: id => ({ id, leadDirectory: dataDir }), resolveSessionDirectory: async () => dataDir,
      readSessionMetadata: async () => metadata, syncBriefEntry: async () => true,
    });
    try {
      server.registerRoutes({ post: (route, _, handler) => { if (route.endsWith('lead-review')) submit = handler; } }, { json: vi.fn() }, () => true);
      await fsPromises.mkdir(path.join(dataDir, 'leads'), { recursive: true });
      await writeFile(path.join(dataDir, 'leads', `${owner}.md`), 'Ship offline');
      await writeFile(path.join(dataDir, 'leads', `${owner}.team.md`), 'Test on device');
      journal.database().run('INSERT INTO lead_strategy(owner,enabled,elapsed) VALUES(?,1,?)', [owner, 3 * HOUR]);
      server.processPayload({ type: 'session.status', properties: { sessionID: owner, status: { type: 'busy' } } }, dataDir);
      if (outcome === 'no-response') {
        await vi.waitFor(() => expect(journal.database().get('SELECT reason FROM lead_review_status WHERE owner=?', [owner]))
          .toMatchObject({ reason: 'no-response' }), { timeout: 3000 });
        expect(notices).toHaveLength(0);
        expect((await server.actions.execute('lead.readReview', { sessionId: owner }, null)).review).toBeNull();
        return;
      }
      await vi.waitFor(() => expect(journal.database().get('SELECT advice FROM lead_strategy WHERE owner=?', [owner]).advice)
        .toContain('Check once'), { timeout: 3000 });
      expect(notices).toHaveLength(outcome === 'collision' ? 3 : 1);
      if (outcome === 'collision') {
        expect(notices[1]).toEqual(notices[0]);
        expect(notices[2].id).not.toBe(notices[0].id);
        expect(notices[2]).toEqual({ ...notices[0], id: notices[2].id });
      }
      expect(prompt).toMatchObject({ goal: 'Ship offline', teamRules: 'Test on device' });
      expect(notices[0]).toMatchObject({ delivery: 'queue', resume: true, metadata: { source: 'openchamber-strategy' },
        text: expect.stringContaining('Check once') });
      const page = await server.actions.execute('lead.readReview', { sessionId: owner }, null);
      expect(page.review).toMatchObject({ model: 'provider/lead', variant: 'high',
        recommendations: [{ action: 'Check once', sources: [{ kind: 'board' }] }] });
      expect(JSON.stringify(page)).not.toContain(prompt.board.id);
    } finally {
      server.stop();
    }
  });

  it('reads only the latest review of this lead, resolving old report IDs within its own history', async () => {
    const actions = createLeadActions({ journal, createError, getSession: async id => ({
      id, metadata: id === owner ? { openchamber: { lead: { at: 1 } } } : {},
    }) });
    const read = (id = owner, caller = null) => actions.execute('lead.readReview', { sessionId: id }, caller);
    await expect(read(owner, 'ses_child')).rejects.toMatchObject({ status: 403 });
    await expect(read('ses_child')).rejects.toMatchObject({ status: 409 });
    expect(await read()).toEqual({ sessionId: owner, review: null });
    const overview = createLeadOverview({ journal, ...sources });
    overview.recordReport(owner, 'fact', { text: 'Checks passed', metadata: { sessionID: 'ses_worker', state: 'completed', origin: { id: 'node', name: 'Lab' } } });
    overview.recordReport('other', 'private', message);
    const save = (id, at, recommendations) => journal.database().run(
      'INSERT INTO lead_reviews(owner,id,at,model,evidence,body) VALUES(?,?,?,?,?,?)',
      [owner, id, at, 'provider/model', '[]', JSON.stringify({ recommendations })]);
    save('recent', 5, [{ kind: 'method', action: 'Check once', reason: 'Two runs', check: 'Count runs', evidenceIds: ['fact', 'private'] }]);
    save('earlier', 2, []);
    const page = await read();
    expect(page.review.recommendations[0].sources).toEqual([
      expect.objectContaining({ kind: 'session', text: 'Checks passed', sessionId: 'ses_worker', nodeId: 'node' }),
      { kind: 'missing' },
    ]);
    expect(JSON.stringify(page)).not.toContain('private');
  });

  it('keeps a review due until the brief is usable and the team is still active after selection', async () => {
    vi.useFakeTimers();
    const overview = createLeadOverview({ ...sources, journal });
    const pending = Promise.withResolvers();
    const selection = vi.fn(() => pending.promise);
    const consult = vi.fn(async () => ({ recommendations: [] }));
    let brief = '  \n ';
    const strategy = createStrategy({ journal, selection, consult, inputs: overview.inputs, brief: async () => brief,
      eligible: () => true, activity: () => ({}) });
    try {
      strategy.toggle(owner, true);
      strategy.start(owner);
      await vi.advanceTimersByTimeAsync(3 * HOUR);
      expect(strategy.state(owner)).toMatchObject({ running: false, nextReviewInMs: 0, reason: 'brief' });
      expect(selection).not.toHaveBeenCalled();
      brief = 'Ship';
      await vi.advanceTimersByTimeAsync(60_000);
      expect(selection).toHaveBeenCalledTimes(1);
      strategy.checkpoint(owner);
      pending.resolve({ directory: '/repo', model: 'provider/lead' });
      await vi.advanceTimersByTimeAsync(0);
      expect(consult).not.toHaveBeenCalled();
      expect(strategy.state(owner).nextReviewInMs).toBe(0);
      strategy.start(owner);
      await vi.advanceTimersByTimeAsync(0);
      expect(consult).toHaveBeenCalledTimes(1);
      expect(strategy.state(owner).reason).toBeUndefined();
    } finally { strategy.stop(); }
  });

  it('recovers pending advice after a restart with its original ID and suppresses repeats only after admission', async () => {
    vi.useFakeTimers();
    const overview = createLeadOverview({ ...sources, journal });
    overview.recordReport(owner, 'proof', message);
    const consult = vi.fn(async () => ({ recommendations: [{ kind: 'method', action: 'Check once',
      reason: 'Repeated work', check: 'Count runs', evidenceIds: ['proof'] }] }));
    const notify = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockRejectedValueOnce({ statusCode: 409 });
    const create = () => createStrategy({ journal, inputs: overview.inputs, brief: async () => 'Ship', eligible: () => true,
      activity: () => ({}), notify, consult, selection: async () => ({ directory: '/repo', model: 'provider/lead' }) });
    let strategy = create();
    try {
      strategy.toggle(owner, true);
      strategy.start(owner);
      await vi.advanceTimersByTimeAsync(3 * HOUR);
      expect(strategy.state(owner)).toMatchObject({ reason: 'delivery', error: 'failed' });
      expect(journal.database().get('SELECT advice FROM lead_strategy WHERE owner=?', [owner]).advice).toBeNull();
      strategy.stop();
      strategy = create();
      strategy.recover();
      strategy.recover();
      await vi.advanceTimersByTimeAsync(0);
      expect(notify).toHaveBeenCalledTimes(3);
      expect(notify.mock.calls[1].slice(0, -1)).toEqual(notify.mock.calls[0].slice(0, -1));
      expect(notify.mock.calls[2].slice(0, -1)).toEqual(notify.mock.calls[0].slice(0, -1));
      expect(strategy.state(owner).error).toBeNull();
      strategy.start(owner);
      await vi.advanceTimersByTimeAsync(3 * HOUR);
      expect(consult).toHaveBeenCalledTimes(2);
      expect(notify).toHaveBeenCalledTimes(3);
    } finally { strategy.stop(); }
  });

  it('keeps conflicting advice pending across a restart and confirms only the persisted replacement', async () => {
    vi.useFakeTimers();
    const advice = JSON.stringify({ reviewId: 'msg_original', recommendations: [{ action: 'Check once' }] });
    const db = journal.database();
    db.run('INSERT INTO lead_strategy(owner,enabled) VALUES(?,1)', [owner]);
    db.run('INSERT INTO lead_review_status(owner,pending) VALUES(?,?)', [owner, advice]);
    const notify = vi.fn().mockRejectedValue({ _tag: 'ConflictError' });
    const create = () => createStrategy({ journal, notify, eligible: () => true });
    let strategy = create();
    const state = () => db.get(`SELECT pending,reason,advice,error FROM lead_strategy
      JOIN lead_review_status USING(owner) WHERE owner=?`, [owner]);
    try {
      strategy.recover();
      await vi.advanceTimersByTimeAsync(0);
      expect(state()).toMatchObject({ pending: expect.any(String), reason: 'delivery', error: 'failed', advice: null });
      const replacement = notify.mock.calls[2][1];
      expect(replacement).not.toBe('msg_original');
      strategy.stop();
      strategy = create();
      strategy.recover();
      await vi.advanceTimersByTimeAsync(0);
      expect(notify.mock.calls.map(call => call[1])).toEqual(['msg_original', 'msg_original', replacement, replacement, replacement]);
      expect(state().advice).toBeNull();
      notify.mockResolvedValue(undefined);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(notify).toHaveBeenCalledTimes(6);
      expect(notify.mock.calls[5].slice(0, 3)).toEqual([owner, replacement, advice]);
      expect(state()).toEqual({ pending: null, reason: null, error: null, advice });
    } finally { strategy.stop(); }
  });

  it.each([true, false])('retries while idle only if reviews stay enabled: %s', async enabled => {
    vi.useFakeTimers();
    const overview = createLeadOverview({ ...sources, journal });
    overview.recordReport(owner, 'proof', message);
    const notify = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(undefined);
    const consult = vi.fn(async () => ({ recommendations: [{ kind: 'method', action: 'Check once',
      reason: 'Repeated work', check: 'Count runs', evidenceIds: ['proof'] }] }));
    const strategy = createStrategy({ journal, inputs: overview.inputs, brief: async () => 'Ship', eligible: () => true,
      activity: () => ({}), notify, consult, selection: async () => ({ directory: '/repo', model: 'provider/lead' }) });
    try {
      strategy.toggle(owner, true);
      strategy.start(owner);
      await vi.advanceTimersByTimeAsync(3 * HOUR);
      strategy.checkpoint(owner);
      if (!enabled) strategy.toggle(owner, false);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(notify).toHaveBeenCalledTimes(enabled ? 2 : 1);
      expect(consult).toHaveBeenCalledTimes(1);
      expect(strategy.state(owner).error).toBeNull();
      expect(journal.database().get('SELECT advice FROM lead_strategy WHERE owner=?', [owner]).advice)
        .toBe(enabled ? notify.mock.calls[0][2] : null);
    } finally { strategy.stop(); }
  });

  it('refreshes Overview at review start and finish while only the child is active, including on failure', async () => {
    vi.useFakeTimers();
    const overview = createLeadOverview({ ...sources, journal });
    const records = await reviewRecords(facts('Verify'), 'Check once', vi.fn());
    const states = [];
    const notify = vi.fn();
    const consult = vi.fn(async (_, context) => ({ recommendations: [{ kind: 'method', action: 'Check once',
      reason: 'Repeated work', check: 'Count runs', evidenceIds: [JSON.parse(context.prompt).board.id] }] }));
    const strategy = createStrategy({
      journal, inputs: overview.inputs, brief: async () => 'Ship', eligible: () => true, activity: () => ({}), notify, consult,
      selection: async () => ({ model: 'provider/lead', directory: '/repo', records }),
      changed: id => states.push(strategy.state(id)),
    });
    const team = createLeadTeam({ journal, strategy, overview, isQuiet: () => false,
      indexed: id => id === owner ? { id, leadDirectory: '/repo' } : { id, parentID: owner, leadDirectory: null } });
    try {
      strategy.toggle(owner, true);
      team.observe({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'busy' } } });
      await vi.advanceTimersByTimeAsync(3 * HOUR);
      expect(notify).toHaveBeenCalledTimes(1);
      const lastReviewAt = strategy.state(owner).lastReviewAt;
      expect(lastReviewAt).toBe(Date.now());
      consult.mockRejectedValueOnce(new Error('Review failed'));
      await vi.advanceTimersByTimeAsync(3 * HOUR);
      expect(states.map(state => state.running)).toEqual([false, true, false, true, false]);
      expect(states.at(-1)).toMatchObject({ lastReviewAt, error: 'failed', nextReviewInMs: 3 * HOUR });
      expect(notify).toHaveBeenCalledTimes(1);
    } finally {
      team.disconnect();
    }
  });

  it('counts overlaps once, pauses on disable, and drops a late review after opt-out', async () => {
    vi.useFakeTimers();
    const overview = createLeadOverview({ ...sources, journal });
    overview.recordReport(owner, 'id', message);
    const response = Promise.withResolvers();
    const generate = vi.fn(() => response.promise);
    const notify = vi.fn();
    const strategy = createStrategy({
      journal, inputs: overview.inputs, brief: async () => 'Ship it', eligible: () => true, consult: generate, activity: () => ({}), notify,
      selection: async () => ({ directory: '/repo', model: 'opencode-go/deepseek-v4.1-flash', variant: 'low' }),
    });
    const team = createLeadTeam({
      journal, strategy, overview, isQuiet: () => false,
      indexed: (id) => id === owner ? { id, leadDirectory: '/repo' } : { id, parentID: owner, leadDirectory: null },
    });
    const status = (sessionID, type) => team.observe({ type: 'session.status', properties: { sessionID, status: { type } } });
    status(owner, 'busy');
    await vi.advanceTimersByTimeAsync(HOUR * 4);
    expect(generate).not.toHaveBeenCalled();
    strategy.toggle(owner, true);
    status('ses_child', 'busy');
    await vi.advanceTimersByTimeAsync(HOUR);
    status(owner, 'idle');
    strategy.toggle(owner, false);
    await vi.advanceTimersByTimeAsync(HOUR * 5);
    strategy.toggle(owner, true);
    await vi.advanceTimersByTimeAsync(HOUR);
    status('ses_child', 'idle');
    await vi.advanceTimersByTimeAsync(HOUR * 10);
    expect(strategy.state(owner).nextReviewInMs).toBe(HOUR);
    expect(generate).not.toHaveBeenCalled();
    status(owner, 'busy');
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(generate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ model: 'opencode-go/deepseek-v4.1-flash', variant: 'low' }), expect.anything(), expect.any(AbortSignal));
    strategy.toggle(owner, false);
    response.resolve({ recommendations: [{ kind: 'method', action: 'Verify', reason: 'Missing proof', check: 'Reproduce on the phone', evidenceIds: ['id'] }] });
    await vi.advanceTimersByTimeAsync(0);
    expect(notify).not.toHaveBeenCalled();
    team.disconnect();
  });
});
