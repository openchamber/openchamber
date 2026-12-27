import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createGitIdentityProbe } from './git-probe.js';
import { gitIdentityIdOf } from './identity.js';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' });

// Real git, a stand-in only for `ssh -G`, which would read this machine's ssh config.
const runGit = (cwd, args) => new Promise((resolve) => {
  try {
    resolve({ success: true, stdout: execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' }) });
  } catch (error) {
    resolve({ success: false, stdout: '', message: String(error.stderr ?? error.message) });
  }
});

const roots = [];
const tempDir = async () => {
  const root = await fsPromises.realpath(await fsPromises.mkdtemp(path.join(os.tmpdir(), 'oc-identity-probe-')));
  roots.push(root);
  return root;
};
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fsPromises.rm(root, { recursive: true, force: true })));
});

const probeWith = (aliases = {}) => createGitIdentityProbe({
  runGit,
  resolveSshHostName: async (alias) => aliases[alias] ?? null,
  realpath: (value) => fsPromises.realpath(value),
  statGitConfig: async (configPath) => {
    const stat = await fsPromises.stat(configPath);
    return { path: configPath, mtimeMs: stat.mtimeMs, size: stat.size };
  },
  path,
}).probe;

describe('git identity probe', () => {
  it('gives two clones of one repository at different paths and spellings the same identity', async () => {
    const root = await tempDir();
    const first = path.join(root, 'first');
    const second = path.join(root, 'elsewhere', 'second');
    await fsPromises.mkdir(second, { recursive: true });
    await fsPromises.mkdir(first);
    git(first, 'init', '-q');
    git(first, 'remote', 'add', 'origin', 'https://github.com/OpenChamber/openchamber.git');
    git(second, 'init', '-q');
    git(second, 'remote', 'add', 'origin', 'git@github-work:openchamber/openchamber.git');

    const probe = probeWith({ 'github-work': 'github.com' });
    const a = await probe(first, 'path_a');
    const b = await probe(second, 'path_b');
    expect(a).toMatchObject({ status: 'resolved', identity: { kind: 'git', remote: { name: 'origin', url: 'github.com/openchamber/openchamber' }, subpath: '' } });
    expect(b.status === 'resolved' && b.identity.id).toBe(a.status === 'resolved' && a.identity.id);
    expect(a.status === 'resolved' && a.gitConfig?.path).toBe(path.join(first, '.git', 'config'));
  });

  it('keeps a folder inside the repository apart and records the upstream of a fork', async () => {
    const repo = path.join(await tempDir(), 'repo');
    await fsPromises.mkdir(path.join(repo, 'packages', 'ui'), { recursive: true });
    git(repo, 'init', '-q');
    git(repo, 'remote', 'add', 'origin', 'git@github.com:me/openchamber.git');
    git(repo, 'remote', 'add', 'upstream', 'https://github.com/openchamber/openchamber.git');

    const result = await probeWith()(path.join(repo, 'packages', 'ui'), 'path_ui');
    expect(result).toMatchObject({
      status: 'resolved',
      identity: {
        kind: 'git',
        id: gitIdentityIdOf('github.com/me/openchamber', 'packages/ui'),
        subpath: 'packages/ui',
        upstream: 'github.com/openchamber/openchamber',
      },
    });

    await fsPromises.mkdir(path.join(repo, '..drafts'));
    expect(await probeWith()(path.join(repo, '..drafts'), 'path_drafts')).toMatchObject({ status: 'resolved', identity: { subpath: '..drafts' } });
  });

  it('keeps the path identity for a folder without git, without a remote, or with only a local remote', async () => {
    const root = await tempDir();
    const plain = path.join(root, 'plain');
    const noRemote = path.join(root, 'no-remote');
    const localRemote = path.join(root, 'local-remote');
    for (const dir of [plain, noRemote, localRemote]) await fsPromises.mkdir(dir);
    git(noRemote, 'init', '-q');
    git(localRemote, 'init', '-q');
    git(localRemote, 'remote', 'add', 'origin', noRemote);

    const probe = probeWith();
    expect(await probe(plain, 'path_plain')).toEqual({ status: 'resolved', identity: { kind: 'path', id: 'path_plain' }, gitConfig: null });
    expect(await probe(noRemote, 'path_none')).toMatchObject({ status: 'resolved', identity: { kind: 'path', id: 'path_none' }, gitConfig: { path: path.join(noRemote, '.git', 'config') } });
    expect(await probe(localRemote, 'path_local')).toMatchObject({ status: 'resolved', identity: { kind: 'path', id: 'path_local' } });
  });

  it('reports an unknown answer when git itself fails, so the caller keeps what it knew', async () => {
    const probe = createGitIdentityProbe({
      runGit: async () => ({ success: false, stdout: '', timedOut: true }),
      resolveSshHostName: async () => null,
      realpath: async (value) => value,
      statGitConfig: async () => null,
      path,
    }).probe;
    expect(await probe('/anywhere', 'path_x')).toEqual({ status: 'failed', reason: 'git timed out' });
  });
});
