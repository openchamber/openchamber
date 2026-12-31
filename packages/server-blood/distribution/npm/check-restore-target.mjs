import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const name = 'lib/projects/restorable-workspace.js';
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const paths = [require.resolve(`@openchamber/web/server/${name}`), resolve(reference, name)];
const base = await mkdtemp(join(tmpdir(), 'restore-target-'));
try {
  const folder = join(base, 'work');
  const empty = join(folder, 'empty');
  const linked = join(base, 'linked');
  await mkdir(empty, { recursive: true });
  await symlink(folder, linked);
  const checks = await Promise.all(paths.map(async path => (await import(pathToFileURL(path))).inspectRestoreTarget));
  async function check(expected, keptRoots = [], refused = null) {
    const context = { resolveDirectory: () => empty, refuseDirectory: () => refused, keptRoots };
    for (const inspect of checks) assert.equal(await inspect('workspace', context), expected);
  }
  await check('unknown', [], 'remote');
  await check('stale', [join(base, 'wor')]);
  await check('restorable', [linked]);
  const marker = join(folder, '.git');
  await writeFile(marker, 'broken');
  await check('unknown', [linked]);
  await writeFile(marker, 'gitdir: ../metadata\n');
  await mkdir(join(base, 'metadata'));
  await check('restorable');
  await writeFile(marker, 'gitdir: ../missing\n');
  await check('stale', [linked]);
  console.log('Restore target: refusal, canonical kept roots and broken linked checkouts match');
} finally { await rm(base, { recursive: true, force: true }); }
