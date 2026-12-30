import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { simpleGit } from 'simple-git';

import { createStashOperations } from './stash.js';
import { listStashesWithActions, stashDrop, stashPop } from './service.js';

const tempDirs = [];
const createTempDir = () => {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-stash-')));
  tempDirs.push(directory);
  return directory;
};

afterEach(() => {
  for (const directory of tempDirs.splice(0)) fs.rmSync(directory, { recursive: true, force: true });
});

const runGit = (cwd, args, env) => execFileSync('git', args, {
  cwd,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
  env: env ? { ...process.env, ...env } : process.env,
});

const createRepo = () => {
  const repo = createTempDir();
  runGit(repo, ['init', '-q', '-b', 'main']);
  runGit(repo, ['config', 'user.email', 'test@example.com']);
  runGit(repo, ['config', 'user.name', 'Test User']);
  fs.writeFileSync(path.join(repo, 'a.txt'), 'base\n');
  runGit(repo, ['add', '.']);
  runGit(repo, ['commit', '-qm', 'Initial commit']);
  const other = createTempDir();
  fs.rmSync(other, { recursive: true, force: true });
  runGit(repo, ['worktree', 'add', '-q', '-b', 'other-task', other, 'HEAD']);
  return { repo, other };
};

const pushStash = (directory, name, message = name) => {
  fs.writeFileSync(path.join(directory, name), `${name}\n`);
  runGit(directory, ['add', name]);
  runGit(directory, ['stash', 'push', '-q', '-u', '-m', message]);
  return runGit(directory, ['rev-parse', 'stash@{0}']).trim();
};

const listed = (repo) => runGit(repo, ['stash', 'list', '--format=%H %gs']).trim().split('\n').filter(Boolean);
const refExists = (repo) => {
  try {
    runGit(repo, ['rev-parse', '-q', '--verify', 'refs/stash']);
    return true;
  } catch {
    return false;
  }
};

const createOperations = ({ startGit: override, onRaw } = {}) => {
  const startGit = vi.fn(override ?? (async (directory, args) => spawn('git', args, { cwd: directory })));
  const operations = createStashOperations(async (directory) => {
    const git = simpleGit(directory);
    return {
      git: {
        raw: async (args) => {
          await onRaw?.(args);
          return git.raw(args);
        },
      },
    };
  }, startGit);
  return { operations, startGit };
};

