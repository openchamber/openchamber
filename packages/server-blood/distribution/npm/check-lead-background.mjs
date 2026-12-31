import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { trackBackground } = await import(pathToFileURL(resolve(process.argv[2], 'lib/session-lead/background.js')));
const log = [];
const owner = 'lead';
const pending = [];
let enabled = true;
const jobs = trackBackground({
  probe: { fetchAllRunningBackgroundJobs() { const call = Promise.withResolvers(); pending.push(call); return call.promise; } },
  ownerOf: (key, track) => { log.push([key, track]); return owner; },
  hasLeads: () => enabled,
  untrack: key => log.push(['untrack', key]), update: (...args) => log.push(['update', ...args]),
  changedOverview: id => log.push(['changed', id]), recheck: id => log.push(['recheck', id]),
});
const started = Date.now();
const event = (id, kind, status = 'running', time = started) => ({ data: { info: { sessionID: 'child', id, kind, status, time: { started: time } } } });
try {
  const stale = jobs.recover();
  const fresh = jobs.recover();
  jobs.observe(event('first', 'shell'));
  pending[1].resolve([{ id: 'bg', kind: 'subagent', sessionID: 'ignored', startedAt: started }]);
  await fresh;
  pending[0].resolve([]);
  await stale;
  assert.equal(jobs.snapshot(owner).observedBackgroundOwners, 1);
  assert.equal(jobs.snapshot(owner).localJobSnapshot, 'known');
  jobs.observe(event('first', 'shell', 'done'));
  jobs.observe(event('old', 'image', 'running', started - 2000000));
  assert.equal(jobs.snapshot(owner).observedBackgroundOwners, 0);
  jobs.observe(event('a', 'image'), 'remote');
  const keys = new Set(['remote:child']);
  assert.equal(jobs.remoteWait(keys, started), 'image');
  jobs.observe(event('b', 'shell'), 'remote');
  assert.equal(jobs.remoteWait(keys, started), 'shell');
  assert.equal(jobs.remoteWait(keys, started + 1), undefined);
  jobs.drop('remote');
  assert.equal(jobs.snapshot(owner).remoteJobs, 'unknown');
  jobs.connected('remote');
  assert.equal(jobs.snapshot(owner).remoteJobs, 'observed events only');
  const failed = jobs.recover();
  pending[2].reject(new Error('offline'));
  await failed;
  jobs.reconcile();
  const late = jobs.recover();
  jobs.stop();
  pending[3].resolve([{ id: 'later', kind: 'shell', sessionID: 'child', startedAt: started }]);
  await late;
  enabled = false;
  jobs.observe(event('ignored', 'image'));
  await jobs.recover();
  assert.equal(pending.length, 4);
  log.push(jobs.snapshot(owner));
  assert.equal(jobs.snapshot(owner).observedBackgroundOwners, 0);
  console.log(JSON.stringify(log));
} finally { jobs.stop(); }
