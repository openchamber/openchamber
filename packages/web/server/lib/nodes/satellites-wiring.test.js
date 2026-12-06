import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import express from 'express';
import request from 'supertest';
import { afterEach, expect, it, vi } from 'vitest';

import { createWorktree, runGitCommand, waitForActiveWorktreeBootstrap } from '../git/service.js';
import { createSatellites, isSignInFailure, satelliteSessionDirectory } from '../node-self/satellite.js';
import { createSettingsWriteQueue } from '../settings/settings-write-queue.js';
import { createSshCredentialReference } from '../git/credential-resolver.js';
import { createRemoteCredentials } from '../git/remote-credential.js';
import { satelliteGit, shareSatelliteCredentials } from './satellites-git.js';
import { registerSatelliteBindingRoutes } from './satellites-routes.js';
import { createSatelliteBindings } from './satellites.js';
import { listIgnoredFiles, satelliteStartDirectory, upsertSatelliteProject } from './satellites-wiring.js';

const directories = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  shareSatelliteCredentials(null);
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { force: true, recursive: true })));
});

async function fixture() {
  const directory = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-satellite-git-')));
  directories.push(directory);
  return directory;
}

async function git(directory, ...args) {
  const result = await runGitCommand(directory, args);
  expect(result.success, result.stderr || result.message).toBe(true);
  return result.stdout.trim();
}

