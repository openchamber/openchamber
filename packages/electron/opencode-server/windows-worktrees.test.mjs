import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { directoryId, removeEmpty } from './windows-worktrees.mjs';

const fixture = async (t) => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'oc-worktree-')));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = path.join(base, 'checkout');
  const sibling = path.join(base, 'checkout-other');
  await mkdir(root);
  await mkdir(sibling);
  return { root, sibling, id: await directoryId(root) };
};

test('clears the empty paths held by nested locations and leaves siblings alone', async (t) => {
  const { root, sibling, id } = await fixture(t);
  const nested = path.join(root, 'ai', 'src');
  await mkdir(nested, { recursive: true });
  assert.equal(await removeEmpty(root, id, [nested, root, sibling]), true);
  await assert.rejects(stat(root), { code: 'ENOENT' });
  assert.ok((await stat(sibling)).isDirectory());
});

test('keeps files and a replacement checkout even when the new directory is empty', async (t) => {
  const { root, id } = await fixture(t);
  const file = path.join(root, 'notes');
  await writeFile(file, 'keep');
  assert.equal(await removeEmpty(root, id, [root]), false);
  assert.equal(await readFile(file, 'utf8'), 'keep');
  await rename(root, `${root}-saved`);
  await mkdir(root);
  assert.equal(await removeEmpty(root, id, [root]), false);
  assert.ok((await stat(root)).isDirectory());
});

test('a junction cannot direct cleanup into a different checkout', async (t) => {
  const { root, sibling, id } = await fixture(t);
  const outside = path.join(sibling, 'empty');
  await mkdir(outside);
  await symlink(sibling, path.join(root, 'link'), 'junction');
  assert.equal(await removeEmpty(root, id, [path.join(root, 'link', 'empty')]), false);
  assert.ok((await stat(outside)).isDirectory());
});
