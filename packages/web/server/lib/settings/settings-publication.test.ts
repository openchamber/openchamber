import { describe, expect, it } from 'vitest';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createSettingsFileReplace } from './settings-file-replace.js';
import { publishSettingsFile } from './settings-publication.js';

const hasErrorCode = (error: unknown): error is { code?: unknown } => error != null && Object(error) === error;

const trySymlink = async (target: string, linkPath: string): Promise<boolean> => {
  try {
    await fsPromises.symlink(target, linkPath, 'file');
    return true;
  } catch (error) {
    if (hasErrorCode(error) && error.code === 'EPERM') {
      return false;
    }
    throw error;
  }
};

describe('publishSettingsFile', () => {
  it('writes regular and missing files directly beside filePath', async () => {
    const root = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'oc-publish-regular-'));
    try {
      const target = path.join(root, 'local', 'settings.json');
      const observed: Array<{ source: string; dest: string }> = [];
      const { replaceFile } = createSettingsFileReplace(fsPromises);

      await publishSettingsFile(target, '{"themeId":"one"}', {
        replaceFile: async (source, dest) => {
          observed.push({ source, dest });
          await replaceFile(source, dest);
        },
      });

      expect(JSON.parse(await fsPromises.readFile(target, 'utf8'))).toEqual({ themeId: 'one' });
      expect(observed).toHaveLength(1);
      expect(observed[0]?.dest).toBe(target);
      expect(path.dirname(observed[0]?.source ?? '')).toBe(path.dirname(target));
    } finally {
      await fsPromises.rm(root, { recursive: true, force: true });
    }
  });

  it('resolves symlink targets via injected fsPromises and places temp files in the target directory', async () => {
    const root = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'oc-publish-injected-'));
    try {
      const sharedDir = path.join(root, 'shared');
      const localDir = path.join(root, 'local');
      await fsPromises.mkdir(sharedDir, { recursive: true });
      await fsPromises.mkdir(localDir, { recursive: true });
      const realTarget = path.join(sharedDir, 'preferences.json');
      const linkPath = path.join(localDir, 'preferences.json');
      await fsPromises.writeFile(realTarget, '{"version":1,"fields":{"fontSize":{"value":100,"updatedAt":1}}}');

      const observed: Array<{ source: string; dest: string }> = [];
      const fakeFs = {
        ...fsPromises,
        lstat: async (candidate: string) =>
          candidate === linkPath ? { isSymbolicLink: () => true } : fsPromises.lstat(candidate),
        realpath: async (candidate: string) =>
          candidate === linkPath ? realTarget : fsPromises.realpath(candidate),
        readlink: async (candidate: string) =>
          candidate === linkPath ? path.relative(localDir, realTarget) : fsPromises.readlink(candidate),
      };

      const { replaceFile } = createSettingsFileReplace(fsPromises);
      await publishSettingsFile(linkPath, '{"version":1,"fields":{"fontSize":{"value":120,"updatedAt":2}}}', {
        fsPromises: fakeFs,
        replaceFile: async (source, dest) => {
          observed.push({ source, dest });
          await replaceFile(source, dest);
        },
      });

      expect(observed).toHaveLength(1);
      expect(observed[0]?.dest).toBe(realTarget);
      expect(path.dirname(observed[0]?.source ?? '')).toBe(sharedDir);
      expect(JSON.parse(await fsPromises.readFile(realTarget, 'utf8'))).toEqual({
        version: 1,
        fields: { fontSize: { value: 120, updatedAt: 2 } },
      });
    } finally {
      await fsPromises.rm(root, { recursive: true, force: true });
    }
  });

  it('creates missing targets for dangling symlinks without replacing the link', async () => {
    const root = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'oc-publish-dangling-injected-'));
    try {
      const linkPath = path.join(root, 'local', 'settings.json');
      const missingTarget = path.join(root, 'shared', 'nested', 'settings.json');
      const enoent = () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' });

      const fakeFs = {
        ...fsPromises,
        lstat: async (candidate: string) =>
          candidate === linkPath ? { isSymbolicLink: () => true } : fsPromises.lstat(candidate),
        realpath: async (candidate: string) => {
          if (candidate === linkPath) {
            throw enoent();
          }
          return fsPromises.realpath(candidate);
        },
        readlink: async (candidate: string) =>
          candidate === linkPath ? path.relative(path.dirname(linkPath), missingTarget) : fsPromises.readlink(candidate),
      };

      await publishSettingsFile(linkPath, '{"themeId":"created"}', { fsPromises: fakeFs });
      expect(JSON.parse(await fsPromises.readFile(missingTarget, 'utf8'))).toEqual({ themeId: 'created' });
    } finally {
      await fsPromises.rm(root, { recursive: true, force: true });
    }
  });

  it('resolves a dangling symlink hop relative to the physical directory behind a symlinked parent', async () => {
    const root = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'oc-publish-chained-dangling-'));
    try {
      const localDir = path.join(root, 'local');
      const sharedDir = path.join(root, 'shared');
      await fsPromises.mkdir(sharedDir, { recursive: true });
      await fsPromises.mkdir(localDir, { recursive: true });
      const physicalSharedDir = await fsPromises.realpath(sharedDir);

      if (!(await trySymlink(sharedDir, path.join(localDir, 'sub')))) {
        return;
      }
      await fsPromises.symlink('../target.json', path.join(sharedDir, 'x'), 'file');
      const localSettings = path.join(localDir, 'settings.json');
      await fsPromises.symlink('sub/x', localSettings, 'file');

      await publishSettingsFile(localSettings, '{"themeId":"chained-dangling"}');

      expect((await fsPromises.lstat(localSettings)).isSymbolicLink()).toBe(true);
      expect(JSON.parse(await fsPromises.readFile(path.join(root, 'target.json'), 'utf8'))).toEqual({
        themeId: 'chained-dangling',
      });
      expect(await fsPromises.realpath(sharedDir)).toBe(physicalSharedDir);
      await expect(fsPromises.access(path.join(localDir, 'target.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await fsPromises.rm(root, { recursive: true, force: true });
    }
  });

  it('rejects circular symlinks with ELOOP instead of looping indefinitely', async () => {
    const root = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'oc-publish-loop-'));
    try {
      const linkA = path.join(root, 'a.json');
      const linkB = path.join(root, 'b.json');
      const enoent = () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' });

      const fakeFs = {
        ...fsPromises,
        lstat: async () => ({ isSymbolicLink: () => true }),
        realpath: async () => {
          throw enoent();
        },
        readlink: async (candidate: string) => (candidate === linkA ? linkB : linkA),
      };

      await expect(publishSettingsFile(linkA, '{}', { fsPromises: fakeFs })).rejects.toMatchObject({ code: 'ELOOP' });
    } finally {
      await fsPromises.rm(root, { recursive: true, force: true });
    }
  });

  it('preserves real filesystem symlinks for both existing and dangling targets', async () => {
    const root = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'oc-publish-symlink-'));
    try {
      const sharedDir = path.join(root, 'shared');
      const localDir = path.join(root, 'local');
      await fsPromises.mkdir(sharedDir, { recursive: true });
      await fsPromises.mkdir(localDir, { recursive: true });

      const sharedPrefs = path.join(sharedDir, 'preferences.json');
      const localPrefs = path.join(localDir, 'preferences.json');
      await fsPromises.writeFile(sharedPrefs, '{"version":1,"fields":{"fontSize":{"value":100,"updatedAt":1}}}');

      if (!(await trySymlink(sharedPrefs, localPrefs))) {
        return;
      }

      const { replaceFile } = createSettingsFileReplace(fsPromises);
      const observed: Array<{ source: string; dest: string }> = [];
      await publishSettingsFile(localPrefs, '{"version":1,"fields":{"fontSize":{"value":125,"updatedAt":2}}}', {
        replaceFile: async (source, dest) => {
          observed.push({ source, dest });
          await replaceFile(source, dest);
        },
      });

      expect((await fsPromises.lstat(localPrefs)).isSymbolicLink()).toBe(true);
      expect(await fsPromises.realpath(localPrefs)).toBe(await fsPromises.realpath(sharedPrefs));
      expect(JSON.parse(await fsPromises.readFile(sharedPrefs, 'utf8'))).toEqual({
        version: 1,
        fields: { fontSize: { value: 125, updatedAt: 2 } },
      });
      expect(path.dirname(observed[0]?.source ?? '')).toBe(await fsPromises.realpath(sharedDir));

      const danglingTarget = path.join(root, 'new-shared', 'settings.json');
      const localSettings = path.join(localDir, 'settings.json');
      await fsPromises.symlink(danglingTarget, localSettings, 'file');
      await publishSettingsFile(localSettings, '{"themeId":"dangling-ok"}', { replaceFile });

      expect((await fsPromises.lstat(localSettings)).isSymbolicLink()).toBe(true);
      expect(JSON.parse(await fsPromises.readFile(danglingTarget, 'utf8'))).toEqual({ themeId: 'dangling-ok' });
    } finally {
      await fsPromises.rm(root, { recursive: true, force: true });
    }
  });
});
