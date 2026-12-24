import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { withoutNoglob } from './network-env.js';
import { checkoutBranch, getBranches, getRangeDiff, refreshRemoteRef } from './service.js';

const roots = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

it('drops only noglob, only on Windows, and leaves the given environment alone', () => {
  const env = { MSYS: 'winsymlinks:native noglob', PATH: 'bin' };
  expect(withoutNoglob(env, 'win32')).toEqual({ MSYS: 'winsymlinks:native', PATH: 'bin' });
  expect(withoutNoglob(env, 'linux')).toEqual(env);
  expect(env.MSYS).toBe('winsymlinks:native noglob');
});

describe.runIf(process.platform === 'win32')('a repository with core.sshCommand on Windows', () => {
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

  const fixture = () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-network-env-'));
    roots.push(root);
    const source = path.join(root, 'source');
    const repository = path.join(root, 'repository');
    const transport = path.join(root, 'transport');
    const log = path.join(root, 'log');
    fs.mkdirSync(source);
    git(source, 'init', '-b', 'main');
    git(source, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--allow-empty', '-m', 'Init');
    git(root, 'clone', source, repository);
    git(source, 'branch', 'topic');
    fs.writeFileSync(transport, '#!/bin/sh\nprintf "%s\\n" "$@" >> "$FIXTURE_LOG"\nexec git upload-pack "$FIXTURE_SOURCE"\n');
    git(repository, 'remote', 'set-url', 'origin', 'git@example.invalid:fixtures/repo.git');
    git(repository, 'config', 'core.sshCommand', `'${transport.replaceAll('\\', '/')}'`);
    git(repository, 'config', 'ssh.variant', 'ssh');
    vi.stubEnv('GIT_SSH_COMMAND', undefined);
    vi.stubEnv('FIXTURE_LOG', log);
    vi.stubEnv('FIXTURE_SOURCE', source);
    return { repository, log };
  };

  it.each([
    ['comparing with a remote branch', (repository) => getRangeDiff(repository, { base: 'origin/topic', head: 'HEAD' })],
    ['refreshing a remote branch', (repository) => refreshRemoteRef(repository, 'origin/topic')],
    ['listing remote branches', (repository) => getBranches(repository, { remote: 'all' })],
    ['checking out a remote branch', (repository) => checkoutBranch(repository, 'origin/topic')],
  ])('passes the host to SSH without shell quotes when %s', async (_name, run) => {
    const { repository, log } = fixture();
    await run(repository);
    expect(fs.readFileSync(log, 'utf8').split('\n')).toContain('git@example.invalid');
  });
});
