import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/session-lead/${name}.js`)));
const { createLeadJournal } = await load('journal');
const { createRoster } = await load('roster');
const { createLeadTeam } = await load('team');
const root = mkdtempSync(join(tmpdir(), 'lead-team-'));
const journal = createLeadJournal(root, message => new Error(message));
const seen = [];
const record = method => (...args) => seen.push([method, ...args]);
const roster = createRoster(journal, record('changed'));
const owner = 'lead';
const jobs = Promise.withResolvers();
const entered = Promise.withResolvers();
const pending = { child: { forms: [], permissions: [], pages: [{ id: 'page' }] } };
let pools = [];
const team = createLeadTeam({ journal, roster,
  live: () => { entered.resolve(); return jobs.promise; }, leads: async () => [{ id: owner }],
  indexed: id => ({ id, parentID: id === owner ? null : owner, leadDirectory: id === owner ? '/work' : null }),
  isQuiet: () => false, ready: async () => true, pendingRequests: () => pending,
  strategy: Object.fromEntries(['start', 'pause', 'stop', 'checkpoint'].map(name => [name, record(name)])),
  overview: { stop: record('stop-overview'), cancel: record('cancel'), syncPools: () => ({ pools, changed: true }) },
  changedOverview: record('overview'), assignmentsChanged: record('assigned'),
  executing: () => [{ machine: { nodeId: 'host' }, sessionId: 'remote' }, {}],
  probe: { fetchAllRunningBackgroundJobs: async () => [] },
});
team.watchWork(record('work'));
const status = (sessionID, type, node) => team.observe({ type: 'session.status', properties: { sessionID, status: { type } } }, node);
const inbox = sender => team.onInbox({ type: 'session.inbox.enqueued', data: { sessionID: 'child', inboxID: 'msg',
  item: { type: 'user', payload: { metadata: { openchamber: { promptedBy: { sessionID: sender } } } } } } });
try {
  const recovery = team.recover();
  assert.equal(team.working(owner), null);
  await entered.promise;
  status('old', 'idle');
  jobs.resolve(['child', 'old']);
  await recovery;
  assert.equal(team.isBusy('old'), false);
  assert.equal(team.isHeld('child'), true);
  assert.equal(team.activity(owner).waitingForHuman, 1);
  team.page({ sessionId: 'child', callId: 'page', type: 'settled' });
  assert.equal(team.working(owner).busy, true);
  journal.database().run('INSERT INTO lead_assignments(owner,id,member,direction,sent) VALUES(?,?,?,?,?)', [owner, 'previous', 'child', 'x', 1]);
  inbox('peer');
  assert.equal(team.continuing.get('child'), 'previous');
  inbox(owner);
  assert.equal(team.continuing.size, 0);
  team.observe({ type: 'permission.asked', properties: { sessionID: 'child', id: 'r' } });
  assert.equal(team.working(owner).busy, false);
  team.observe({ type: 'permission.replied', properties: { sessionID: 'child', requestID: 'r' } });
  team.indexChanged('child');
  status('child', 'idle');
  pools = [{ poolId: 'pool', running: true }];
  assert.equal(team.poolChanged(owner), owner);
  status('remote', 'busy', { id: 'host', parent: null });
  assert.equal(team.activity(owner).executing, 1);
  pending.remote = { forms: [{ id: 'f' }], permissions: [] };
  team.remotePending('host');
  assert.equal(team.isHeld('host:remote'), true);
  team.dropNode('host');
  pools = [];
  team.poolChanged(owner);
  assert.equal(team.working(owner).busy, false);
  const stale = team.recover();
  team.disconnect();
  await stale;
  assert.equal(team.isBusy('child'), false);
  console.log(JSON.stringify([seen, team.activity(owner)]));
} finally { team.disconnect(); journal.close(); rmSync(root, { force: true, recursive: true }); }
