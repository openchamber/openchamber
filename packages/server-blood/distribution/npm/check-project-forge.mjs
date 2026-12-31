import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(path.resolve(consumer, 'consumer.mjs'));
const dir = await fs.mkdtemp(path.join(tmpdir(), 'project-identity-'));
const child = path.join(dir, '..app');
const git = (cwd, args, timeout = 5000) => promisify(execFile)('git', args, {
  cwd, timeout, env: { PATH: process.env.PATH, HOME: dir, GIT_CONFIG_NOSYSTEM: '1' },
});
async function exercise(root) {
  const load = name => import(pathToFileURL(root(`lib/project-identity/${name}.js`)).href);
  const { normalizeRemoteUrl, parseRemoteUrl } = await load('remote-url');
  const { createGitIdentityProbe } = await load('git-probe');
  const urls = [];
  for (const host of ['ssh.github.com', 'Org.visualstudio.com', 'ssh.dev.azure.com', '[::1]', 'forge.invalid']) {
    for (const prefix of [`git@${host}:`, `ssh://user@${host}/`, `https://${host}/`]) {
      for (const suffix of ['v3/Org/ProJ/Repo.git', 'a//./Foo.git/', 'Team/_git/R', 'x%20y', 'x%xx']) {
        urls.push([parseRemoteUrl(prefix + suffix), normalizeRemoteUrl(prefix + suffix)]);
      }
    }
  }
  const stamp = { path: path.join(dir, '.git/config'), size: 12, mtimeMs: 42 };
  const aliases = [];
  const { probe } = createGitIdentityProbe({
    path, realpath: fs.realpath, statGitConfig: async file => { assert.equal(file, stamp.path); return stamp; },
    runGit: async (cwd, args, { timeoutMs }) => ({ success: true, stdout: (await git(cwd, args, timeoutMs)).stdout }),
    resolveSshHostName: async alias => { aliases.push(alias); return 'github.com'; },
  });
  const result = await probe(child, 'path');
  assert.equal(result.gitConfig, stamp);
  assert.equal(result.identity.subpath, '..app');
  assert.equal(result.identity.remote.url, 'github.com/owner/repo');
  assert.deepEqual(aliases, ['alias']);
  return { urls, result };
}
try {
  await fs.mkdir(child);
  await git(dir, ['init', '-q']);
  await git(dir, ['remote', 'add', 'origin', 'git@alias:Owner/Repo.git']);
  await git(dir, ['remote', 'add', 'upstream', 'https://gitlab.com/group/name.git']);
  assert.deepEqual(await exercise(file => require.resolve(`@openchamber/web/server/${file}`)),
    await exercise(file => path.resolve(reference, file)));
} finally {
  await fs.rm(dir, { recursive: true, force: true });
}
console.log('Real Git probe, SSH alias, upstream, config identity and 75 forge URLs match');
