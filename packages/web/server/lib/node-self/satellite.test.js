import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RESOLVED_WORKTREE_START_COMMIT } from '../git/service-contracts.js';

import { SATELLITE_FETCH_INTERVAL_MS, satelliteSessionDirectory, createSatellites, isAcceptedCloneUrl, satelliteWorktreeInput } from './satellite.js';

const directories = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const IDENTITY = 'github.com/acme/app';
const CLONE_URL = 'git@github.com:acme/app.git';
const HUB = 'hub-server-id-0000000000';

const COMMIT = '1234567890abcdef1234567890abcdef12345678';
const SOURCE = { ref: 'refs/remotes/origin/main', commit: COMMIT };
const setup = async ({ clone = async () => ({ ok: true }), fetch = async () => ({ ok: true, prefix: '', start: SOURCE }), localStart = async (_directory, _identity, startRef) => startRef ? { ...SOURCE, ref: startRef } : SOURCE, known = [], isBlocked } = {}) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-satellite-'));
  directories.push(dataDir);
  const root = path.join(dataDir, 'projects');
  const present = new Set();
  const timers = [];
  const git = {
    clone: vi.fn(async (url, directory, signal) => {
      const outcome = await clone(url, directory, signal);
      if (outcome.ok) present.add(directory);
      return outcome;
    }),
    fetch: vi.fn(fetch),
    localStart: vi.fn(localStart),
    identityOf: vi.fn(async () => null),
    topLevel: vi.fn(async (directory) => [...present].find((checkout) => directory === checkout || directory.startsWith(`${checkout}${path.sep}`)) ?? null),
  };
  const registerProject = vi.fn(async (directory) => { present.add(directory); });
  const make = () => createSatellites({
    storeFile: path.join(dataDir, 'satellites.json'),
    projectsRoot: async () => root,
    knownProjects: async () => known,
    registerProject,
    git,
    isBlocked,
    exists: async (target) => present.has(target),
    setTimer: (callback, milliseconds) => {
      const timer = { callback, milliseconds, unref() {} };
      timers.push(timer);
      return timer;
    },
    clearTimer: (timer) => { timer.cleared = true; },
    now: () => 1_000_000,
  });
  return { root, git, registerProject, timers, present, make, satellites: make() };
};

const settle = (satellites, identity = IDENTITY) => vi.waitFor(() => {
  const entry = satellites.status().find((item) => item.identity === identity);
  if (!entry || entry.state === 'cloning') throw new Error('the satellite is still cloning');
  return entry;
});

