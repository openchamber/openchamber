import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = await mkdtemp(join(tmpdir(), 'snippets-'));
process.env.HOME = process.env.OPENCODE_CONFIG_DIR = root;
try {
  const api = await import(pathToFileURL(resolve(process.argv[2], 'lib/snippets/snippets.js')));
  const sync = api.createGlobalSnippetFiles(root);
  const calls = [];
  const stop = sync.subscribeChanges(user => calls.push(user));
  const item = api.createSnippet('base', { content: '<prepend>before</prepend> hi <append>after</append>', aliases: ['a'] });
  assert.deepEqual(api.getSnippet('A'), item);
  api.createSnippet('more', { content: '#a <inject>ignored</inject>', aliases: ['base'] });
  assert.equal(api.expandSnippets('😀 #more #skill(x)'), 'before\n\n😀 hi #skill(x)\n\nafter');
  assert.equal(api.previewSnippet('<append>#a</append> inline'), 'before\n\ninline\n\nafter\n\nhi');
  api.createSnippet('cycle', { content: '#cycle' });
  assert.equal(api.expandSnippets('#cycle'), '#cycle');
  assert.throws(() => api.createSnippet('a', {}), /already exists/);
  const moved = api.updateSnippet('a', { name: 'renamed', scope: 'project' }, root);
  assert.equal(moved.source, 'project');
  assert.equal(api.getSnippet('a'), null);
  assert.equal(api.getSnippet('a', root).name, 'renamed');
  assert.equal(sync.importFile('base.md', current => {
    assert.equal(current, null);
    return Buffer.from('new');
  }), 'written');
  assert.throws(() => sync.importFile('base.md', () => Buffer.from([255])), /UTF-8/);
  await mkdir(join(root, 'snippets'));
  await writeFile(join(root, 'snippets', 'BASE.md'), 'old');
  assert.equal(sync.importFile('base.md', () => null), 'duplicate');
  stop();
  api.deleteSnippet('more');
  assert.deepEqual(calls, [true, true, true, true, false]);
  console.log('Aliases, prepend/append recursion, cyclic input, moves, duplicate files and subscriber identity passed');
} finally {
  await rm(root, { force: true, recursive: true });
}
