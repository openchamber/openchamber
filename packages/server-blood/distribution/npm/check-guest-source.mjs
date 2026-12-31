import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const dir = await mkdtemp(join(tmpdir(), 'guest-source-'));
const repo = join(dir, 'source');
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
async function exercise(file, destination, commit) {
  const load = name => import(pathToFileURL(file(`lib/guests/${name}.js`)).href);
  const clone = await load('clone');
  const sync = await load('sync-source');
  const hosts = ['[::]', '[fe80::1]', '::ffff:a9fe:1', '::ffff:0:1', '::ffff:169.254.1.1', '192.0.2.1', 'host.example.org'];
  const addresses = hosts.map(clone.isAllowedInstallHost);
  const mixed = await clone.resolveInstallAddresses('example.org', async () => [{ address: '192.0.2.1' }, { address: '169.254.0.1' }]);
  assert.equal(mixed, null);
  const url = 'git@example.org:org/example.git';
  const sources = [url, `${url}#topic/test`, `${url}#bad..ref`, 'SSH://git@example.org:42/a/b#release', 'host:dir',
    'https://example.org/a.git', 'https://example.org/file.ZIP?x', 'https://[::]/a.git', 'a@example.org:../dir'];
  const parsed = sources.map(input => [clone.parseGitInstallUrl(input), clone.isHttpsZipUrl(input)]);
  const installed = await clone.cloneGitRepository(repo, destination, { commit, ref: 'main' });
  assert.deepEqual(installed, { ok: true });
  assert.equal(await readFile(join(destination, 'entry.js'), 'utf8'), 'version one');
  const source = await sync.gitExtensionSource(destination, url, 'main');
  assert.equal(source.commit, commit);
  const digest = await sync.guestPackageDigest(destination);
  await symlink('entry.js', join(destination, 'alias'));
  assert.equal(await sync.guestPackageDigest(destination), null);
  return { addresses, parsed, source, digest, key: sync.extensionSourceId(source) };
}
try {
  await mkdir(repo);
  git('init', '-q', '--initial-branch=main');
  const save = text => git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', text);
  await writeFile(join(repo, 'entry.js'), 'version one');
  git('add', '.');
  save('one');
  const commit = git('rev-parse', 'HEAD');
  await writeFile(join(repo, 'entry.js'), 'version two');
  git('add', '.');
  save('two');
  assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`), join(dir, 'installed'), commit),
    await exercise(path => resolve(reference, path), join(dir, 'reference'), commit));
  console.log('Mixed DNS answers, install URLs, pinned Git ancestry and package digest with symlink rejection match');
} finally {
  await rm(dir, { recursive: true, force: true });
}
