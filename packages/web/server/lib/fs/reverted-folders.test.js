import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkRevertRestorePaths, readUntrackedFolders, removeRevertedFolders, revertedFoldersBodySchema } from './reverted-folders.js';

const TURN_START = 2_000;
const TURN_END = 3_000;
let repo;
let stamps;

// The folders, git and the removal are real; only timestamps come from `stamps`, so a test does not depend on how
// finely the file system's clock ticks (NTFS stamps everything within about 16 ms alike). Anything without a stamp
// was created during the reverted turn.
const stampedFs = {
  ...fsPromises,
  lstat: async (target) => {
    const stats = await fsPromises.lstat(target);
    const stamp = stamps.get(path.relative(repo, target)) ?? { birthtimeMs: TURN_START + 100, ctimeMs: TURN_START + 500 };
    return Object.assign(stats, stamp);
  },
};
const readGitIn = (directory) => async (args) => {
  try {
    return execFileSync('git', ['-C', directory, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
};
const depsFor = (directory) => ({ fsPromises: stampedFs, path, listUntrackedFolders: () => readUntrackedFolders(readGitIn(directory)) });

const exists = (relative) => fs.existsSync(path.join(repo, relative));
const write = (relative) => {
  fs.mkdirSync(path.dirname(path.join(repo, relative)), { recursive: true });
  fs.writeFileSync(path.join(repo, relative), 'x');
};
const revertDeletes = (...files) => {
  for (const relative of files) fs.rmSync(path.join(repo, relative));
};
const remove = (files, directory = repo, turns = [{ since: TURN_START, until: TURN_END }]) =>
  removeRevertedFolders({ directory, files, turns }, depsFor(directory));
const before = (relative) => stamps.set(relative, { birthtimeMs: TURN_START - 1_000, ctimeMs: TURN_START + 500 });

beforeEach(() => {
  repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'reverted-folders-')));
  execFileSync('git', ['init', '-q', repo]);
  fs.writeFileSync(path.join(repo, '.gitignore'), 'build/\nnode_modules/\n');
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

    await remove(['feature/a.txt', 'deep/x/y/y.txt']);

    expect(exists('feature')).toBe(false);
    expect(exists('deep')).toBe(false);
    expect(fs.existsSync(repo)).toBe(true);
  });

  it('removes the folders of deleted files that a restore made again after the turn', async () => {
    write('feature/a.txt');
    stamps.set('feature', { birthtimeMs: TURN_END + 5_000, ctimeMs: TURN_END + 5_500 });
    revertDeletes('feature/a.txt');

    await remove(['feature/a.txt']);

    expect(exists('feature')).toBe(false);
  });

  it('removes a folder the turn made with no file in it', async () => {
    fs.mkdirSync(path.join(repo, 'empty-dir/inner'), { recursive: true });

    expect(await remove([])).toEqual([path.join(repo, 'empty-dir')]);
    expect(exists('empty-dir')).toBe(false);
  });

  it('keeps an ignored export that the person saved during the turn', async () => {
    fs.appendFileSync(path.join(repo, '.gitignore'), 'exports/\n');
    write('exports/report.csv');

    expect(await remove([])).toEqual([]);
    expect(fs.readFileSync(path.join(repo, 'exports/report.csv'), 'utf8')).toBe('x');
  });

  it('keeps ignored build outputs and installed dependencies created during the turn', async () => {
    write('build/out/o.bin');
    write('node_modules/pkg/index.js');

    expect(await remove([])).toEqual([]);
    expect(exists('build/out/o.bin')).toBe(true);
    expect(exists('node_modules/pkg/index.js')).toBe(true);
  });

  it('removes an empty ignored directory tree', async () => {
    fs.mkdirSync(path.join(repo, 'build/out'), { recursive: true });

    expect(await remove([])).toEqual([path.join(repo, 'build')]);
  });

  it('keeps the parent and its ignored files when revert deletes the tracked file', async () => {
    fs.appendFileSync(path.join(repo, '.gitignore'), '__pycache__/\n');
    write('newpkg/a.py');
    write('newpkg/__pycache__/a.pyc');
    revertDeletes('newpkg/a.py');

    expect(await remove(['newpkg/a.py'])).toEqual([]);
    expect(exists('newpkg/__pycache__/a.pyc')).toBe(true);
  });

  it('keeps an ignored folder when a file arrives after the emptiness check', async () => {
    fs.mkdirSync(path.join(repo, 'build/out'), { recursive: true });
    const deps = depsFor(repo);
    const rmdir = async (target) => {
      if (target === path.join(repo, 'build/out')) write('build/out/late.bin');
      await fsPromises.rmdir(target);
    };

    expect(await removeRevertedFolders({ directory: repo, files: [], turns: [{ since: TURN_START, until: null }] }, {
      ...deps, fsPromises: { ...stampedFs, rmdir },
    })).toEqual([]);
    expect(exists('build/out/late.bin')).toBe(true);
  });

  it('keeps a directory tree containing even a dangling link', async () => {
    fs.mkdirSync(path.join(repo, 'build/out'), { recursive: true });
    fs.symlinkSync(path.join(repo, 'missing'), path.join(repo, 'build/out/link'), 'junction');

    expect(await remove([])).toEqual([]);
    expect(fs.lstatSync(path.join(repo, 'build/out/link')).isSymbolicLink()).toBe(true);
  });

  it('keeps what the person had before the turn or made after it', async () => {
    write('keep-empty/k.txt');
    before('keep-empty');
    write('build/old.bin');
    before('build/old.bin');
    write('node_modules/pkg/index.js');
    stamps.set('node_modules', { birthtimeMs: TURN_END + 1_000, ctimeMs: TURN_END + 1_500 });
    revertDeletes('keep-empty/k.txt');

    expect(await remove(['keep-empty/k.txt'])).toEqual([]);
    expect(exists('keep-empty')).toBe(true);
    expect(exists('build/old.bin')).toBe(true);
    expect(exists('node_modules/pkg/index.js')).toBe(true);
  });

  it('keeps what the person made between two reverted turns', async () => {
    write('data/dump.sql');
    write('node_modules/pkg/index.js');
    stamps.set('data', { birthtimeMs: TURN_END + 500, ctimeMs: TURN_END + 600 });
    stamps.set('node_modules', { birthtimeMs: TURN_END + 1_500, ctimeMs: TURN_END + 1_600 });
    fs.appendFileSync(path.join(repo, '.gitignore'), 'data/\n');
    const turns = [{ since: TURN_START, until: TURN_END }, { since: TURN_END + 2_000, until: TURN_END + 3_000 }];

    await remove([], repo, turns);

    expect(exists('data/dump.sql')).toBe(true);
    expect(exists('node_modules/pkg/index.js')).toBe(true);
  });

  it('keeps a folder the person made between turns once the turn\'s ignored folder inside it goes', async () => {
    fs.mkdirSync(path.join(repo, 'drafts/build/out'), { recursive: true });
    stamps.set('drafts', { birthtimeMs: TURN_END + 500, ctimeMs: TURN_END + 600 });
    const turns = [{ since: TURN_START, until: TURN_END }, { since: TURN_END + 2_000, until: TURN_END + 3_000 }];
    for (const made of [path.join('drafts', 'build'), path.join('drafts', 'build', 'out')]) stamps.set(made, { birthtimeMs: TURN_END + 2_500, ctimeMs: TURN_END + 2_600 });

    await remove([], repo, turns);

    expect(exists('drafts/build')).toBe(false);
    expect(exists('drafts')).toBe(true);
  });

  it('counts a turn the revert stopped as running until now', async () => {
    fs.mkdirSync(path.join(repo, 'build/out'), { recursive: true });
    stamps.set('build', { birthtimeMs: TURN_END + 5_000, ctimeMs: TURN_END + 5_500 });
    stamps.set(path.join('build', 'out'), { birthtimeMs: TURN_END + 5_000, ctimeMs: TURN_END + 5_500 });

    await remove([], repo, [{ since: TURN_START, until: null }]);

    expect(exists('build')).toBe(false);
  });

  it('keeps a folder that still holds files git does not ignore', async () => {
    write('notes/todo.md');
    write('src/main.txt');
    write('src/new.txt');
    revertDeletes('src/new.txt');

    expect(await remove(['src/new.txt'])).toEqual([]);
    expect(exists('notes/todo.md')).toBe(true);
    expect(exists('src/main.txt')).toBe(true);
  });

  it('reads paths from the repository root and stops at a project in a subfolder', async () => {
    write('app/feature/a.txt');
    revertDeletes('app/feature/a.txt');
    fs.mkdirSync(path.join(repo, 'outside-app'));
    const directory = path.join(repo, 'app');

    expect(await remove(['app/feature/a.txt'], directory)).toEqual([path.join(directory, 'feature')]);
    expect(fs.existsSync(directory)).toBe(true);
    expect(exists('outside-app')).toBe(true);
  });

  it('removes nothing where the file system reports no creation times', async () => {
    write('feature/a.txt');
    fs.mkdirSync(path.join(repo, 'empty-dir'));
    stamps.set('', { birthtimeMs: TURN_START + 500, ctimeMs: TURN_START + 500 });
    revertDeletes('feature/a.txt');

    expect(await remove(['feature/a.txt'])).toEqual([]);
    expect(exists('feature')).toBe(true);
    expect(exists('empty-dir')).toBe(true);
  });

  it('says so in the log when git cannot list the folders, and still clears emptied parents', async () => {
    write('feature/a.txt');
    fs.mkdirSync(path.join(repo, 'empty-dir'));
    revertDeletes('feature/a.txt');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const deps = { ...depsFor(repo), listUntrackedFolders: () => readUntrackedFolders(async () => null) };
      await removeRevertedFolders({ directory: repo, files: ['feature/a.txt'], turns: [{ since: TURN_START, until: TURN_END }] }, deps);
      expect(warn.mock.calls.length).toBe(1);
    } finally {
      warn.mockRestore();
    }
    expect(exists('feature')).toBe(false);
    expect(exists('empty-dir')).toBe(true);
  });

  it('does nothing outside a git repository', async () => {
    const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'reverted-folders-outside-')));
    try {
      fs.mkdirSync(path.join(outside, 'feature'));
      expect(await remove(['feature/a.txt'], outside)).toEqual([]);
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

      await remove(['link/sub/x.txt', path.join(outside, 'sub', 'x.txt')]);
      expect(fs.existsSync(path.join(outside, 'sub'))).toBe(true);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});