const isSupportedGit = () => {
  try {
    const match = /^git version (\d+)\.(\d+)(?:\.(\d+))?/.exec(runGit(process.cwd(), ['--version']).trim());
    if (!match) return false;
    const [major, minor, patch] = [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
    return major > 2 || (major === 2 && (minor > 33 || (minor === 33 && patch >= 1)));
  } catch {
    return false;
  }
};

describe('stash operations by hash', () => {
  it('reports hash-action availability and drops or pops the only stash through a clean transaction', async () => {
    if (!isSupportedGit()) return;
    const { repo } = createRepo();
    const mine = pushStash(repo, 'mine.txt');

    await expect(listStashesWithActions(repo)).resolves.toMatchObject({
      stashes: [{ hash: mine, message: 'On main: mine.txt' }],
      hashActions: { available: true },
    });
    await expect(stashDrop(repo, { ref: mine })).resolves.toEqual({ success: true, ref: mine });
    expect(listed(repo)).toEqual([]);
    expect(refExists(repo)).toBe(false);

    const popped = pushStash(repo, 'popped.txt');
    await expect(stashPop(repo, { ref: popped })).resolves.toEqual({ success: true, ref: popped });
    expect(fs.readFileSync(path.join(repo, 'popped.txt'), 'utf8')).toBe('popped.txt\n');
    expect(listed(repo)).toEqual([]);
    expect(refExists(repo)).toBe(false);
  });

  it('reports why Drop and Pop are unavailable when several stashes are listed, while Apply still works', async () => {
    if (!isSupportedGit()) return;
    const { repo, other } = createRepo();
    const mine = pushStash(repo, 'mine.txt');
    pushStash(other, 'other.txt');

    await expect(listStashesWithActions(repo)).resolves.toMatchObject({
      hashActions: { available: false, reason: 'multiple-stashes' },
    });
    const { stashApply } = (await import('./service.js'));
    await expect(stashApply(repo, { ref: mine })).resolves.toMatchObject({ success: true });
    expect(fs.readFileSync(path.join(repo, 'mine.txt'), 'utf8')).toBe('mine.txt\n');
    expect(listed(repo)).toHaveLength(2);

    fs.rmSync(path.join(repo, 'mine.txt'));
    await expect(stashDrop(repo, { ref: mine })).rejects.toThrow('needs it to be the only stash listed');
    await expect(stashPop(repo, { ref: mine })).rejects.toThrow('nothing was applied and the stash is still listed');
    expect(fs.existsSync(path.join(repo, 'mine.txt'))).toBe(false);
    expect(listed(repo)).toHaveLength(2);
  });

  it.each([
    ['git before 2.33.1', 'git version 2.33.0', 'git-too-old', '2.33.0'],
    ['an unreadable git version', 'not-a-git-version', 'git-version-unknown', undefined],
  ])('refuses Drop and Pop by hash on %s before applying or changing the list', async (_name, version, reason, reportedVersion) => {
    if (process.platform === 'win32') return;
    const { repo } = createRepo();
    const mine = pushStash(repo, 'mine.txt');
    const { operations, startGit } = createOperations({
      startGit: async (directory, args) => args[0] === 'version'
        ? spawn('sh', ['-c', `echo '${version}'`])
        : spawn('git', args, { cwd: directory }),
    });

    const listedState = await operations.listStashesWithActions(repo);
    if (reportedVersion) expect(listedState.hashActions).toEqual({ available: false, reason, version: reportedVersion });
    else expect(listedState.hashActions).toEqual({ available: false, reason });
    startGit.mockClear();
    await expect(operations.stashDrop(repo, { ref: mine })).rejects.toThrow('needs Git 2.33.1 or later');
    await expect(operations.stashPop(repo, { ref: mine })).rejects.toThrow('needs Git 2.33.1 or later');
    expect(startGit.mock.calls.every(([, args]) => args[0] === 'version')).toBe(true);
    expect(fs.existsSync(path.join(repo, 'mine.txt'))).toBe(false);
    expect(listed(repo)).toEqual([`${mine} On main: mine.txt`]);
  });

  it('runs one prepared ref transaction and leaves the stash listed when the hook refuses it', async () => {
    if (process.platform === 'win32' || !isSupportedGit()) return;
    const { repo } = createRepo();
    const accepted = pushStash(repo, 'accepted.txt');
    const hookDir = createTempDir();
    const hookLog = path.join(hookDir, 'hook-calls.txt');
    const hook = path.join(hookDir, 'reference-transaction');
    fs.writeFileSync(hook, `#!/bin/sh\necho "$1 $(cat)" >> '${hookLog}'\nexit 0\n`, { mode: 0o755 });
    runGit(repo, ['config', 'core.hooksPath', hookDir]);

    await expect(createOperations().operations.stashDrop(repo, { ref: accepted })).resolves.toEqual({ success: true, ref: accepted });
    expect(listed(repo)).toEqual([]);
    expect(fs.readFileSync(hookLog, 'utf8')).toMatch(new RegExp(`prepared [0-9a-f]+ 0{40} refs/stash\\ncommitted [0-9a-f]+ 0{40} refs/stash`));

    const refused = pushStash(repo, 'refused.txt');
    fs.writeFileSync(hook, `#!/bin/sh\ninput=$(cat)\necho "$1 $input" >> '${hookLog}'\nif [ "$1" = prepared ] && printf '%s' "$input" | grep -q 'refs/stash' ; then exit 1; fi\nexit 0\n`, { mode: 0o755 });
    await expect(createOperations().operations.stashDrop(repo, { ref: refused })).rejects.toThrow('Could not confirm the stash was dropped');
    expect(listed(repo)).toEqual([`${refused} On main: refused.txt`]);
    expect(refExists(repo)).toBe(true);
    expect(fs.readFileSync(hookLog, 'utf8')).toContain('aborted');
  });

  it('rechecks the list while the ref transaction holds the lock and keeps entries stored under the same commit', async () => {
    if (!isSupportedGit()) return;
    const { repo, other } = createRepo();
    const mine = pushStash(repo, 'mine.txt');
    let raced = false;
    let foreign = '';
    const { operations } = createOperations({
      startGit: async (directory, args) => {
        if (args[0] === 'update-ref' && !raced) {
          raced = true;
          foreign = pushStash(other, 'other.txt');
          runGit(repo, ['stash', 'store', '-m', 'On main: another label', mine]);
        }
        return spawn('git', args, { cwd: directory });
      },
    });

    await expect(operations.stashDrop(repo, { ref: mine })).rejects.toThrow('The stash list changed while this stash was being dropped');
    expect(raced).toBe(true);
    expect(listed(repo)).toEqual([
      `${mine} On main: another label`,
      `${foreign} On other-task: other.txt`,
      `${mine} On main: mine.txt`,
    ]);
    expect(refExists(repo)).toBe(true);
  });

  it('keeps another worktree stash added before the lock and refuses to overwrite it', async () => {
    if (!isSupportedGit()) return;
    const { repo, other } = createRepo();
    const mine = pushStash(repo, 'mine.txt');
    let foreign = '';
    let raced = false;
    const { operations } = createOperations({
      startGit: async (directory, args) => {
        if (args[0] === 'update-ref' && !raced) {
          raced = true;
          foreign = pushStash(other, 'foreign.txt');
        }
        return spawn('git', args, { cwd: directory });
      },
    });

    await expect(operations.stashDrop(repo, { ref: mine })).rejects.toThrow('The stash list changed while this stash was being dropped');
    expect(raced).toBe(true);
    expect(listed(repo)).toEqual([`${foreign} On other-task: foreign.txt`, `${mine} On main: mine.txt`]);
    expect(fs.existsSync(path.join(repo, 'mine.txt'))).toBe(false);
    expect(fs.existsSync(path.join(other, 'foreign.txt'))).toBe(false);
  });

  it('holds the ref lock while rechecking so a concurrent stash push cannot change the list or lose its files', async () => {
    if (!isSupportedGit()) return;
    const { repo, other } = createRepo();
    const mine = pushStash(repo, 'mine.txt');
    let listCalls = 0;
    let blocked = false;
    const { operations } = createOperations({
      onRaw: async (args) => {
        if (args[0] !== 'stash' || args[1] !== 'list') return;
        listCalls += 1;
        if (listCalls !== 2) return;
        fs.writeFileSync(path.join(other, 'late.txt'), 'late\n');
        expect(() => runGit(other, ['stash', 'push', '-u', '-m', 'late'])).toThrow();
        blocked = true;
      },
    });

    await expect(operations.stashDrop(repo, { ref: mine })).resolves.toEqual({ success: true, ref: mine });
    expect(blocked).toBe(true);
    expect(fs.readFileSync(path.join(other, 'late.txt'), 'utf8')).toBe('late\n');
    expect(listed(repo)).toEqual([]);
    expect(refExists(repo)).toBe(false);
  });

  it('leaves both stashes listed without applying when a foreign stash lands before the pop lock', async () => {
    if (!isSupportedGit()) return;
    const { repo, other } = createRepo();
    const mine = pushStash(repo, 'mine.txt');
    let foreign = '';
    let raced = false;
    const { operations } = createOperations({
      startGit: async (directory, args) => {
        if (args[0] === 'update-ref' && !raced) {
          raced = true;
          foreign = pushStash(other, 'foreign.txt');
        }
        return spawn('git', args, { cwd: directory });
      },
    });

    const failure = await operations.stashPop(repo, { ref: mine }).catch((error) => error);
    expect(raced).toBe(true);
    expect(failure).toBeInstanceOf(Error);
    expect(failure.applied).toBeUndefined();
    expect(fs.existsSync(path.join(repo, 'mine.txt'))).toBe(false);
    expect(fs.existsSync(path.join(other, 'foreign.txt'))).toBe(false);
    expect(listed(repo)).toEqual([`${foreign} On other-task: foreign.txt`, `${mine} On main: mine.txt`]);
  });

  it('leaves the stash and worktree intact when the pop transaction hook refuses to prepare', async () => {
    if (process.platform === 'win32' || !isSupportedGit()) return;
    const { repo } = createRepo();
    const mine = pushStash(repo, 'mine.txt');
    const hookDir = createTempDir();
    fs.writeFileSync(path.join(hookDir, 'reference-transaction'), '#!/bin/sh\nif [ "$1" = prepared ] && grep -q \'refs/stash\' ; then exit 1; fi\nexit 0\n', { mode: 0o755 });
    runGit(repo, ['config', 'core.hooksPath', hookDir]);

    const failure = await createOperations().operations.stashPop(repo, { ref: mine }).catch((error) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure.applied).toBeUndefined();
    expect(fs.existsSync(path.join(repo, 'mine.txt'))).toBe(false);
    expect(listed(repo)).toEqual([`${mine} On main: mine.txt`]);
    expect(refExists(repo)).toBe(true);
  });

  it.each(['stashDrop', 'stashPop'])('reports success for %s when the committed hook takes longer than a second', async (operation) => {
    if (process.platform === 'win32' || !isSupportedGit()) return;
    const { repo } = createRepo();
    const mine = pushStash(repo, 'mine.txt');
    const hookDir = createTempDir();
    const finished = path.join(hookDir, 'finished');
    fs.writeFileSync(path.join(hookDir, 'reference-transaction'), '#!/bin/sh\nif [ "$1" = committed ] && grep -q \'refs/stash\'; then sleep 1.5; touch "${0%/*}/finished"; fi\n', { mode: 0o755 });
    runGit(repo, ['config', 'core.hooksPath', hookDir]);

    await expect(createOperations().operations[operation](repo, { ref: mine })).resolves.toEqual({ success: true, ref: mine });
    expect(listed(repo)).toEqual([]);
    expect(fs.existsSync(finished)).toBe(true);
    expect(fs.existsSync(path.join(repo, 'mine.txt'))).toBe(operation === 'stashPop');
  });

  it('holds the shared stash lock before applying so a concurrent pop in another worktree cannot apply', async () => {
    if (!isSupportedGit()) return;
    const { repo, other } = createRepo();
    const mine = pushStash(repo, 'mine.txt');
    const applying = Promise.withResolvers();
    const releaseApply = Promise.withResolvers();
    const first = createOperations({
      onRaw: async ([command, action]) => {
        if (command !== 'stash' || action !== 'apply') return;
        applying.resolve();
        await releaseApply.promise;
      },
    }).operations.stashPop(repo, { ref: mine });
    try {
      await Promise.race([applying.promise, first]);
      await expect(createOperations().operations.stashPop(other, { ref: mine })).rejects.toThrow();
      expect(fs.existsSync(path.join(other, 'mine.txt'))).toBe(false);
    } finally {
      releaseApply.resolve();
      await first;
    }
    expect(fs.readFileSync(path.join(repo, 'mine.txt'), 'utf8')).toBe('mine.txt\n');
    expect(listed(repo)).toEqual([]);
  });

  it('keeps the stash when applying restores tracked files but cannot restore an untracked file', async () => {
    if (!isSupportedGit()) return;
    const { repo } = createRepo();
    fs.writeFileSync(path.join(repo, 'a.txt'), 'stashed tracked edit\n');
    fs.writeFileSync(path.join(repo, 'collision.txt'), 'stashed untracked file\n');
    runGit(repo, ['stash', 'push', '-qu', '-m', 'partial apply']);
    const mine = runGit(repo, ['rev-parse', 'refs/stash']).trim();
    fs.writeFileSync(path.join(repo, 'collision.txt'), 'current untracked file\n');
    let attempts = 0;
    const { operations } = createOperations({
      onRaw: ([command, action]) => {
        if (command === 'stash' && action === 'apply') attempts += 1;
      },
    });
    await expect(operations.stashPop(repo, { ref: mine })).rejects.toThrow();
    expect(attempts).toBe(1);
    expect(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8')).toBe('stashed tracked edit\n');
    expect(fs.readFileSync(path.join(repo, 'collision.txt'), 'utf8')).toBe('current untracked file\n');
    expect(listed(repo)).toEqual([`${mine} On main: partial apply`]);
  });
});