describe('satellite projects on a machine', () => {
  it('clones a missing project into the projects folder, registers it, fetches it and fetches again every 10 minutes', async () => {
    const { root, git, registerProject, timers, satellites } = await setup();
    await satellites.start();
    await satellites.apply(HUB, [{ identity: IDENTITY, cloneUrl: CLONE_URL }]);
    const entry = await settle(satellites);

    expect(git.clone).toHaveBeenCalledWith(CLONE_URL, path.join(root, 'app'), expect.any(AbortSignal));
    expect(registerProject).toHaveBeenCalledWith(path.join(root, 'app'), 'app');
    expect(entry).toMatchObject({ identity: IDENTITY, state: 'ready', directory: path.join(root, 'app').replace(/\\/g, '/'), error: null });
    expect(entry.fetchedAt).toBe(new Date(1_000_000).toISOString());
    expect(git.fetch).toHaveBeenCalledTimes(1);

    const next = timers.at(-1);
    expect(next.milliseconds).toBe(SATELLITE_FETCH_INTERVAL_MS);
    next.callback();
    await settle(satellites);
    await vi.waitFor(() => expect(git.fetch).toHaveBeenCalledTimes(2));
    expect(git.clone).toHaveBeenCalledTimes(1);
  });

  it('uses a project the machine already has with the same identity instead of cloning it', async () => {
    const { git, registerProject, satellites } = await setup({ known: [{ path: '/work/app', identity: IDENTITY }] });
    await satellites.apply(HUB, [{ identity: IDENTITY, cloneUrl: CLONE_URL }]);
    const entry = await settle(satellites);
    expect(git.clone).not.toHaveBeenCalled();
    expect(registerProject).not.toHaveBeenCalled();
    expect(entry).toMatchObject({ state: 'ready', directory: '/work/app' });
  });

  it('binding a subfolder of a project it already cloned uses that subfolder of the same clone', async () => {
    const { root, git, registerProject, present, satellites } = await setup();
    await satellites.apply(HUB, [{ identity: IDENTITY, cloneUrl: CLONE_URL }]);
    await settle(satellites);
    present.add(path.join(root, 'app', 'web'));
    await satellites.apply(HUB, []);
    await satellites.apply(HUB, [{ identity: IDENTITY, cloneUrl: CLONE_URL, prefix: 'web' }]);
    await vi.waitFor(() => expect(satellites.status()[0]).toMatchObject({ state: 'ready', directory: path.join(root, 'app', 'web').replace(/\\/g, '/') }));
    expect(git.clone).toHaveBeenCalledTimes(1);
    expect(registerProject).toHaveBeenLastCalledWith(path.join(root, 'app', 'web'), 'app');
  });

  it.each(['', 'web'])('keeps a fresh clone under the spelling git reports for it, with prefix "%s"', async (prefix) => {
    const { root, git, registerProject, present, satellites } = await setup();
    const onDisk = path.join(path.dirname(root), 'Projects', 'app');
    const project = path.join(onDisk, prefix);
    present.add(project);
    git.topLevel.mockImplementation(async (directory) => [path.join(root, 'app'), onDisk, project].includes(directory) ? onDisk : null);
    await satellites.apply(HUB, [{ identity: IDENTITY, cloneUrl: CLONE_URL, prefix }]);

    expect(await settle(satellites)).toMatchObject({ state: 'ready', directory: project.replace(/\\/g, '/') });
    expect(git.clone).toHaveBeenCalledWith(CLONE_URL, path.join(root, 'app'), expect.any(AbortSignal));
    expect(registerProject.mock.calls).toEqual([[project, 'app']]);
    await satellites.settled();
    const stored = JSON.parse(await fs.readFile(path.join(path.dirname(root), 'satellites.json'), 'utf8'));
    expect(stored.clones).toEqual({ [IDENTITY]: project });
    await expect(satellites.startSessionIn(project)).resolves.toEqual({ root: project, source: SOURCE });
  });

  it('retries a failed project registration without cloning again or fetching before registration', async () => {
    const { git, registerProject, timers, satellites } = await setup();
    registerProject.mockRejectedValueOnce(new Error('Settings are busy'));
    await satellites.apply(HUB, [{ identity: IDENTITY, cloneUrl: CLONE_URL }]);
    expect(await settle(satellites)).toMatchObject({ state: 'failed', error: 'Settings are busy' });
    expect(git.fetch).not.toHaveBeenCalled();
    timers.at(-1).callback();
    await vi.waitFor(() => expect(satellites.status()[0]?.state).toBe('ready'));
    expect(registerProject).toHaveBeenCalledTimes(2);
    expect(git.clone).toHaveBeenCalledTimes(1);
  });

  it('reports needs_sign_in when the clone fails on auth, registers nothing, and clones once bound again after a sign-in', async () => {
    let signedIn = false;
    const { git, registerProject, satellites } = await setup({ clone: async () => (signedIn ? { ok: true } : { ok: false, message: "fatal: could not read Username for 'https://github.com': terminal prompts disabled" }) });
    await satellites.apply(HUB, [{ identity: IDENTITY, cloneUrl: CLONE_URL }]);
    const entry = await settle(satellites);
    expect(entry).toMatchObject({ state: 'needs_sign_in', directory: null });
    expect(registerProject).not.toHaveBeenCalled();
    expect(git.fetch).not.toHaveBeenCalled();

    signedIn = true;
    await satellites.apply(HUB, [{ identity: IDENTITY, cloneUrl: CLONE_URL }]);
    await vi.waitFor(() => expect(satellites.status()[0]?.state).toBe('ready'));
    expect(registerProject).toHaveBeenCalledTimes(1);
  });

  it('reports failed for a clone that fails for another reason, and needs_sign_in when a later fetch is refused', async () => {
    const failed = await setup({ clone: async () => ({ ok: false, message: 'fatal: unable to access: Could not resolve host: github.com' }) });
    await failed.satellites.apply(HUB, [{ identity: IDENTITY, cloneUrl: CLONE_URL }]);
    expect((await settle(failed.satellites)).state).toBe('failed');

    const refused = await setup({ fetch: async () => ({ ok: false, message: 'git@github.com: Permission denied (publickey).' }) });
    await refused.satellites.apply(HUB, [{ identity: IDENTITY, cloneUrl: CLONE_URL }]);
    expect((await settle(refused.satellites)).state).toBe('needs_sign_in');
  });

  it('keeps the list across a restart and stops following a project no hub binds any more', async () => {
    const { git, make, satellites } = await setup();
    await satellites.apply(HUB, [{ identity: IDENTITY, cloneUrl: CLONE_URL }]);
    await settle(satellites);
    await satellites.settled();
    satellites.close();

    const restarted = make();
    await restarted.start();
    expect((await settle(restarted)).state).toBe('ready');
    expect(git.clone).toHaveBeenCalledTimes(1);

    await restarted.apply(HUB, []);
    expect(restarted.status()).toEqual([]);
  });

  it('accepts only a clone address that leads to the named repository', () => {
    expect(isAcceptedCloneUrl({ identity: IDENTITY, cloneUrl: CLONE_URL })).toBe(true);
    expect(isAcceptedCloneUrl({ identity: IDENTITY, cloneUrl: 'https://github.com/acme/app' })).toBe(true);
    expect(isAcceptedCloneUrl({ identity: IDENTITY, cloneUrl: 'https://github.com/acme/other' })).toBe(false);
    expect(isAcceptedCloneUrl({ identity: IDENTITY, cloneUrl: '--upload-pack=touch /tmp/x' })).toBe(false);
    expect(isAcceptedCloneUrl({ identity: IDENTITY, cloneUrl: 'ext::sh -c touch% /tmp/x' })).toBe(false);
    expect(isAcceptedCloneUrl({ identity: IDENTITY, cloneUrl: 'file:///srv/acme/app' })).toBe(false);
    expect(isAcceptedCloneUrl({ identity: IDENTITY, cloneUrl: 'https://user:fixture-password@github.com/acme/app' })).toBe(false);
    expect(isAcceptedCloneUrl({ identity: IDENTITY, cloneUrl: 'https://github.com/acme/app?token=fixture' })).toBe(false);
    expect(isAcceptedCloneUrl({ identity: IDENTITY, cloneUrl: 'ssh://git@github.com/acme/app#fragment' })).toBe(false);
    expect(isAcceptedCloneUrl({ identity: IDENTITY, cloneUrl: 'git://github.com/acme/app' })).toBe(false);
  });

  it('does not start persisted work while blocked and aborts work when policy changes', async () => {
    let blocked = false;
    let signal;
    const { satellites, make, git, timers } = await setup({
      isBlocked: () => blocked,
      clone: async (_url, _directory, active) => {
        signal = active;
        return new Promise((resolve) => active.addEventListener('abort', () => resolve({ ok: false, message: 'cancelled' }), { once: true }));
      },
    });
    await satellites.start();
    await satellites.apply(HUB, [{ identity: IDENTITY, cloneUrl: CLONE_URL }]);
    await vi.waitFor(() => expect(signal).toBeDefined());
    blocked = true;
    satellites.policyChanged();
    expect(signal.aborted).toBe(true);
    expect(satellites.status()).toEqual([]);
    await vi.waitFor(() => expect(timers).toHaveLength(0));
    satellites.close();
    const restarted = make();
    await restarted.start();
    expect(git.clone).toHaveBeenCalledTimes(1);
    expect(restarted.status()).toEqual([]);
    restarted.close();
  });
});

