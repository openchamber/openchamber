import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { readWarmupDirectories } from './default-directory.js';

const roots = [];

const makeRoot = async () => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'warmup-')));
  roots.push(root);
  return root;
};

const makeFolders = async (root, ...names) => Promise.all(names.map(async (name) => {
  const directory = path.join(root, name);
  await fs.mkdir(directory);
  await fs.writeFile(path.join(directory, 'README.md'), 'x');
  return directory;
}));

const createSettings = (initial) => {
  let settings = initial;
  const writes = [];
  return {
    get: () => settings,
    set: (next) => { settings = { ...settings, ...next }; },
    writes,
    readSettings: async () => settings,
    updateSettings: async (resolveChanges) => {
      const changes = resolveChanges(settings);
      writes.push(changes);
      settings = { ...settings, ...changes };
      return settings;
    },
  };
};

const read = (settings, overrides = {}) => readWarmupDirectories({
  readSettings: settings.readSettings,
  updateSettings: settings.updateSettings,
  isTrusted: async () => true,
  resolveDirectory: (value) => path.resolve(value),
  refuseDirectory: () => null,
  chatRoots: [],
  ...overrides,
});

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

describe('readWarmupDirectories', () => {
  it('skips the empty folder a removed worktree left and saves the most recent warmable project instead', async () => {
    const root = await makeRoot();
    const [older, recent] = await makeFolders(root, 'older', 'recent');
    const leftover = path.join(root, 'removed-worktree');
    await fs.mkdir(leftover);
    const settings = createSettings({
      lastDirectory: leftover,
      projects: [{ path: older, lastOpenedAt: 1 }, { path: recent, lastOpenedAt: 2 }],
    });

    expect(await read(settings)).toEqual([recent, older]);
    expect(settings.get().lastDirectory).toBe(recent);
  });

  it('passes over a recent project that is a broken worktree when it replaces a missing saved directory', async () => {
    const root = await makeRoot();
    const [usable, broken] = await makeFolders(root, 'usable', 'broken');
    await fs.writeFile(path.join(broken, '.git'), `gitdir: ${path.join(root, 'gone', 'worktrees', 'broken')}\n`);
    const settings = createSettings({
      lastDirectory: path.join(root, 'missing'),
      projects: [{ path: usable, lastOpenedAt: 1 }, { path: broken, lastOpenedAt: 2 }],
    });

    expect((await read(settings))[0]).toBe(usable);
    expect(settings.get().lastDirectory).toBe(usable);
  });

  it('keeps restoring an ordinary folder without Git first', async () => {
    const root = await makeRoot();
    const [project, folder] = await makeFolders(root, 'project', 'folder');
    const settings = createSettings({ lastDirectory: folder, projects: [{ path: project, lastOpenedAt: 1 }] });

    expect(await read(settings)).toEqual([folder, project]);
    expect(settings.writes).toEqual([]);
  });

  it('skips a saved directory it could not judge without changing the saved choice', async () => {
    const root = await makeRoot();
    const [project, saved] = await makeFolders(root, 'project', 'saved');
    const settings = createSettings({ lastDirectory: saved, projects: [{ path: project, lastOpenedAt: 1 }] });

    expect(await read(settings, { refuseDirectory: (directory) => (directory === saved ? 'refused' : null) })).toEqual([project]);
    expect(settings.writes).toEqual([]);
    expect(settings.get().lastDirectory).toBe(saved);
  });

  it('keeps a directory the user picked while the stale one was being checked', async () => {
    const root = await makeRoot();
    const [project, picked] = await makeFolders(root, 'project', 'picked');
    const missing = path.join(root, 'missing');
    const settings = createSettings({ lastDirectory: missing, projects: [{ path: project, lastOpenedAt: 1 }] });

    await read(settings, {
      resolveDirectory: (value) => {
        settings.set({ lastDirectory: picked });
        return path.resolve(value);
      },
    });

    expect(settings.get().lastDirectory).toBe(picked);
  });
});
