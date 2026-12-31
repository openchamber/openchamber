import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const home = await mkdtemp(join(tmpdir(), 'git-inspect-'));
const cwd = join(home, 'repo');
try {
  await mkdir(cwd);
  Object.assign(process.env, { HOME: home, XDG_DATA_HOME: home, GIT_CONFIG_NOSYSTEM: '1', SSH_AUTH_SOCK: join(home, 'socket') });
  const api = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git/index.js')));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  assert.equal((await api.canonicalizeWorktreeState(cwd)).worktreeStatus, 'not-a-repo');
  git('init', '-q', '-b', 'main');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'one', '--allow-empty');
  const head = git('rev-parse', 'HEAD');
  assert.equal((await api.canonicalizeWorktreeState(cwd)).branch, 'main');
  git('checkout', '--detach', '-q');
  const state = await api.canonicalizeWorktreeState(cwd);
  assert.equal(state.branch, head.slice(0, 7));
  const path = join(cwd, '.git/hooks/post-checkout');
  const content = '#!/bin/sh\nexit 1\n';
  await writeFile(path, content, { mode: 0o700 });
  const record = await api.inspectContributorCheckoutActions(cwd, { sourceSha: head, setupCommand: ' test ' });
  assert.ok(Object.isFrozen(record) && Object.isFrozen(record.actions));
  const [hook, setup] = record.actions;
  assert.equal(hook.content.toString(), content);
  const digest = value => createHash('sha256').update(value).digest('base64url');
  assert.equal(record.digest, digest(JSON.stringify({ head, actions: [
    { kind: 'post-checkout-hook', path, contentDigest: digest(content), gitDir: join(cwd, '.git'), workTree: cwd, args: ['0'.repeat(40), head, '1'] },
    { kind: 'setup-command', command: 'test' },
  ] })));
  await assert.rejects(api.inspectContributorCheckoutActions(cwd, { sourceSha: '0'.repeat(40) }), { code: 'STALE_CONFIG' });
  git('config', 'credential.helper', 'cache');
  const config = { credentialHelper: '!git-credential-openchamber', sshCommand: 'node ssh-wrapper.js' };
  await api.configureRepositoryTransport(cwd, config);
  await api.configureRepositoryTransport(cwd, config);
  assert.equal(git('config', '--get-all', 'credential.helper'), `cache\n\n${config.credentialHelper}`);
  assert.equal(git('config', 'credential.useHttpPath'), 'true');
  await api.configureRepositoryTransport(cwd);
  assert.equal(git('config', '--get-all', 'credential.helper'), 'cache');
  assert.doesNotMatch(git('config', '--local', '--list'), /usehttppath|sshcommand/i);
  console.log(JSON.stringify({ setup, head: state.headState, status: state.worktreeStatus }));
} finally { await rm(home, { recursive: true, force: true }); }