describe('sessions on a satellite project', () => {
  it('starts in a new worktree from the local base and leaves existing checkout choices alone', async () => {
    const { root, git, satellites } = await setup();
    await satellites.apply(HUB, [{ identity: IDENTITY, cloneUrl: CLONE_URL }]);
    await settle(satellites);
    const checkout = path.join(root, 'app');
    git.fetch.mockClear();

    await expect(satelliteWorktreeInput(checkout, null, { satellites, now: () => 36 ** 4 })).resolves.toEqual({ mode: 'new', name: 'work-10000', startRef: SOURCE.ref, [RESOLVED_WORKTREE_START_COMMIT]: COMMIT });
    await expect(satelliteWorktreeInput(path.join(checkout, 'src'), { mode: 'new', name: 'fix' }, { satellites })).resolves.toEqual({ mode: 'new', name: 'fix', startRef: SOURCE.ref, [RESOLVED_WORKTREE_START_COMMIT]: COMMIT });
    await expect(satelliteWorktreeInput(checkout, { mode: 'new', name: 'fix', startRef: 'origin/release' }, { satellites })).resolves.toEqual({ mode: 'new', name: 'fix', startRef: 'origin/release', [RESOLVED_WORKTREE_START_COMMIT]: COMMIT });
    await expect(satelliteWorktreeInput(checkout, { mode: 'existing', name: 'pr', existingBranch: 'origin/pr' }, { satellites })).resolves.toEqual({ mode: 'existing', name: 'pr', existingBranch: 'origin/pr' });
    await expect(satelliteWorktreeInput('/work/other', null, { satellites })).resolves.toBeNull();
    expect(git.fetch).not.toHaveBeenCalled();
  });

  it('get a new worktree from origin/<default branch>, made by the machine and ready, when a plain session starts in the main folder', async () => {
    const { root, git, satellites } = await setup();
    await satellites.apply(HUB, [{ identity: IDENTITY, cloneUrl: CLONE_URL }]);
    await settle(satellites);
    const checkout = path.join(root, 'app');
    const create = vi.fn(async () => ({ path: '/home/me/worktrees/app/work-1' }));
    const waitReady = vi.fn(async () => undefined);
    const startIn = async (directory, worktreeRoot) => path.join(worktreeRoot, path.relative(checkout, directory));

    await expect(satelliteSessionDirectory(path.join(checkout, 'src'), { satellites, create, waitReady, startIn })).resolves.toBe(path.join('/home/me/worktrees/app/work-1', 'src'));
    expect(create).toHaveBeenCalledWith(checkout, { mode: 'new', startRef: SOURCE.ref, [RESOLVED_WORKTREE_START_COMMIT]: COMMIT });
    expect(waitReady).toHaveBeenCalledWith('/home/me/worktrees/app/work-1');
    await expect(satelliteSessionDirectory(path.join(checkout, '..cache'), { satellites, create, waitReady, startIn })).resolves.toBe(path.join('/home/me/worktrees/app/work-1', '..cache'));

    create.mockClear();
    await expect(satelliteSessionDirectory('/work/other', { satellites, create, waitReady, startIn })).resolves.toBeNull();
    await expect(satelliteSessionDirectory(checkout, { satellites: null, create, waitReady, startIn })).resolves.toBeNull();
    expect(create).not.toHaveBeenCalled();
    expect(git.topLevel).toHaveBeenCalled();
  });

  it('uses the local checkout when the remote fetch fails, even with no local commit', async () => {
    const { root, satellites } = await setup({ fetch: async () => ({ ok: false, message: 'The remote has no default branch' }) });
    await satellites.apply(HUB, [{ identity: IDENTITY, cloneUrl: CLONE_URL }]);
    expect((await settle(satellites)).state).toBe('failed');
    await expect(satelliteWorktreeInput(path.join(root, 'app'), null, { satellites })).resolves.toMatchObject({ [RESOLVED_WORKTREE_START_COMMIT]: COMMIT });

    const empty = await setup({ localStart: async () => null });
    await empty.satellites.apply(HUB, [{ identity: IDENTITY, cloneUrl: CLONE_URL }]);
    await settle(empty.satellites);
    const directory = path.join(empty.root, 'app');
    await expect(satelliteWorktreeInput(directory, { mode: 'new', name: 'empty' }, empty)).resolves.toBeNull();
    await expect(satelliteWorktreeInput(directory, { mode: 'new', name: 'empty', branchName: 'feature' }, empty)).rejects.toMatchObject({
      statusCode: 409,
      message: `${os.hostname()} hasn't fetched this project yet. Try again in a moment or start without choosing a branch.`,
    });
    await expect(satelliteSessionDirectory(directory, empty)).resolves.toBeNull();
  });

  it('refreshes in the background when the last fetch is older than half a minute', async () => {
    let clock = 1_000_000;
    const { root, git, present } = await setup();
    const dataDir = path.dirname(root);
    const satellites = createSatellites({
      storeFile: path.join(dataDir, 'satellites-clock.json'),
      projectsRoot: async () => root,
      knownProjects: async () => [],
      registerProject: async (directory) => { present.add(directory); },
      git,
      exists: async (target) => present.has(target),
      setTimer: () => ({ unref() {} }),
      clearTimer: () => undefined,
      now: () => clock,
    });
    await satellites.apply(HUB, [{ identity: IDENTITY, cloneUrl: CLONE_URL }]);
    await settle(satellites);
    await satelliteWorktreeInput(path.join(root, 'app'), null, { satellites });
    git.fetch.mockClear();
    clock += 31_000;
    await satelliteWorktreeInput(path.join(root, 'app'), null, { satellites });
    await vi.waitFor(() => expect(git.fetch).toHaveBeenCalledTimes(1));
  });
});
