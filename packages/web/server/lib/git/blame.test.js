import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { getBlame } from './blame.js';
import { getStatus, runGitCommand } from './service.js';

const directories = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const git = async (directory, ...args) => {
  const result = await runGitCommand(directory, args);
  expect(result.success, result.stderr || result.message).toBe(true);
};

const repository = async (...initArgs) => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-blame-')));
  directories.push(root);
  await git(root, 'init', '-q', ...initArgs);
  await git(root, 'config', 'user.name', 'Ada');
  await git(root, 'config', 'user.email', 'ada@example.com');
  return root;
};

const commitFile = async (root, name, content, message) => {
  await fs.mkdir(path.dirname(path.join(root, name)), { recursive: true });
  await fs.writeFile(path.join(root, name), content);
  await git(root, 'add', '--', name);
  await git(root, 'commit', '-q', '-m', message);
};

describe('getBlame', () => {
  it('names the commit of each line and leaves uncommitted lines without one', async () => {
    const root = await repository();
    await commitFile(root, 'src/a.txt', 'one\ntwo\n', 'first');
    await commitFile(root, 'src/a.txt', 'one\nTWO\n', 'second');
    await fs.writeFile(path.join(root, 'src/a.txt'), 'one\nTWO\nthree\n');

    const blame = await getBlame(path.join(root, 'src'), 'a.txt');

    expect(blame.kind).toBe('blame');
    expect(blame.commits.map(({ author, summary }) => ({ author, summary }))).toEqual([
      { author: 'Ada', summary: 'first' },
      { author: 'Ada', summary: 'second' },
    ]);
    expect(blame.lines).toEqual([0, 1, -1]);
    expect(blame.commits[0].hash).toMatch(/^[0-9a-f]{40}$/);
    expect(blame.commits[0].authorTime).toBeGreaterThan(0);
  });

  it('blames the project file when the repository root has one of the same name', async () => {
    const root = await repository();
    await commitFile(root, 'package.json', '{}\n', 'root file');
    await commitFile(root, 'packages/app/package.json', '{}\n', 'project file');

    const blame = await getBlame(path.join(root, 'packages/app'), 'package.json');

    expect(blame.commits.map(({ summary }) => summary)).toEqual(['project file']);
  });

  it('reads the longer hashes of a SHA-256 repository', async () => {
    const root = await repository('--object-format=sha256');
    await commitFile(root, 'a.txt', 'one\n', 'first');

    const blame = await getBlame(root, 'a.txt');

    expect(blame.lines).toEqual([0]);
    expect(blame.commits[0].hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('reports untracked and oversized files instead of blaming them', async () => {
    const root = await repository();
    await commitFile(root, 'kept.txt', 'kept\n', 'first');
    await fs.writeFile(path.join(root, 'new.txt'), 'new\n');
    await fs.writeFile(path.join(root, 'big.txt'), 'x'.repeat(1_000_001));

    expect(await getBlame(root, 'new.txt')).toEqual({ kind: 'untracked' });
    expect(await getBlame(root, 'big.txt')).toEqual({ kind: 'too-large' });
  });

  it('rejects a path that is missing or outside the repository', async () => {
    const root = await repository();
    await commitFile(root, 'kept.txt', 'kept\n', 'first');

    await expect(getBlame(root, 'missing.txt')).rejects.toMatchObject({ code: 'path_not_found' });
    await expect(getBlame(root, '../outside.txt')).rejects.toMatchObject({ code: 'path_not_found' });
  });

  it('returns the exact text it blamed, including one that is not UTF-8', async () => {
    const root = await repository();
    await commitFile(root, 'a.txt', Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0d, 0x0a, 0x62, 0x0d, 0x0a]), 'first');

    const blame = await getBlame(root, 'a.txt');

    expect(blame.text).toBe('café\r\nb\r\n');
    expect(blame.lines).toEqual([0, 0]);
  });

  it('reads a file in a folder whose name starts with two dots', async () => {
    const root = await repository();
    await commitFile(root, '..config/settings.txt', 'one\n', 'first');
    expect((await getBlame(root, '..config/settings.txt')).lines).toHaveLength(1);
  });

  it('refuses a file reached through a folder link that leaves the repository', async () => {
    const root = await repository();
    await commitFile(root, 'src/a.txt', 'one\n', 'first');
    const outside = await repository();
    await commitFile(outside, 'secret.txt', 'secret\n', 'outside');
    await fs.writeFile(path.join(outside, 'big.txt'), 'x'.repeat(1_000_001));
    await fs.symlink(outside, path.join(root, 'linked'), 'junction');
    await fs.symlink(path.join(root, 'src'), path.join(root, 'inside'), 'junction');

    for (const name of ['secret.txt', 'big.txt', 'missing.txt']) {
      await expect(getBlame(root, `linked/${name}`)).rejects.toMatchObject({ code: 'path_not_found' });
    }
    expect((await getBlame(root, 'inside/a.txt')).commits.map(({ summary }) => summary)).toEqual(['first']);
  });

  it('stops at the line limit of a dense file', async () => {
    const root = await repository();
    await commitFile(root, 'dense.txt', '\n'.repeat(900_000), 'dense');
    await commitFile(root, 'full.txt', '\n'.repeat(50_000), 'full');

    expect(await getBlame(root, 'dense.txt')).toEqual({ kind: 'too-large' });
    expect((await getBlame(root, 'full.txt')).lines).toHaveLength(50_000);

    await fs.writeFile(path.join(root, 'full.txt'), `${'\n'.repeat(49_999)}x`);
    expect((await getBlame(root, 'full.txt')).lines).toHaveLength(50_000);
    await fs.writeFile(path.join(root, 'full.txt'), `${'\n'.repeat(50_000)}x`);
    expect(await getBlame(root, 'full.txt')).toEqual({ kind: 'too-large' });
  });

  it('refuses a folder swapped for an outside link after it was checked', async () => {
    const root = await repository();
    await commitFile(root, 'src/a.txt', 'one\n', 'first');
    const outside = await repository();
    await fs.writeFile(path.join(outside, 'a.txt'), 'secret\n');
    const open = fs.open;
    const swapped = vi.spyOn(fs, 'open').mockImplementationOnce(async (...args) => {
      await fs.rename(path.join(root, 'src'), path.join(root, 'moved'));
      await fs.symlink(outside, path.join(root, 'src'), 'junction');
      return open(...args);
    });
    try {
      await expect(getBlame(root, 'src/a.txt')).rejects.toMatchObject({ code: 'path_not_found' });
      expect(swapped).toHaveBeenCalledTimes(1);
    } finally {
      swapped.mockRestore();
    }
  });

  it('names nobody when a clean filter reorders the lines Git reads', async () => {
    const root = await repository();
    await commitFile(root, 'a.txt', 'a\n', 'first');
    await commitFile(root, 'a.txt', 'a\nb\n', 'second');
    await git(root, 'config', 'filter.sorted.clean', 'sort');
    await fs.writeFile(path.join(root, '.gitattributes'), 'a.txt filter=sorted\n');

    expect((await getBlame(root, 'a.txt')).lines).toEqual([0, 1]);
    await fs.writeFile(path.join(root, 'a.txt'), 'b\na\n');
    expect(await getBlame(root, 'a.txt')).toEqual({ kind: 'converted' });
  });

  it('compares history as stored, not through a textconv driver', async () => {
    const root = await repository();
    await commitFile(root, 'a.txt', 'one\ntwo\n', 'first');
    await git(root, 'config', 'diff.upper.textconv', 'tr a-z A-Z <');
    await fs.writeFile(path.join(root, '.gitattributes'), 'a.txt diff=upper\n');

    expect((await getBlame(root, 'a.txt')).lines).toEqual([0, 0]);
  });

  it('reads names and messages outside ASCII, and lines whose endings Git converts', async () => {
    const root = await repository();
    await git(root, 'config', 'user.name', 'Олена');
    await git(root, 'config', 'core.autocrlf', 'true');
    await commitFile(root, 'a.txt', 'є\r\nї\r\n', 'перший');

    const blame = await getBlame(root, 'a.txt');

    expect(blame.commits.map(({ author, summary }) => ({ author, summary }))).toEqual([{ author: 'Олена', summary: 'перший' }]);
    expect(blame.lines).toEqual([0, 0]);
    expect(blame.text).toBe('є\r\nї\r\n');
  });

  it('tells a file HEAD does not have from a Git command that failed', async () => {
    const root = await repository();
    await fs.writeFile(path.join(root, 'a.txt'), 'one\n');
    expect(await getBlame(root, 'a.txt')).toEqual({ kind: 'untracked' });

    await commitFile(root, 'a.txt', 'one\n', 'first');
    const { stdout } = await runGitCommand(root, ['rev-parse', 'HEAD^{tree}']);
    const tree = stdout.trim();
    await fs.rm(path.join(root, '.git/objects', tree.slice(0, 2), tree.slice(2)), { force: true });

    await expect(getBlame(root, 'a.txt')).rejects.toThrow();
  });

  it('never downloads history missing from a partial clone', async () => {
    const origin = await repository();
    await commitFile(origin, 'a.txt', 'one\n', 'first');
    await commitFile(origin, 'a.txt', 'one\ntwo\n', 'second');
    await git(origin, 'config', 'uploadpack.allowFilter', 'true');
    await git(origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
    const parent = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-blame-')));
    directories.push(parent);
    const clone = path.join(parent, 'clone');
    await git(parent, 'clone', '-q', '--filter=blob:none', `file://${origin}`, clone);
    const missing = async () => (await runGitCommand(clone, ['rev-list', '--objects', '--all', '--missing=print'], {
      env: { ...process.env, GIT_NO_LAZY_FETCH: '1' },
    })).stdout.split('\n').filter((line) => line.startsWith('?'));
    expect(await missing()).toHaveLength(1);

    await expect(getBlame(clone, 'a.txt')).rejects.toThrow();
    expect(await missing()).toHaveLength(1);
  });
});

it('status names the HEAD commit, so an amend that changes nothing else is visible', async () => {
  const root = await repository();
  expect((await getStatus(root)).headCommit).toBeNull();
  await commitFile(root, 'a.txt', 'one\n', 'first');
  const before = await getStatus(root);
  await git(root, 'commit', '-q', '--amend', '-m', 'renamed');
  const after = await getStatus(root);

  expect(before.headCommit).toMatch(/^[0-9a-f]{40}$/);
  expect(after.headCommit).not.toBe(before.headCommit);
  expect({ ...after, headCommit: null }).toEqual({ ...before, headCommit: null });
});
