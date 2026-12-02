import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { GIT_COMMON_DIR_ARGS, GIT_DIR_ARGS, isLinkedWorktreeAnswer, readIsLinkedWorktree } from './worktree-type.js';

const tempDirs = [];
const createTempDir = () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-worktree-type-')));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('isLinkedWorktreeAnswer', () => {
  it('reads the answer of a Git older than 2.31, which prints the flag back and relative paths', () => {
    // What git 2.26.2 prints for each of the two calls.
    const old = (value) => `--path-format=absolute\n${value}\n`;
    expect(isLinkedWorktreeAnswer('/repo', old('.git'), old('.git'))).toBe(false);
    expect(isLinkedWorktreeAnswer('/repo/apps/web', old('/repo/.git'), old('../../.git'))).toBe(false);
    expect(isLinkedWorktreeAnswer('/wt/apps/web', old('/repo/.git/worktrees/wt'), old('/repo/.git'))).toBe(true);
    expect(isLinkedWorktreeAnswer('/bare.git', old('.'), old('.'))).toBe(false);
  });

  it('keeps a path holding a newline whole', () => {
    expect(isLinkedWorktreeAnswer('/a\nb', '/a\nb/.git\n', '/a\nb/.git\n')).toBe(false);
    expect(isLinkedWorktreeAnswer('/wt', '/a\nb/.git/worktrees/wt\n', '/a\nb/.git\n')).toBe(true);
  });
});

describe('readIsLinkedWorktree', () => {
  it('resolves a relative answer of an old Git from the real folder when reached through a symlink', async () => {
    const repo = createTempDir();
    const folder = path.join(repo, 'apps', 'web');
    fs.mkdirSync(folder, { recursive: true });
    const link = path.join(createTempDir(), 'link');
    fs.symlinkSync(repo, link, process.platform === 'win32' ? 'junction' : 'dir');

    // Git 2.26 in link/apps/web: the Git directory as a real absolute path, the common one relative to the real folder.
    const answers = new Map([
      [GIT_DIR_ARGS, `--path-format=absolute\n${path.join(repo, '.git')}\n`],
      [GIT_COMMON_DIR_ARGS, '--path-format=absolute\n../../.git\n'],
    ]);
    await expect(readIsLinkedWorktree(path.join(link, 'apps', 'web'), async (args) => answers.get(args))).resolves.toBe(false);
  });

  it('compares absolute answers without reading the folder from disk', async () => {
    const spelled = [createTempDir(), 'missing', '..', 'linked'].join(path.sep);
    const answers = new Map([
      [GIT_DIR_ARGS, '/repo/.git/worktrees/linked\n'],
      [GIT_COMMON_DIR_ARGS, '/repo/.git\n'],
    ]);
    await expect(readIsLinkedWorktree(spelled, async (args) => answers.get(args))).resolves.toBe(true);
  });

  it('rejects when the folder is missing or Git fails', async () => {
    const missing = path.join(createTempDir(), 'missing');
    await expect(readIsLinkedWorktree(missing, async () => '.git\n')).rejects.toThrow();
    await expect(readIsLinkedWorktree(createTempDir(), async () => { throw new Error('not a git repository'); })).rejects.toThrow();
  });
});
