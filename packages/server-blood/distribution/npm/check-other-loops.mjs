import assert from 'node:assert/strict';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const loops = await import(pathToFileURL(resolve(process.argv[2], 'lib/scheduled-tasks/personal-loop-files.js')));
const home = await mkdtemp(join(tmpdir(), 'loops-'));
try {
  const files = loops.createPersonalLoopFiles(home, 8);
  const name = 'цикл.md';
  const target = join(files.root, name);
  const content = Buffer.from('ok');
  const absent = current => current === null;
  assert.deepEqual(await files.list(), []);
  for (const invalid of ['.hidden.md', 'a/b.md', 'e\u0301.md', 'a:1.md', '\t.md']) {
    assert.equal(await files.importFile(invalid, content, absent), 'invalid');
  }
  const race = await Promise.all([files.importFile(name, content, absent), files.importFile(name, content, absent)]);
  assert.deepEqual(race.sort(), ['applied', 'changed']);
  assert.equal(loops.personalLoopNeedsApproval(target), true);
  loops.approvePersonalLoop(target);
  assert.equal(loops.personalLoopNeedsApproval(target), false);
  let count = 0;
  assert.equal(await files.importFile(name, Buffer.from('new'), () => ++count === 1), 'changed');
  assert.deepEqual(await files.read(name), content);
  assert.equal(loops.personalLoopNeedsApproval(target), false);
  await symlink(target, join(files.root, 'link.md'));
  await assert.rejects(files.read('link.md'));
  assert.equal((await files.list()).find(item => item.name === 'link.md').fingerprint, null);
  await writeFile(target, Buffer.alloc(20));
  assert.equal((await files.read(name)).length, 9);
  assert.equal(await files.importFile(name, null, () => true), 'unavailable');
  await writeFile(target, content);
  assert.equal(await files.importFile(name, null, value => value.equals(content)), 'applied');
  assert.equal(loops.personalLoopWasImported(target), false);
  console.log('Concurrent loop imports, approval, second comparison, symlinks and bounded reads passed');
} finally {
  await rm(home, { force: true, recursive: true });
}
