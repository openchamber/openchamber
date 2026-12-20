import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { expect, it } from 'vitest';

import { cloneGitRepository } from './clone.js';

it('checks out a pinned commit only when the trusted ref reaches it', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'guest-pin-'));
  const repo = path.join(dir, 'repo');
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], { encoding: 'utf8' }).trim();
  try {
    await fs.mkdir(repo);
    git('init', '-q', '--template=', '-b', 'main');
    await fs.writeFile(path.join(repo, 'file.txt'), 'trusted');
    git('add', '.');
    git('commit', '-qm', 'trusted');
    const trusted = git('rev-parse', 'HEAD');
    git('checkout', '-q', '--orphan', 'other');
    await fs.writeFile(path.join(repo, 'file.txt'), 'untrusted');
    git('commit', '-qam', 'untrusted');
    const untrusted = git('rev-parse', 'HEAD');
    git('checkout', '-q', 'main');

    expect(await cloneGitRepository(repo, path.join(dir, 'rejected'), { ref: 'main', commit: untrusted })).toEqual({ ok: false, code: 'clone-failed' });
    expect(await cloneGitRepository(repo, path.join(dir, 'accepted'), { ref: 'main', commit: trusted })).toEqual({ ok: true });
    expect(await fs.readFile(path.join(dir, 'accepted', 'file.txt'), 'utf8')).toBe('trusted');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
