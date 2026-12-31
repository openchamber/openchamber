import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const dir = await mkdtemp(resolve(tmpdir(), 'skill-list-'));
process.env.OPENCODE_CONFIG_DIR = dir;
delete process.env.OPENCODE_CONFIG;
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/opencode/${name}.js`)));
try {
  const { createOpenCodeSkillReader } = await load('opencode-skill-read');
  const { createOpenCodeSkillListReader, createSkillListReader } = await load('skill-list-read');
  const file = resolve(dir, 'fixture.md');
  await writeFile(file, 'fixture');
  const data = [
    null, { name: '  ', path: 'skill://empty' },
    { name: '  a ', location: 'skill://a', id: ' v ', description: 'text', content: 'body' },
    { name: 'local:b', path: '/builtin/server', description: 'mcp' },
    { name: 'c', path: resolve(dir, '.agents/skills/c'), description: '', autoinvoke: false },
    { name: 'd', path: file, content: 'private' },
  ];
  const read = createOpenCodeSkillReader({
    getOpenCodePort: () => 1,
    openCodeClient: () => ({ skill: { list: async () => ({ data, location: { directory: dir } }) } }),
  });
  const rows = await read(dir, { query: {} });
  assert.deepEqual(rows.map(row => [row.name, row.source, row.scope, row.modelSkillId]), [
    ['a', 'opencode', 'user', 'v'], ['local:b', 'opencode', 'user', 'local:b'],
    ['c', 'agents', 'project', undefined], ['d', 'opencode', 'user', undefined],
  ]);
  assert.deepEqual((await read(dir, { query: { machineOnly: '1' } })).map(row => row.name), ['a']);
  const cache = createOpenCodeSkillListReader(2);
  assert.equal((await cache('one', async () => rows, [])).skills, rows);
  const late = Promise.withResolvers();
  const cached = await cache('one', () => late.promise, []);
  assert.equal(cached.current, true);
  assert.equal(cached.answered, false);
  assert.deepEqual(cached.modelSkillIds, ['v', 'local:b']);
  assert.deepEqual(cached.skills.map(row => row.content), ['', '', '']);
  assert.equal(rows[0].content, 'body');
  await rm(file);
  const shared = await cache('two', async () => null, []);
  assert.deepEqual(shared.skills.map(row => row.name), ['a']);
  assert.equal(shared.modelSkillIds, undefined);
  late.resolve([]);
  await late.promise;
  assert.deepEqual((await cache('one', async () => null, [])).skills, []);
  const list = createSkillListReader({
    discoverSkills: async () => [rows[2]],
    mergeDiscoveredSkills: (first, second) => [...first, ...second],
    isManagedSkillPath: path => path !== '<built-in>',
  });
  const current = await list('x', dir, async () => [rows[0]]);
  assert.deepEqual(current.modelSkillIds, ['v']);
  assert.deepEqual(current.skills.map(row => row.renamable), [false, true]);
  assert.deepEqual(current.skills[0].sources, { md: { description: 'text' } });
  const fallback = await list('x', dir, async () => null);
  assert.deepEqual(fallback.skills.map(row => row.name), ['c', 'a']);
  assert.equal(fallback.complete, false);
  console.log('wire skills, scope boundaries, late reads, deletion and disk precedence passed');
} finally { await rm(dir, { recursive: true, force: true }); }
