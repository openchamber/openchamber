import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/guests/${name}.js`)).href);
  const { createGuestInstructions } = await load('instructions');
  const { extractZipBuffer, unwrapGuestRoot } = await load('extract-zip');
  const dir = await mkdtemp(join(tmpdir(), 'guest-directories-'));
  try {
    const root = join(dir, 'project');
    const child = join(root, 'extension');
    const data = createGuestInstructions({ dataDir: dir });
    const ids = new Set(['second', 'first']);
    await Promise.all([data.set('first', child, ' leaf '), data.set('second', null, 'second'),
      data.set('first', null, 'global'), data.set('first', root, 'project')]);
    const rows = await data.forDirectory(child, ids);
    assert.deepEqual(rows.map(row => row.text), ['global\n\nproject\n\nleaf', 'second']);
    assert.equal((await stat(join(dir, 'guest-instructions.json'))).mode & 0o777, 0o600);
    await data.remove('second');
    await data.set('first', null, '');
    assert.deepEqual(await data.forDirectory(`${root}-other`, ids), []);
    await mkdir(child, { recursive: true });
    await writeFile(join(child, 'package.json'), '{}');
    await writeFile(join(child, 'index.html'), 'abc'.repeat(1000));
    const git = (...args) => execFileSync('git', args, { cwd: root, env: { ...process.env, HOME: dir, GIT_CONFIG_NOSYSTEM: '1' } });
    git('init', '-q');
    git('add', 'extension');
    const zip = git('archive', '--format=zip', git('write-tree').toString().trim());
    const target = join(dir, 'extract');
    const result = await extractZipBuffer(zip, target);
    assert.equal(result.ok, true);
    assert.equal(await unwrapGuestRoot(target), join(target, 'extension'));
    assert.equal(await readFile(join(target, 'extension/index.html'), 'utf8'), 'abc'.repeat(1000));
    const truncated = await extractZipBuffer(zip.subarray(0, 27), target);
    assert.equal(truncated.ok, false);
    return { rows, result, truncated };
  } finally { await rm(dir, { force: true, recursive: true }); }
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Guest instruction inheritance, concurrent edits, Git ZIP decompression and nested root match');
