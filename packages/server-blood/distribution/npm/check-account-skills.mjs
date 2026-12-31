import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib', `${name}.js`))
  : `@openchamber/web/server/lib/${name}.js`);
const { markSkillInstallation } = await load('skills-catalog/installed-skill-files');
const { createSkillsAdapter } = await load('account-sync/adapters/skills');
const { jsonItem } = await load('account-sync/adapters/support');
const dataDir = await mkdtemp(path.join(tmpdir(), 'sync-skills-'));
try {
  const openCodeConfigDir = path.join(dataDir, 'config');
  const root = path.join(openCodeConfigDir, 'skills');
  const commit = 'a'.repeat(40);
  const changes = [];
  const adapter = createSkillsAdapter({ dataDir, homeDir: dataDir, openCodeConfigDir }, async options => {
    const skillDir = options.selections[0].skillDir;
    const folder = path.join(root, skillDir);
    assert.equal(options.canPublish(folder), true);
    changes.push([options.source, options.commit, options.conflictPolicy]);
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'SKILL.md'), 'installed');
    options.recordInstall({ skillName: skillDir, skillDir, scope: 'user', commit, ...markSkillInstallation(folder) });
    return { ok: true, installed: [{ commit }] };
  });
  const local = path.join(root, 'local');
  await mkdir(local, { recursive: true });
  await writeFile(path.join(local, 'SKILL.md'), 'local');
  const put = key => ({ type: 'put', key, expectedRevision: null, scope: 'global',
    item: jsonItem({ ref: 'owner/repo', sourceRef: 'main', commit, skillDir: key }) });
  const results = await adapter.apply([put('local'), put('example')]);
  assert.deepEqual(results.map(row => row.result), ['deferred', 'applied']);
  const keys = (await adapter.list()).items.map(row => row.key);
  assert.deepEqual(keys, ['example', 'local/SKILL.md']);
  await assert.rejects(adapter.read('example/SKILL.md'), /Installed skill files do not sync/);
  const remove = { type: 'delete', key: 'example', scope: 'global', expectedRevision: results[1].revision };
  const file = path.join(root, 'example', 'SKILL.md');
  await writeFile(file, 'changed');
  assert.equal((await adapter.apply([remove]))[0].result, 'deferred');
  assert.equal(await readFile(file, 'utf8'), 'changed');
  await writeFile(file, 'installed');
  assert.equal((await adapter.apply([remove]))[0].result, 'applied');
  await assert.rejects(readFile(file), { code: 'ENOENT' });
  console.log(JSON.stringify({ changes, keys, results }));
} finally {
  await rm(dataDir, { recursive: true, force: true });
}