it.runIf(process.platform !== 'win32')('fetches and verifies a sole non-origin remote default using the machine’s noninteractive SSH setup', async () => {
  const folder = await fixture();
  const source = path.join(folder, 'source');
  const checkout = path.join(folder, 'checkout');
  const transport = path.join(folder, 'transport');
  const log = path.join(folder, 'log');
  await fs.mkdir(source);
  await fs.mkdir(checkout);
  await git(source, 'init', '-b', 'main');
  await fs.mkdir(path.join(source, 'apps/web'), { recursive: true });
  await fs.writeFile(path.join(source, 'apps/web/README'), 'web');
  await git(source, 'add', 'apps/web/README');
  await git(source, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', 'Init');
  await git(checkout, 'init', '-b', 'local');
  await git(checkout, 'remote', 'add', 'upstream', 'git@example.invalid:fixtures/repo.git');
  await fs.writeFile(transport, '#!/bin/sh\nprintf "%s\\n" "$GIT_TERMINAL_PROMPT" "$GIT_ASKPASS" "$SSH_ASKPASS" "$SSH_ASKPASS_REQUIRE" "$GCM_INTERACTIVE" "$@" >> "$SATELLITE_LOG"\nexec git upload-pack "$SATELLITE_SOURCE"\n', { mode: 0o700 });
  vi.stubEnv('GIT_TERMINAL_PROMPT', '1');
  vi.stubEnv('GIT_ASKPASS', 'interactive-fixture');
  vi.stubEnv('GIT_SSH_COMMAND', `'${transport}' --existing-option`);
  vi.stubEnv('GIT_SSH_VARIANT', 'ssh');
  vi.stubEnv('SATELLITE_LOG', log);
  vi.stubEnv('SATELLITE_SOURCE', source);

  const signal = new AbortController().signal;
  const main = await git(source, 'rev-parse', 'HEAD');
  await expect(satelliteGit.fetch(checkout, 'example.invalid/fixtures/repo', signal, true)).resolves.toEqual({ ok: true, prefix: '', start: { commit: main, ref: 'refs/remotes/upstream/main' } });
  expect((await fs.readFile(log, 'utf8')).split('\n')).toEqual(expect.arrayContaining(['0', 'false', 'never', '--existing-option', '-oBatchMode=yes']));

  await git(checkout, 'checkout', '-b', 'local', 'refs/remotes/upstream/main');
  await git(source, 'checkout', '-b', 'next');
  await git(source, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--allow-empty', '-m', 'Next');
  const next = await git(source, 'rev-parse', 'HEAD');
  const { start: fetched } = await satelliteGit.fetch(checkout, 'example.invalid/fixtures/repo', signal, true);
  expect(fetched).toEqual({ commit: next, ref: 'refs/remotes/upstream/next' });
  await git(checkout, 'update-ref', 'refs/remotes/upstream/next', main);
  const networkBeforeWorktree = await fs.readFile(log, 'utf8');
  const started = await satelliteSessionDirectory(path.join(checkout, 'apps/web'), {
    satellites: { checkoutOf: async () => ({ root: checkout, source: fetched }), fetchBeforeStart: async () => null },
    create: (directory, input) => createWorktree(directory, { ...input, name: 'satellite-start', returnAfterDirectoryCreated: true }),
    waitReady: waitForActiveWorktreeBootstrap,
    startIn: satelliteStartDirectory,
  });
  const worktree = await git(started, 'rev-parse', '--show-toplevel');
  try {
    expect(started).toBe(path.join(worktree, 'apps/web'));
    expect(await git(worktree, 'rev-parse', 'HEAD')).toBe(next);
    expect(await fs.readFile(log, 'utf8')).toBe(networkBeforeWorktree);
  } finally {
    await git(checkout, 'worktree', 'remove', '--force', worktree);
  }

  await git(checkout, 'config', 'remote.upstream.fetch', '+refs/heads/main:refs/remotes/upstream/main');
  const gitWrapper = path.join(folder, 'git-wrapper');
  await fs.writeFile(gitWrapper, `#!/bin/sh
git "$@" || exit "$?"
for arg do
  case "$arg" in
    refs/heads/next|+refs/heads/next:*) git -C "$SATELLITE_CHECKOUT" fetch upstream refs/heads/main ;;
  esac
done
`, { mode: 0o700 });
  vi.stubEnv('GIT_BINARY', gitWrapper);
  vi.stubEnv('SATELLITE_CHECKOUT', checkout);
  await expect(satelliteGit.fetch(checkout, 'example.invalid/fixtures/repo', signal, true)).resolves.toEqual({ ok: true, prefix: '', start: { commit: next, ref: 'refs/remotes/upstream/next' } });
  expect(await git(checkout, 'rev-parse', 'FETCH_HEAD')).toBe(main);
  expect(await git(checkout, 'for-each-ref', 'refs/openchamber/satellite-base')).toBe('');

  await git(checkout, 'config', 'remote.upstream.fetch', '+refs/heads/*:refs/remotes/upstream/*');
  await git(checkout, 'update-ref', 'refs/remotes/upstream/gone', main);
  await expect(satelliteGit.fetch(checkout, 'example.invalid/fixtures/repo', signal, false)).resolves.toEqual({ ok: true, prefix: '', start: null });
  expect((await runGitCommand(checkout, ['rev-parse', '--verify', '--quiet', 'refs/remotes/upstream/gone'])).success).toBe(false);
  expect(await git(checkout, 'rev-parse', 'refs/remotes/upstream/next')).toBe(next);
});

it('keeps both projects when two satellite registrations complete together', async () => {
  const root = await fixture();
  const first = path.join(root, 'first');
  const second = path.join(root, 'second');
  const existing = path.join(root, 'existing');
  let current = { projects: [{ path: existing, label: 'Existing' }], nodeProjectsRoot: root };
  const queue = createSettingsWriteQueue(async () => current, async (next) => { current = next; }, (commit) => commit());
  await Promise.all([
    upsertSatelliteProject(queue.updateSettingsFromDisk, first, 'First'),
    upsertSatelliteProject(queue.updateSettingsFromDisk, second, 'Second'),
    upsertSatelliteProject(queue.updateSettingsFromDisk, first, 'Duplicate'),
  ]);
  expect(current.nodeProjectsRoot).toBe(root);
  expect(current.projects.map(({ path: directory, label }) => [directory, label])).toEqual([[existing, 'Existing'], [first, 'First'], [second, 'Second']]);
});

it.runIf(process.platform === 'linux')('cancels a stuck Git clone and its credential transport without keeping a partial checkout', async () => {
  const folder = await fixture();
  const transport = path.join(folder, 'transport');
  const log = path.join(folder, 'pid');
  const checkout = path.join(folder, 'checkout');
  await fs.writeFile(transport, '#!/bin/sh\nsleep 300 &\nprintf "%s" "$!" > "$SATELLITE_LOG"\nwait\n', { mode: 0o700 });
  vi.stubEnv('GIT_SSH_COMMAND', `'${transport}'`);
  vi.stubEnv('GIT_SSH_VARIANT', 'ssh');
  vi.stubEnv('SATELLITE_LOG', log);
  const controller = new AbortController();
  const abandoned = satelliteGit.clone('git@example.invalid:fixtures/repo.git', checkout, controller.signal).catch((error) => error);
  try {
    await vi.waitFor(() => fs.access(log));
  } finally {
    controller.abort();
    const result = await abandoned;
    expect(result).toMatchObject({ code: 'command_aborted' });
  }
  const pid = await fs.readFile(log, 'utf8');
  const state = await fs.readFile(`/proc/${pid}/stat`, 'utf8').catch(() => null);
  expect(state === null || state.includes(') Z ')).toBe(true);
  expect(await fs.readdir(folder)).toEqual(['pid', 'transport']);
});

it.runIf(process.platform !== 'win32')('keeps a project the machine reaches only with its managed SSH key, and asks for sign-in while no identity carries one', async () => {
  const folder = await fixture();
  const source = path.join(folder, 'source');
  const key = path.join(folder, 'managed-key');
  const ssh = path.join(folder, 'ssh');
  const dataDir = path.join(folder, 'data');
  await fs.mkdir(source);
  await fs.mkdir(dataDir);
  await git(source, 'init', '-b', 'main');
  await git(source, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--allow-empty', '-m', 'Init');
  await fs.writeFile(ssh, `#!/bin/sh\ncase " $* " in *" -i ${key} "*) exec git upload-pack "$SATELLITE_SOURCE" ;; esac\necho 'Permission denied (publickey).' >&2\nexit 255\n`, { mode: 0o700 });
  await fs.writeFile(path.join(dataDir, 'git-identities.json'), JSON.stringify({ profiles: [{ id: 'deploy', name: 'Deploy', userName: 'Deploy', userEmail: 'deploy@example.invalid', account: null, transport: 'ssh', sshCredentialId: 'key-1' }] }), { mode: 0o600 });
  vi.stubEnv('OPENCHAMBER_DATA_DIR', dataDir);
  vi.stubEnv('GIT_SSH_COMMAND', `'${ssh}'`);
  vi.stubEnv('GIT_SSH_VARIANT', 'ssh');
  vi.stubEnv('SATELLITE_SOURCE', source);
  let defaultIdentity = null;
  const cleaned = [];
  const resolve = vi.fn(async ({ credentialId, endpoint }) => {
    expect(credentialId).toBe(createSshCredentialReference('key-1'));
    return { mode: 'managed', transport: 'ssh', allowedEndpoint: endpoint, key: { privateKeyPath: key, askpassEnv: { OPENCHAMBER_GIT_SSH_EXECUTABLE: ssh }, cleanup: async () => { cleaned.push(credentialId); return true; } } };
  });
  shareSatelliteCredentials(createRemoteCredentials({ accounts: { readAccount: async () => null, credentialResolver: { resolve } }, readDefaultIdentityId: async () => defaultIdentity }));
  const machine = createSatellites({
    storeFile: path.join(folder, 'satellites.json'),
    projectsRoot: async () => path.join(folder, 'projects'),
    knownProjects: async () => [],
    registerProject: async () => undefined,
    git: satelliteGit,
  });
  const projects = [{ identity: 'example.invalid/fixtures/repo', cloneUrl: 'git@example.invalid:fixtures/repo.git' }];
  try {
    await machine.apply('hub-server-id-0000000000', projects);
    await vi.waitFor(() => expect(machine.status()[0]).toMatchObject({ state: 'needs_sign_in' }), { timeout: 10_000 });
    expect(resolve).not.toHaveBeenCalled();

    defaultIdentity = 'deploy';
    await machine.apply('hub-server-id-0000000000', projects);
    await vi.waitFor(() => expect(machine.status()[0]).toMatchObject({ state: 'ready', directory: path.join(folder, 'projects', 'repo') }), { timeout: 10_000 });
    expect(cleaned).toHaveLength(resolve.mock.calls.length);
  } finally {
    machine.close();
  }
});

it.runIf(process.platform !== 'win32')('keeps the managed key passphrase and key path out of the failure a satellite reports', async () => {
  const folder = await fixture();
  const key = path.join(folder, 'managed-key');
  const ssh = path.join(folder, 'ssh');
  const dataDir = path.join(folder, 'data');
  await fs.mkdir(dataDir);
  await fs.writeFile(ssh, '#!/bin/sh\necho "Permission denied (publickey) with $OPENCHAMBER_GIT_SSH_PASSPHRASE for $OPENCHAMBER_GIT_SSH_KEY" >&2\nexit 255\n', { mode: 0o700 });
  await fs.writeFile(path.join(dataDir, 'git-identities.json'), JSON.stringify({ profiles: [{ id: 'deploy', name: 'Deploy', userName: 'Deploy', userEmail: 'deploy@example.invalid', account: null, transport: 'ssh', sshCredentialId: 'key-1' }] }), { mode: 0o600 });
  vi.stubEnv('OPENCHAMBER_DATA_DIR', dataDir);
  const askpassEnv = { OPENCHAMBER_GIT_SSH_PASSPHRASE: 'passphrase-7f3a9', SSH_ASKPASS: ssh, SSH_ASKPASS_REQUIRE: 'force', OPENCHAMBER_GIT_SSH_EXECUTABLE: ssh };
  shareSatelliteCredentials(createRemoteCredentials({
    accounts: { readAccount: async () => null, credentialResolver: { resolve: async ({ endpoint }) => ({ mode: 'managed', transport: 'ssh', allowedEndpoint: endpoint, key: { privateKeyPath: key, askpassEnv, cleanup: async () => true } }) } },
    readDefaultIdentityId: async () => 'deploy',
  }));
  const cloned = await satelliteGit.clone('git@example.invalid:fixtures/repo.git', path.join(folder, 'repo'), new AbortController().signal);
  expect(cloned.ok).toBe(false);
  expect(isSignInFailure(cloned.message)).toBe(true);
  expect(cloned.message).not.toContain('passphrase-7f3a9');
  expect(cloned.message).not.toContain(key);
});

it.runIf(process.platform !== 'win32')('gives no managed key to a clone address the machine’s Git rewrites elsewhere', async () => {
  const folder = await fixture();
  const source = path.join(folder, 'source');
  const ssh = path.join(folder, 'ssh');
  const log = path.join(folder, 'log');
  const dataDir = path.join(folder, 'data');
  const globalConfig = path.join(folder, 'gitconfig');
  await fs.mkdir(source);
  await fs.mkdir(dataDir);
  await git(source, 'init', '-b', 'main');
  await git(source, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--allow-empty', '-m', 'Init');
  await fs.writeFile(ssh, '#!/bin/sh\nprintf "%s\\n" "$@" >> "$SATELLITE_LOG"\nexec git upload-pack "$SATELLITE_SOURCE"\n', { mode: 0o700 });
  await fs.writeFile(globalConfig, '[url "git@rewritten.invalid:"]\n\tinsteadOf = git@example.invalid:\n');
  await fs.writeFile(path.join(dataDir, 'git-identities.json'), JSON.stringify({ profiles: [{ id: 'deploy', name: 'Deploy', userName: 'Deploy', userEmail: 'deploy@example.invalid', account: null, transport: 'ssh', sshCredentialId: 'key-1' }] }), { mode: 0o600 });
  vi.stubEnv('OPENCHAMBER_DATA_DIR', dataDir);
  vi.stubEnv('GIT_CONFIG_GLOBAL', globalConfig);
  vi.stubEnv('GIT_SSH_COMMAND', `'${ssh}'`);
  vi.stubEnv('GIT_SSH_VARIANT', 'ssh');
  vi.stubEnv('SATELLITE_LOG', log);
  vi.stubEnv('SATELLITE_SOURCE', source);
  const resolve = vi.fn();
  shareSatelliteCredentials(createRemoteCredentials({ accounts: { readAccount: async () => null, credentialResolver: { resolve } }, readDefaultIdentityId: async () => 'deploy' }));

  await expect(satelliteGit.clone('git@example.invalid:fixtures/repo.git', path.join(folder, 'repo'), new AbortController().signal)).resolves.toEqual({ ok: true });
  expect(resolve).not.toHaveBeenCalled();
  expect(await fs.readFile(log, 'utf8')).toContain('git@rewritten.invalid');
});

it.runIf(process.platform !== 'win32')('clones a remote without commits, and fails on one whose default branch is missing', async () => {
  const folder = await fixture();
  const source = path.join(folder, 'source.git');
  const ssh = path.join(folder, 'ssh');
  await git(folder, 'init', '--bare', '-b', 'main', source);
  await fs.writeFile(ssh, '#!/bin/sh\nexec git upload-pack "$SATELLITE_SOURCE"\n', { mode: 0o700 });
  vi.stubEnv('GIT_SSH_COMMAND', `'${ssh}'`);
  vi.stubEnv('GIT_SSH_VARIANT', 'ssh');
  vi.stubEnv('SATELLITE_SOURCE', source);
  const signal = new AbortController().signal;

  await expect(satelliteGit.clone('git@example.invalid:fixtures/repo.git', path.join(folder, 'empty'), signal)).resolves.toEqual({ ok: true });

  const work = path.join(folder, 'work');
  await git(folder, 'init', '-b', 'other', work);
  await git(work, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--allow-empty', '-m', 'Init');
  await git(work, 'push', source, 'other');
  await expect(satelliteGit.clone('git@example.invalid:fixtures/repo.git', path.join(folder, 'dangling'), signal)).resolves.toMatchObject({ ok: false });
});

it('offers ignored files in subdirectories and ranks suggestions before the response cap', async () => {
  const directory = await fixture();
  await git(directory, 'init', '-b', 'main');
  await fs.writeFile(path.join(directory, '.gitignore'), 'aaa/\nconfig/\nnode_modules/\n');
  await Promise.all(['aaa', 'config', 'node_modules'].map((name) => fs.mkdir(path.join(directory, name))));
  await Promise.all([
    ...Array.from({ length: 550 }, (_, n) => fs.writeFile(path.join(directory, `aaa/file${n}.txt`), '')),
    fs.writeFile(path.join(directory, 'config/.env'), ''),
    fs.writeFile(path.join(directory, 'node_modules/.env'), ''),
  ]);
  const app = express();
  registerSatelliteBindingRoutes(app, { express, getBindings: () => ({}), blockedMessage: '', listIgnoredFiles, isProjectDirectory: async () => true });
  const { body } = await request(app).get('/api/openchamber/nodes/satellite/files').query({ directory }).expect(200);
  expect(body.files).toHaveLength(500);
  expect(body.files[0]).toEqual({ path: 'config/.env', suggested: true });
  expect(body.files).not.toContainEqual({ path: 'node_modules/.env', suggested: true });
});

it.runIf(process.platform !== 'win32')('keeps a hub subfolder project as that subfolder on the machine and starts its sessions there', async () => {
  const folder = await fixture();
  const source = path.join(folder, 'source');
  const transport = path.join(folder, 'transport');
  await fs.mkdir(path.join(source, 'app'), { recursive: true });
  await git(source, 'init', '-b', 'main');
  await fs.writeFile(path.join(source, 'app/README'), 'app');
  await git(source, 'add', 'app/README');
  await git(source, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', 'Init');
  await fs.writeFile(transport, '#!/bin/sh\nexec git upload-pack "$SATELLITE_SOURCE"\n', { mode: 0o700 });
  vi.stubEnv('GIT_SSH_COMMAND', `'${transport}'`);
  vi.stubEnv('GIT_SSH_VARIANT', 'ssh');
  vi.stubEnv('SATELLITE_SOURCE', source);

  const projectsRoot = path.join(folder, 'projects');
  const registered = [];
  const machine = createSatellites({
    storeFile: path.join(folder, 'satellites.json'),
    projectsRoot: async () => projectsRoot,
    knownProjects: async () => [],
    registerProject: async (directory) => { registered.push(directory); },
    git: satelliteGit,
  });
  const node = { id: '0123456789ab', name: 'island', satellite: [] };
  const sent = [];
  const hub = createSatelliteBindings({
    known: async () => [node],
    update: async (_id, change) => Object.assign(node, change(node)),
    reported: () => null,
    callJson: async (_id, call) => {
      sent.push(call.body);
      return { satellite: await machine.apply('hub-server-id-0000000000', call.body.projects) };
    },
    readRemotes: async () => [{ name: 'origin', fetchUrl: 'git@example.invalid:fixtures/repo.git' }],
    readPrefix: async () => 'app',
    sourceDirectory: async (directory) => directory,
    isIgnored: async () => true,
    readFile: async () => null,
    isFilesBlocked: () => false,
    isBlocked: () => false,
    filesBlockedMessage: '',
    logger: { warn: () => undefined },
  });
  try {
    await hub.bind(node.id, { directory: '/hub/repo/app', files: [] });
    expect(sent[0].projects).toEqual([{ identity: 'example.invalid/fixtures/repo', cloneUrl: 'git@example.invalid:fixtures/repo.git', prefix: 'app' }]);
    const checkout = path.join(projectsRoot, 'repo', 'app');
    await vi.waitFor(() => expect(machine.status()[0]).toMatchObject({ state: 'ready', directory: checkout, prefix: 'app' }), { timeout: 10_000 });
    expect(registered).toEqual([checkout]);

    const started = await satelliteSessionDirectory(checkout, {
      satellites: machine,
      create: (directory, input) => createWorktree(directory, { ...input, name: 'satellite-subfolder', returnAfterDirectoryCreated: true }),
      waitReady: waitForActiveWorktreeBootstrap,
      startIn: satelliteStartDirectory,
    });
    const worktree = await git(started, 'rev-parse', '--show-toplevel');
    expect(started).toBe(path.join(worktree, 'app'));
    await git(path.join(projectsRoot, 'repo'), 'worktree', 'remove', '--force', worktree);
  } finally {
    machine.close();
  }
});
