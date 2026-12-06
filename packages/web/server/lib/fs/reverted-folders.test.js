import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { removeRevertedFolders, revertedFoldersBodySchema } from './reverted-folders.js';

const TURN_START = 2_000;
let repo;
let stamps;

// The folders and their removal are real; only their timestamps come from `stamps`, so a test does not depend on
// how finely the file system's clock ticks (NTFS stamps everything within about 16 ms alike).
const stampedFs = {
  ...fsPromises,
  lstat: async (target) => {
    const stats = await fsPromises.lstat(target);
    const stamp = stamps.get(path.relative(repo, target)) ?? { birthtimeMs: TURN_START + 100, ctimeMs: TURN_START + 500 };
    return Object.assign(stats, stamp);
  },
};
const deps = { fsPromises: stampedFs, path };

const exists = (relative) => fs.existsSync(path.join(repo, relative));
const write = (relative) => {
  fs.mkdirSync(path.dirname(path.join(repo, relative)), { recursive: true });
  fs.writeFileSync(path.join(repo, relative), 'x');
};
const revertDeletes = (...files) => {
  for (const relative of files) fs.rmSync(path.join(repo, relative));
};
const remove = (files, directory = repo) => removeRevertedFolders({ directory, files, since: TURN_START }, deps);

beforeEach(() => {
  repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'reverted-folders-')));
  fs.mkdirSync(path.join(repo, '.git'));
  stamps = new Map();
});

afterEach(() => {
  fs.rmSync(repo, { recursive: true, force: true });
});

describe('removeRevertedFolders', () => {
  it('removes the empty folders the reverted turn created, up to the project folder', async () => {
    write('feature/a.txt');
    write('deep/x/y/y.txt');
    revertDeletes('feature/a.txt', 'deep/x/y/y.txt');

    const removed = await remove(['feature/a.txt', 'deep/x/y/y.txt']);

    expect(removed.map((folder) => path.relative(repo, folder))).toEqual(['feature', path.join('deep', 'x', 'y'), path.join('deep', 'x'), 'deep']);
    expect(exists('feature')).toBe(false);
    expect(exists('deep')).toBe(false);
    expect(fs.existsSync(repo)).toBe(true);
  });

  it('keeps an empty folder the person had before the turn', async () => {
    write('keep-empty/k.txt');
    stamps.set('keep-empty', { birthtimeMs: TURN_START - 1_000, ctimeMs: TURN_START + 500 });
    revertDeletes('keep-empty/k.txt');

    expect(await remove(['keep-empty/k.txt'])).toEqual([]);
    expect(exists('keep-empty')).toBe(true);
  });

  it('keeps a created folder that still holds files, ignored ones included', async () => {
    write('build/out/o.bin');
    write('build/a.txt');
    write('src/main.txt');
    write('src/new.txt');
    revertDeletes('build/a.txt', 'src/new.txt');

    expect(await remove(['build/a.txt', 'src/new.txt'])).toEqual([]);
    expect(exists('build/out/o.bin')).toBe(true);
    expect(exists('src/main.txt')).toBe(true);
  });

  it('reads paths from the repository root and stops at a project in a subfolder', async () => {
    write('app/feature/a.txt');
    revertDeletes('app/feature/a.txt');
    const directory = path.join(repo, 'app');

    expect(await remove(['app/feature/a.txt'], directory)).toEqual([path.join(directory, 'feature')]);
    expect(fs.existsSync(directory)).toBe(true);
  });

  it('keeps a folder whose creation time is unknown', async () => {
    write('feature/a.txt');
    write('zero/z.txt');
    stamps.set('feature', { birthtimeMs: TURN_START + 500, ctimeMs: TURN_START + 500 });
    stamps.set('zero', { birthtimeMs: 0, ctimeMs: TURN_START + 500 });
    revertDeletes('feature/a.txt', 'zero/z.txt');

    expect(await remove(['feature/a.txt', 'zero/z.txt'])).toEqual([]);
    expect(exists('feature')).toBe(true);
    expect(exists('zero')).toBe(true);
  });

  it('does nothing outside a git repository or outside the project folder', async () => {
    const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'reverted-folders-outside-')));
    try {
      fs.mkdirSync(path.join(outside, 'feature'));
      expect(await remove(['feature/a.txt'], outside)).toEqual([]);
      expect(fs.existsSync(path.join(outside, 'feature'))).toBe(true);

      fs.mkdirSync(path.join(repo, 'app'));
      fs.mkdirSync(path.join(repo, 'other'));
      expect(await remove(['other/a.txt', path.join(outside, 'feature', 'a.txt')], path.join(repo, 'app'))).toEqual([]);
      expect(exists('other')).toBe(true);
      expect(fs.existsSync(path.join(outside, 'feature'))).toBe(true);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it('stops at a link to a folder outside the project', async () => {
    const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'reverted-folders-link-')));
    try {
      fs.mkdirSync(path.join(outside, 'sub'));
      fs.symlinkSync(outside, path.join(repo, 'link'), 'junction');

      expect(await remove(['link/sub/x.txt'])).toEqual([]);
      expect(fs.existsSync(path.join(outside, 'sub'))).toBe(true);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe('revertedFoldersBodySchema', () => {
  it('accepts file paths and a start time, and refuses anything else', () => {
    expect(revertedFoldersBodySchema.safeParse({ files: ['a/b.txt'], since: 5 }).data).toEqual({ files: ['a/b.txt'], since: 5 });
    for (const body of [{ files: 'a/b.txt', since: 5 }, { files: [1], since: 5 }, { files: [], since: Number.NaN }, null]) {
      expect(revertedFoldersBodySchema.safeParse(body).success).toBe(false);
    }
  });
});