it('refuses to verify a restore when the target directory cannot be read', async () => {
  write('populated/kept.txt');
  const denied = Object.assign(new Error('Permission denied'), { code: 'EACCES' });
  const blockedFs = {
    ...stampedFs,
    readdir: async () => { throw denied; },
  };
  await expect(checkRevertRestorePaths(repo, ['populated'], { fsPromises: blockedFs, path })).rejects.toBe(denied);
  expect(exists('populated/kept.txt')).toBe(true);
});

describe('checkRevertRestorePaths', () => {
  it('checks repository-relative restore paths from a session in a subfolder', async () => {
    write('app/exports/report.csv');
    write('README.md');
    const directory = path.join(repo, 'app');

    expect(await checkRevertRestorePaths(directory, ['README.md', 'app/exports'], depsFor(directory))).toEqual({ collision: 'app/exports', paths: [] });
    expect(await checkRevertRestorePaths(directory, ['README.md', 'app/missing.txt'], depsFor(directory))).toEqual({
      collision: null,
      paths: ['readme.md', 'app/missing.txt'].map((file) => `${repo.split(path.sep).join('/').normalize('NFC').toLowerCase()}/${file}`),
    });
  });
});

describe('revertedFoldersBodySchema', () => {
  it('accepts file paths and the reverted turns, and refuses anything else', () => {
    const turns = [{ since: 5, until: 9 }, { since: 12, until: null }];
    expect(revertedFoldersBodySchema.safeParse({ files: ['a/b.txt'], turns }).data).toEqual({ files: ['a/b.txt'], turns });
    for (const body of [{ files: 'a/b.txt', turns }, { files: [1], turns }, { files: [], turns: [{ since: Number.NaN, until: 9 }] }, { files: [], turns: [] }, { files: [], since: 5, until: 9 }, null]) {
      expect(revertedFoldersBodySchema.safeParse(body).success).toBe(false);
    }
  });
});
