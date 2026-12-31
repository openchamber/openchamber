import assert from 'node:assert/strict';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { createLeadBriefStore } = await import(pathToFileURL(resolve(process.argv[2], 'lib/session-lead/brief-store.js')));
const root = await mkdtemp(join(tmpdir(), 'lead-brief-'));
const files = createLeadBriefStore({ dataDir: root });
const seen = new Set();
const observed = Promise.withResolvers();
const watcher = files.observe(async (id, team) => {
  seen.add(`${id}:${team}`);
  if (seen.size === 2) observed.resolve();
});
const timer = setTimeout(() => observed.reject(new Error('Missing brief or team change')), 5000);
try {
  const id = 'lead_1';
  assert.equal(await files.readRaw(id), null);
  assert.throws(() => files.pathOf('../bad'), /Not a session id/);
  await files.remove('../bad');
  await watcher.start();
  await watcher.start();
  const raw = '# Project\n\nGoal\n\n### status\nprogress';
  await writeFile(files.pathOf(id), raw);
  await writeFile(files.teamPathOf(id), 'rules');
  const entry = join(root, 'leads', `${id}.entry.md`);
  await writeFile(entry, 'entry');
  await observed.promise;
  watcher.stop();
  assert.deepEqual(seen, new Set(['lead_1:true', 'lead_1:false']));
  assert.equal(await files.readTeamRules(id), 'rules');
  assert.equal(await files.readRaw(id), raw);
  console.log(await files.read(id));
  await symlink(files.pathOf(id), files.pathOf('link'));
  await assert.rejects(files.read('link'), /Expected a regular Markdown file/);
  await files.remove(id);
  assert.equal(await files.read(id), null);
  assert.equal(await files.readTeamRules(id), null);
  await assert.rejects(writeFile(entry, 'bad', { flag: 'r+' }), { code: 'ENOENT' });
} finally {
  clearTimeout(timer);
  watcher.stop();
  await rm(root, { force: true, recursive: true });
}
