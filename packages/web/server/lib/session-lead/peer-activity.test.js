import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { createLeadActions } from './actions.js';
import { createDirections } from './directions.js';
import { createLeadJournal } from './journal.js';
import { createRoster } from './roster.js';
import { createLeadTeam } from './team.js';
import { trackBackground } from './background.js';

it('scopes waits to the latest assignment and distinguishes machines with identical session IDs', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'lead-waits-'));
  const journal = createLeadJournal(dir, Error);
  const background = trackBackground({ ownerOf: () => 'owner', update: () => {} });
  try {
    const entries = [{ id: 'owner' }, { id: 'worker', parentID: 'owner' },
      { id: 'old', parentID: 'worker', created: 5 }, { id: 'new', parentID: 'worker', created: 15 }];
    const roster = createRoster(journal, () => {});
    roster.record('owner', { nodeId: 'node', sessionId: 'worker', parentSessionId: 'owner', settled: false });
    const tracks = createDirections({ journal, entries: () => entries, complete: () => true, listPools: () => [] });
    const actions = createLeadActions({ journal, changedOverview: () => {} });
    actions.assign('owner', 'first', 'worker', null, 10);
    actions.assign('owner', 'remote', 'node:worker', 'a', 10);
    tracks.save('owner', undefined, [{ id: 'a', title: 'A', line: 'A', assignmentIds: ['first'] },
      { id: 'b', title: 'B', line: 'B' }], 11);
    const read = (id, machineId = null) => tracks.project('owner', undefined, [], 0, roster.live('owner'), roster.known,
      undefined, background).directions.find((d) => d.id === id).sessions.find((s) => s.machineId === machineId);
    const job = (started, status) => background.observe({ data: { info: {
      sessionID: 'worker', id: String(started), time: { started }, kind: 'shell', status,
    } } }, 'node');
    job(5, 'running');
    expect(read('a', 'node').remoteWait).toBeUndefined();
    job(16, 'running');
    expect(read('a', 'node')).toMatchObject({ remoteWait: 'shell', active: false });
    expect(read('a').wait).toEqual({ since: 10, children: ['new'] });
    roster.transition('owner', 'worker', true);
    roster.transition('owner', 'new', true);
    const active = () => tracks.project('owner', undefined, [], 0, roster.live('owner'), roster.known)
      .directions.find((d) => d.id === 'a').stats.activeAgents;
    expect(active()).toBe(2);
    actions.assign('owner', 'independent', 'new', 'independent', 17);
    expect(active()).toBe(1);
    expect(read('a').wait.children).toEqual([]);
    roster.transition('owner', 'worker', false);
    roster.transition('owner', 'new', false);
    actions.assign('owner', 'second', 'worker', 'b', 20);
    expect(read('a').wait).toBeUndefined();
    expect(read('b').wait).toEqual({ since: 20, children: [] });
    job(16, 'completed');
    expect(read('a', 'node').remoteWait).toBeUndefined();
  } finally {
    background.stop();
    journal.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it('keeps a digest-linked assignment working across peer messages only in the original busy interval', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'lead-peer-'));
  const journal = createLeadJournal(dir, Error);
  try {
    const entries = [{ id: 'owner', leadDirectory: dir }, ...['worker', 'peer'].map((id) =>
      ({ id, parentID: 'owner', leadDirectory: null, idle: 1 }))];
    const roster = createRoster(journal, () => {});
    const team = createLeadTeam({ journal, roster, indexed: (id) => entries.find((row) => row.id === id),
      strategy: { start() {}, checkpoint() {} }, isQuiet: () => false });
    const tracks = createDirections({ journal, entries: () => entries, complete: () => true, listPools: () => [] });
    const actions = createLeadActions({ journal, changedOverview: () => {} });
    const status = (type) => team.observe({ type: 'session.status', properties: { sessionID: 'worker', status: { type } } });
    const prompt = (sessionID, inboxID) => team.onInbox({ type: 'session.inbox.enqueued', data: {
      sessionID: 'worker', inboxID, item: { type: 'user', payload: { metadata: { openchamber: { promptedBy: { sessionID } } } } },
    } });
    const check = (current, other) => {
      const { directions } = tracks.project('owner', undefined, [], 0, roster.live('owner'), roster.known, team.continuing);
      for (const [id, active] of Object.entries({ current, other })) {
        expect(directions.find((item) => item.id === id)).toMatchObject({
          stats: { activeAgents: Number(active) }, sessions: [{ sessionId: 'worker', active }],
        });
      }
    };
    actions.assign('owner', 'old', 'worker', 'other', 2);
    prompt('owner', 'first');
    actions.assign('owner', 'first', 'worker', null, 3);
    status('busy');
    tracks.save('owner', undefined, [
      { id: 'current', title: 'Current', line: 'Current', assignmentIds: ['first'] },
      { id: 'other', title: 'Other', line: 'Other' },
    ], 4);
    check(true, false);
    prompt('peer', 'note');
    prompt('peer', 'another');
    check(true, false);
    status('idle');
    check(false, false);
    status('busy');
    check(false, false);
    status('idle');
    prompt('owner', 'second');
    actions.assign('owner', 'second', 'worker', 'other', Date.now());
    status('busy');
    check(false, true);
    prompt('peer', 'coordination');
    prompt('outside', 'unrelated');
    check(false, false);
  } finally {
    journal.close();
    await rm(dir, { recursive: true, force: true });
  }
});
