import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const { createTeamStanding } = await import(pathToFileURL(resolve(root, 'lib/dispatch-results/team-standing.js')));
  const entry = { sessionId: 's', parentSessionId: 'p', follow: true };
  const entries = new Map([['s', entry], ['r', { ...entry, sessionId: 'r', remoteOwner: {} }]]);
  let running = {};
  let inbox = [];
  let remote = [];
  let stopped = false;
  const reads = [];
  let check;
  const watchReports = {
    observeSessions(callback) { assert.equal(this, watchReports); check = callback; },
    check(id) { assert.equal(this, watchReports); reads.push(`check:${id}`); },
  };
  const api = createTeamStanding({
    watchReports, entries, load: async () => {}, readRunning: async () => running,
    readRemoteTeam: async () => remote, isStopped: () => stopped, isUnsettled: () => false,
    readInbox: async id => { reads.push(id); return inbox; },
  });
  api.checkTeam('p');
  assert.equal(await check('p'), false);
  running = { s: {} };
  assert.equal(await check('p'), true);
  entry.episode = { openTurn: 10, since: 1, escalated: true, minutes: 1 };
  assert.equal(await check('p'), false);
  entry.promptedAt = 10;
  assert.equal(await check('p'), true);
  running = {};
  delete entry.episode;
  inbox = [{ type: 'user' }];
  assert.equal(await check('p'), true);
  inbox = null;
  assert.equal(await check('p'), null);
  remote = [{ state: 'working' }];
  assert.equal(await check('p'), true);
  stopped = true;
  assert.equal(await check('p'), null);
  return reads;
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Team activity, escalated waits, remote sessions, prompts and unreadable inboxes match');
