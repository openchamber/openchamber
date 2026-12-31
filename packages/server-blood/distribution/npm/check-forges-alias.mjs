import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const api = await import(pathToFileURL(resolve(process.argv[2], 'lib/source-control/instance-aliases.js')));
const root = await mkdtemp(join(tmpdir(), 'forge-alias-'));
const filePath = join(root, 'aliases.json');
try {
  const out = [];
  for (const raw of ['EXAMPLE.com.', 'http://example.invalid:99', 'https://x.invalid/a', '  ', 'https://git.example']) {
    out.push(api.instanceHostname(raw));
    for (const form of ['host', 'origin']) {
      try { out.push(api.normalizeInstanceAlias(form, raw)); }
      catch (error) { out.push([error.code, error.alias, error.message]); }
    }
  }
  const store = api.createInstanceAliasStore({ filePath });
  assert(Object.isFrozen(store));
  const marker = new Error('test');
  const aliases = ['mirror.invalid'];
  const first = store.set('gitlab', 'gitlab.invalid', aliases);
  const second = store.set('gitlab', 'gitlab.invalid', [], providers => {
    assert.deepEqual(providers.gitlab['gitlab.invalid'], aliases);
    throw marker;
  });
  const third = store.set('gitea', 'gitea.invalid', ['second.invalid']);
  await assert.rejects(second, error => error === marker);
  assert.notEqual(await first, aliases);
  await third;
  out.push(await store.list());
  await store.set('gitlab', 'gitlab.invalid', []);
  out.push(await store.list());
  for (const data of ['{', '{"version":1,"providers":{"github":{"host":[" "]}}}']) {
    await writeFile(filePath, data);
    await assert.rejects(store.list(), { code: 'INVALID_SOURCE_CONTROL_INSTANCE_ALIASES' });
  }
  console.log(JSON.stringify(out));
} finally {
  await rm(root, { force: true, recursive: true });
}
