import childProcess, { execFileSync, spawn, spawnSync } from 'node:child_process';
import events from 'node:events';
import { closeSync, constants, mkdtempSync, openSync } from 'node:fs';
import fs from 'node:fs/promises';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { gitAnswer, isGitIgnored, listIgnoredPaths, listIgnoredPathsWithin } from './ignored-paths.js';
import { runGitCommand } from './service.js';

const directories = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const git = async (directory, ...args) => {
  const result = await runGitCommand(directory, args);
  expect(result.success, result.stderr || result.message).toBe(true);
};

const repository = async (gitignore, files, tracked) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-ignored-paths-'));
  directories.push(root);
  await git(root, 'init', '-q');
  await fs.writeFile(path.join(root, '.gitignore'), gitignore);
  for (const file of files) {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), '');
  }
  await git(root, 'add', '-f', '--', '.gitignore', ...tracked.map((file) => `:(literal)${file}`));
  return root;
};

const readGitIn = (root) => async (args, input) => gitAnswer(await runGitCommand(root, args, { input }));

describe('ignored paths', () => {
  it('names each ignored file by its own name and leaves out tracked files and folders that hold them', async () => {
    const root = await repository('page*.ts\n*.env\n*.log\nignored/\nvendored/\n', [
      'page1.ts', 'page[1].ts', 'secrets1.env', 'secrets[1].env', 'é.log', ' lead.log',
      'kept[1].log', 'b[u]ild/only.log', 'ignored/x.txt', 'vendored/kept.txt', 'visible.txt',
    ], ['page1.ts', 'secrets1.env', 'kept[1].log', 'vendored/kept.txt']);
    const names = (await fs.readdir(root)).filter((name) => name !== '.git');

    expect((await listIgnoredPaths(readGitIn(root), names)).sort()).toEqual([' lead.log', 'ignored', 'page[1].ts', 'secrets[1].env', 'é.log']);
    expect(await isGitIgnored(runGitCommand, root, 'b[u]ild/only.log')).toBe(true);
    expect(await isGitIgnored(runGitCommand, path.join(root, 'b[u]ild'), 'only.log')).toBe(true);
    expect(await isGitIgnored(runGitCommand, root, 'secrets1.env')).toBe(false);
    await fs.rm(path.join(root, 'secrets[1].env'));
    expect(await isGitIgnored(runGitCommand, root, 'secrets[1].env')).toBe(true);
  });

  it.runIf(process.platform !== 'win32')('names ignored files that git quotes or reads as pathspec magic', async () => {
    const names = ['back\\slash.log', 'backslash.log', 'q"uote.log', 'line\nbreak.log', ':!x.log', 'visible.txt'];
    const root = await repository('*.log\n', names, ['backslash.log']);

    expect((await listIgnoredPaths(readGitIn(root), names)).sort()).toEqual([':!x.log', 'back\\slash.log', 'line\nbreak.log', 'q"uote.log']);
  });

  it('keeps tracked bracket names visible and finds a late ignored name with bounded literal Git calls', async () => {
    const tracked = Array.from({ length: 300 }, (_, index) => `config-${index}-${'x'.repeat(128)}[1].env`);
    const lookalike = 'late1.env';
    const ignored = 'late[1].env';
    const root = await repository('*.env\n', [], []);
    for (const name of [...tracked, lookalike]) await fs.writeFile(path.join(root, name), '');
    await git(root, 'add', '-f', '--', '.');
    await fs.writeFile(path.join(root, ignored), '');
    const literalReads = { ignored: [], tracked: [] };

    const result = await listIgnoredPathsWithin((args, options) => {
      if (args[0] === 'ls-files' && args.some((arg) => arg.startsWith(':(literal)'))) {
        literalReads[args.includes('--others') ? 'ignored' : 'tracked'].push(args);
      }
      return runGitCommand(root, args, { ...options, local: true });
    }, [...tracked, ignored, lookalike], 10_000);

    expect(result).toEqual([ignored]);
    for (const reads of Object.values(literalReads)) {
      expect(reads.length).toBeGreaterThan(1);
      expect(reads.length).toBeLessThanOrEqual(10);
      for (const args of reads) expect(Buffer.byteLength(args.join(' '))).toBeLessThan(16_384);
    }
  }, 30_000);

  it('applies a .gitignore that only the index holds, in a folder a sparse checkout leaves out', async () => {
    const masked = process.platform === 'win32' ? 'other' : 'line\nbreak';
    const root = await repository('*.env\n', ['local1.env', 'in/local1.env'], ['local1.env', 'in/local1.env']);
    await fs.mkdir(path.join(root, 'out/sub'), { recursive: true });
    await fs.writeFile(path.join(root, 'out/.gitignore'), '*.log\n!keep\\[1\\].env\n');
    for (const name of ['local1.log', 'tracked[1].log', `${masked}1.log`, 'keep1.env', 'sub/keep1.env']) await fs.writeFile(path.join(root, 'out', name), '');
    await git(root, 'add', '-f', 'out');
    await git(root, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Init');
    await git(root, 'sparse-checkout', 'set', '--no-cone', '/*', '!/out/');
    await expect(fs.access(path.join(root, 'out/.gitignore'))).rejects.toThrow();
    await fs.mkdir(path.join(root, 'out/sub'), { recursive: true });
    for (const name of ['local.log', `${masked}[1].log`]) await fs.writeFile(path.join(root, 'out', name), '');

    expect(await listIgnoredPaths(readGitIn(path.join(root, 'out')), ['local.log', `${masked}[1].log`])).toEqual(['local.log', `${masked}[1].log`]);
    expect(await isGitIgnored(runGitCommand, root, 'out/local[1].log')).toBe(true);
    expect(await isGitIgnored(runGitCommand, path.join(root, 'out'), 'local[1].log')).toBe(true);
    expect(await isGitIgnored(runGitCommand, path.join(root, 'out/sub'), 'local[1].log')).toBe(true);
    expect(await isGitIgnored(runGitCommand, root, 'out/local1.log')).toBe(false);
    expect(await isGitIgnored(runGitCommand, root, 'out/tracked[1].log')).toBe(false);
    expect(await isGitIgnored(runGitCommand, root, 'out/keep[1].env')).toBe(false);
    expect(await isGitIgnored(runGitCommand, path.join(root, 'out/sub'), 'keep[1].env')).toBe(false);
    expect(await listIgnoredPaths(readGitIn(path.join(root, 'in')), ['local[1].env'])).toEqual(['local[1].env']);
  });

  it.runIf(process.platform !== 'win32')('keeps visible sparse files even when their clean filter or file contents would fail an index update', async () => {
    const root = await repository('', ['out/filter1.env', 'out/unreadable1.env', 'out/hidden/file1.env'], []);
    await fs.writeFile(path.join(root, 'out/.gitignore'), 'hidden/\n');
    await fs.writeFile(path.join(root, '.gitattributes'), 'out/filter* filter=fixture\n');
    await git(root, 'add', '-f', '--', '.');
    await git(root, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Init');
    await git(root, 'sparse-checkout', 'set', '--no-cone', '/*', '!/out/');
    await expect(fs.access(path.join(root, 'out/.gitignore'))).rejects.toThrow();
    await git(root, 'config', 'filter.fixture.clean', 'touch .git/clean-ran && cat');
    await git(root, 'config', 'add.ignoreErrors', 'true');
    await fs.mkdir(path.join(root, 'out/hidden'), { recursive: true });
    const unreadable = 'out/unreadable[1].env';
    const visible = ['out/filter[1].env', unreadable];
    const ignored = 'out/hidden/file[1].env';
    for (const file of [...visible, ignored]) await fs.writeFile(path.join(root, file), 'fixture');
    await fs.chmod(path.join(root, unreadable), 0);

    expect(await listIgnoredPathsWithin((args, options) => runGitCommand(root, args, options), [...visible, ignored], 0)).toEqual([ignored]);
    expect(await isGitIgnored(runGitCommand, root, unreadable)).toBe(false);
    await expect(fs.access(path.join(root, '.git/clean-ran'))).rejects.toThrow();
  });

  it('checks a path below a rule only the index holds while another git command holds the index lock, without the repository\'s hooks, and leaves the index as it was', async () => {
    const root = await repository('*.env\n', ['local1.env'], ['local1.env']);
    await fs.mkdir(path.join(root, 'out'));
    await fs.writeFile(path.join(root, 'out/.gitignore'), '*.log\n');
    await fs.writeFile(path.join(root, 'out/local1.log'), '');
    await git(root, 'add', '-f', 'out');
    await git(root, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Init');
    await git(root, 'sparse-checkout', 'set', '--no-cone', '/*', '!/out/');
    await git(root, 'config', 'splitIndex.maxPercentChange', '100');
    await git(root, 'update-index', '--split-index');
    await fs.writeFile(path.join(root, 'staged'), '');
    await git(root, 'add', 'staged');
    for (const [key, value] of [['core.untrackedCache', 'true'], ['splitIndex.maxPercentChange', '0'], ['splitIndex.sharedIndexExpire', 'now']]) await git(root, 'config', key, value);
    const hookRan = path.join(root, 'hook-ran');
    await fs.writeFile(path.join(root, '.git/hooks/post-index-change'), `#!/bin/sh\ntouch '${hookRan}'\n`, { mode: 0o755 });
    await fs.writeFile(path.join(root, '.git/index.lock'), 'held');
    const copies = new Set();
    const runGit = (cwd, args, options) => {
      if (options.indexFile) copies.add(path.dirname(options.indexFile));
      return runGitCommand(cwd, args, options);
    };

    vi.stubEnv('GIT_LITERAL_PATHSPECS', '1');
    expect(await isGitIgnored(runGit, root, 'out/local[1].log')).toBe(true);
    expect(await isGitIgnored(runGit, root, 'local[1].env')).toBe(true);
    expect(await fs.readFile(path.join(root, '.git/index.lock'), 'utf8')).toBe('held');
    await expect(fs.access(hookRan)).rejects.toThrow();
    expect((await runGitCommand(root, ['ls-files', '--error-unmatch', 'staged'])).stdout).toBe('staged\n');
    expect(copies.size).toBe(1);
    const [copy] = copies;
    await expect(fs.access(copy)).rejects.toThrow();
  });

  it('hides an existing file below an ignored folder that a rule only the index holds names, and keeps its tracked twin, also for lookups at once with a fractional time limit', async () => {
    const root = path.join(await repository('', [], []), process.platform === 'win32' ? 'checkout' : 'check\nout');
    await git(path.dirname(root), 'init', '-q', root);
    await fs.mkdir(path.join(root, 'out/hidden'), { recursive: true });
    await fs.writeFile(path.join(root, 'out/.gitignore'), 'hidden/\n');
    await fs.writeFile(path.join(root, 'out/hidden/file1.env'), '');
    await git(root, 'add', '-f', 'out');
    await git(root, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Init');
    await git(root, 'sparse-checkout', 'set', '--no-cone', '/*', '!/out/');
    await fs.mkdir(path.join(root, 'out/hidden'), { recursive: true });
    for (const name of ['file1.env', 'file[1].env', 'plain.env']) await fs.writeFile(path.join(root, 'out/hidden', name), '');
    const folder = path.join(root, 'out/hidden');
    const list = (timeoutMs = 0) => listIgnoredPathsWithin((args, options) => runGitCommand(folder, args, options), ['file1.env', 'file[1].env', 'plain.env'], timeoutMs);

    expect(await list()).toEqual(['plain.env', 'file[1].env']);
    expect(await Promise.all([list(30_000.5), list(30_000.5)])).toEqual([['plain.env', 'file[1].env'], ['plain.env', 'file[1].env']]);
    vi.stubEnv(process.platform === 'win32' ? 'TEMP' : 'TMPDIR', path.join(root, 'missing'));
    expect(await list()).toEqual(['plain.env']);
  });

  it('applies a rule only the index holds in a linked worktree whose bare repository git may use only when it is named', async () => {
    const source = await repository('', ['out/hidden/file1.env'], ['out/hidden/file1.env']);
    await fs.writeFile(path.join(source, 'out/.gitignore'), 'hidden/\n');
    await git(source, 'add', '-f', 'out/.gitignore');
    await git(source, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Init');
    const bare = `${source}-bare.git`;
    const worktree = `${source}-worktree`;
    directories.push(bare, worktree);
    await git(source, 'clone', '-q', '--bare', source, bare);
    await git(source, `--git-dir=${bare}`, 'worktree', 'add', '-q', worktree);
    await git(worktree, 'sparse-checkout', 'set', '--no-cone', '/*', '!/out/');
    await fs.mkdir(path.join(worktree, 'out/hidden'), { recursive: true });
    for (const name of ['file1.env', 'file[1].env']) await fs.writeFile(path.join(worktree, 'out/hidden', name), '');
    const config = path.join(source, 'protected.gitconfig');
    await fs.writeFile(config, '[safe]\n\tbareRepository = explicit\n');
    vi.stubEnv('GIT_CONFIG_GLOBAL', config);
    const folder = path.join(worktree, 'out/hidden');
    expect(await listIgnoredPathsWithin((args, options) => runGitCommand(folder, args, options), ['file1.env', 'file[1].env'], 0)).toEqual(['file[1].env']);
  });

  it('answers within its time limit when Git never starts', async () => {
    const started = Date.now();
    expect(await listIgnoredPathsWithin(() => new Promise(() => {}), ['a[1].log'], 50)).toEqual([]);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  const stalledIndexes = async (count) => {
    const root = await repository('', [], []);
    const fifos = Array.from({ length: count }, (_, index) => path.join(root, `stalled-${index}-index`));
    for (const fifo of fifos) execFileSync('mkfifo', [fifo]);
    await fs.writeFile(path.join(root, 'healthy-index'), '');
    const temporary = path.join(root, 'tmp');
    await fs.mkdir(temporary);
    vi.stubEnv('TMPDIR', temporary);
    const copies = vi.spyOn(fs, 'mkdtemp');
    const lookup = (common, index, timeoutMs, signal, update = async () => ({ exitCode: 0, stdout: '' })) => listIgnoredPathsWithin(async (args, options) => {
      const asked = { '--show-toplevel': root, '--show-prefix': '', '--git-path': path.basename(index), '--path-format=absolute': common };
      if (args[0] === 'rev-parse') return { exitCode: 0, stdout: `${asked[args[1]]}\n`, stderr: '' };
      if (args.includes('update-index')) return update(options);
      if (options.indexFile) return { exitCode: 0, stdout: './out/a[1].log\0' };
      if (args.at(-1) === './out/a[1].log') return { exitCode: 0, stdout: 'out/a1.log\0' };
      const stdout = args[0] === 'check-ignore' ? './b.log\0' : args.includes('-t') ? 'S out/.gitignore\0' : '';
      return { exitCode: 0, stdout, stderr: '' };
    }, ['b.log', 'out/a[1].log'], timeoutMs, signal);
    const healthy = () => lookup(path.join(path.dirname(root), 'healthy/.git'), path.join(root, 'healthy-index'), 10_000);
    const copiesStarted = async (count) => { while (copies.mock.calls.length < count) await fs.stat(root); };
    const release = async () => {
      for (const fifo of fifos) {
        execFileSync('ln', [fifo, `${fifo}-held`]);
        await fs.rm(fifo);
        await fs.writeFile(fifo, '');
        try {
          closeSync(openSync(`${fifo}-held`, constants.O_WRONLY | constants.O_NONBLOCK));
        } catch (error) {
          if (error.code !== 'ENXIO') throw error;
        }
      }
    };
    return { root, fifos, copies, lookup, healthy, copiesStarted, release, temporary };
  };
  const both = ['b.log', 'out/a[1].log'];
  const running = (pid) => {
    const state = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }).stdout.trim();
    return state !== '' && !state.startsWith('Z');
  };

  it('does not treat a failed scratch index update as an ignore match', async () => {
    const { root, lookup } = await stalledIndexes(0);
    const failedUpdate = async () => ({ exitCode: 1, stdout: '' });
    expect(await lookup(path.join(root, '.git'), path.join(root, 'healthy-index'), 0, undefined, failedUpdate)).toEqual(['b.log']);
  });

  it.runIf(process.platform !== 'win32')('copies an index outside the server, so stalled copies of more repositories than it has file workers leave a healthy repository and other file reads answering', async () => {
    const workers = Number(process.env.UV_THREADPOOL_SIZE || 4);
    const { root, fifos, copies, lookup, healthy, copiesStarted, release } = await stalledIndexes(workers + 1);
    const stalled = fifos.map((fifo, index) => lookup(path.join(path.dirname(root), `stalled-${index}/.git`), fifo, 10_000));
    try {
      await copiesStarted(workers + 1);
      expect(await healthy()).toEqual(both);
      expect((await fs.stat(root)).isDirectory()).toBe(true);
    } finally {
      await release();
    }
    expect(await Promise.all(stalled)).toEqual(Array(workers + 1).fill(both));
    expect(copies).toHaveBeenCalledTimes(workers + 2);
  });

  it.runIf(process.platform !== 'win32')('starts no copier when its temporary folder arrives after the time limit', async () => {
    const { root, copies, lookup, release } = await stalledIndexes(0);
    let finishMaking = () => {};
    copies.mockImplementationOnce((prefix) => new Promise((resolve) => { finishMaking = () => resolve(mkdtempSync(prefix)); }));
    const spawned = vi.spyOn(childProcess, 'spawn');
    syncBuiltinESMExports();
    const copiers = () => spawned.mock.calls.filter(([, args]) => args.some((arg) => arg.includes('copyFile(process.argv'))).length;
    try {
      expect(await lookup(path.join(root, '.git'), path.join(root, 'healthy-index'), 100)).toEqual(['b.log']);
      finishMaking();
      while ((await fs.readdir(path.join(root, 'tmp'))).length > 0) await fs.stat(root);
      expect(copiers()).toBe(0);
    } finally {
      spawned.mockRestore();
      syncBuiltinESMExports();
      await release();
    }
  });

  it.runIf(process.platform !== 'win32')('drops a failed removal of the folder of a copy that ran out of time without an unhandled rejection', async () => {
    const { root, fifos, lookup, release } = await stalledIndexes(1);
    const removals = vi.spyOn(fs, 'rm').mockRejectedValue(Object.assign(new Error('denied'), { code: 'EACCES' }));
    const rejections = [];
    const onRejection = (reason) => rejections.push(reason);
    process.on('unhandledRejection', onRejection);
    try {
      expect(await lookup(path.join(root, '.git'), fifos[0], 100)).toEqual(['b.log']);
      while (removals.mock.calls.length === 0) await fs.stat(root);
      for (let turn = 0; turn < 3; turn++) await fs.stat(root);
      expect(rejections).toEqual([]);
    } finally {
      process.off('unhandledRejection', onRejection);
      removals.mockRestore();
      await release();
    }
  });

  it('retries the removal of busy copy folders on one shared schedule, one at a time, for ten minutes at most and for at most eight folders, and never retries a permanent failure', async () => {
    const { root, copies, lookup } = await stalledIndexes(0);
    const arrivals = Array.from({ length: 9 }, (_, index) => `f${index + 1}`);
    const names = ['a', 'b', 'c', 'd', 'e', ...arrivals];
    const realRm = fs.rm;
    const attempts = [];
    const tries = (name) => attempts.filter((entry) => entry === name).length;
    const busyAt = [];
    const stall = Promise.withResolvers();
    let running = 0;
    let mostAtOnce = 0;
    const removals = vi.spyOn(fs, 'rm').mockImplementation(async (target, options) => {
      const which = names[(await Promise.all(copies.mock.results.map((result) => result.value))).indexOf(target)];
      if (which === undefined) return realRm(target, options);
      attempts.push(which);
      if (which === 'd') busyAt.push(Date.now());
      if (which === 'c' && tries(which) === 1) throw Object.assign(new Error('denied'), { code: 'EACCES' });
      if (which === 'd' || tries(which) === 1) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      running += 1;
      mostAtOnce = Math.max(mostAtOnce, running);
      try {
        if (which === 'e') await stall.promise;
        return await realRm(target, options);
      } finally {
        running -= 1;
      }
    });
    const copyIn = (name) => lookup(path.join(root, `${name}/.git`), path.join(root, 'healthy-index'), 0);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      for (const name of ['a', 'b', 'c', 'd']) expect(await copyIn(name)).toEqual(both);
      expect(attempts).toEqual(['a', 'b', 'c', 'd']);
      await vi.advanceTimersByTimeAsync(5_000);
      while (tries('a') < 2 || tries('b') < 2 || running > 0) await fs.stat(root);
      await vi.advanceTimersByTimeAsync(11 * 60_000);
      const busyTries = tries('d');
      await vi.advanceTimersByTimeAsync(30 * 60_000);
      expect([tries('a'), tries('b'), tries('c'), tries('d') === busyTries, busyTries > 2, busyAt.at(-1) - busyAt[0] < 10 * 60_000, mostAtOnce]).toEqual([2, 2, 1, true, true, true, 1]);
      expect(await copyIn('e')).toEqual(both);
      await vi.advanceTimersByTimeAsync(5_000);
      while (tries('e') < 2) await fs.stat(root);
      for (const name of arrivals) expect(await copyIn(name)).toEqual(both);
      stall.resolve();
      while (running > 0) await fs.stat(root);
      await vi.advanceTimersByTimeAsync(60_000);
      while (running > 0 || arrivals.slice(0, 7).some((name) => tries(name) < 2)) await fs.stat(root);
      await vi.advanceTimersByTimeAsync(30 * 60_000);
      expect(arrivals.map(tries)).toEqual([2, 2, 2, 2, 2, 2, 2, 1, 1]);
    } finally {
      stall.resolve();
      vi.useRealTimers();
      removals.mockRestore();
    }
  });

  const parents = process.platform === 'win32' ? [] : [
    ['Node', process.execPath],
    ...(process.platform === 'linux' && spawnSync('bun', ['--version']).status === 0 ? [['Bun', 'bun']] : []),
  ];
  it.each(parents)('stops a stalled copy when the %s process that started it is killed', async (_, runtime) => {
    const { root, fifos, release } = await stalledIndexes(1);
    const compiled = path.join(root, 'compiled');
    const lib = fileURLToPath(new URL('../', import.meta.url));
    const compiler = path.join(path.dirname(createRequire(import.meta.url).resolve('typescript/package.json')), 'bin/tsc');
    execFileSync(process.execPath, [compiler, '--ignoreConfig', '--noCheck', '--noResolve', '--target', 'ES2022', '--module', 'ESNext', '--rootDir', lib, '--outDir', compiled,
      ...['git/ignored-paths.ts', 'git/directory-entry.ts', 'directory-reachability/probe-process.ts', 'process-title.ts'].map((file) => path.join(lib, file))]);
    await fs.writeFile(path.join(compiled, 'package.json'), '{"type":"module"}');
    const asked = { '--show-toplevel': root, '--show-prefix': '', '--git-path': path.basename(fifos[0]), '--path-format=absolute': path.join(root, '.git') };
    await fs.writeFile(path.join(root, 'parent.mjs'), `
      const { listIgnoredPathsWithin } = await import(${JSON.stringify(pathToFileURL(path.join(compiled, 'git/ignored-paths.js')).href)});
      const asked = ${JSON.stringify(asked)};
      void listIgnoredPathsWithin(async (args) => ({ exitCode: 0, stdout: args[0] === 'rev-parse' ? asked[args[1]] + '\\n' : args.includes('-t') ? 'S out/.gitignore\\0' : '', stderr: '' }), ['out/a[1].log'], 0);
      setInterval(() => {}, 1000);
    `);
    const parent = spawn(runtime, [path.join(root, 'parent.mjs')], { stdio: 'ignore' });
    let copiers = [];
    try {
      while (copiers.length === 0) {
        copiers = spawnSync('pgrep', ['-P', String(parent.pid)], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).map(Number);
        await fs.stat(root);
      }
      const seen = Date.now();
      while (Date.now() - seen < 500) await fs.stat(root);
      expect(copiers.filter(running)).toEqual(copiers);
      parent.kill('SIGKILL');
      const killed = Date.now();
      while (copiers.some(running) && Date.now() - killed < 5000) await fs.stat(root);
      expect(copiers.filter(running)).toEqual([]);
    } finally {
      parent.kill('SIGKILL');
      for (const pid of copiers.filter(running)) process.kill(pid, 'SIGKILL');
      await release();
    }
  });

  it.runIf(process.platform !== 'win32')('keeps the slot and the folder of a copier whose kill fails until the closed pipe ends it', async () => {
    const { root, fifos, copies, lookup, release } = await stalledIndexes(1);
    const realSpawn = childProcess.spawn;
    const realRm = fs.rm;
    const copiers = [];
    let closePipe;
    const spawned = vi.spyOn(childProcess, 'spawn').mockImplementation((...args) => {
      const child = realSpawn(...args);
      if (args[1].some((arg) => arg.includes('copyFile(process.argv'))) {
        copiers.push(child.pid);
        child.kill = () => {
          process.nextTick(() => child.emit('error', Object.assign(new Error('kill EPERM'), { code: 'EPERM' })));
          return false;
        };
        const destroy = child.stdin.destroy.bind(child.stdin);
        child.stdin.destroy = () => { closePipe = destroy; return child.stdin; };
      }
      return child;
    });
    syncBuiltinESMExports();
    const copierRanAtRemoval = [];
    const removals = vi.spyOn(fs, 'rm').mockImplementation((...args) => {
      copierRanAtRemoval.push(copiers.some(running));
      return realRm(...args);
    });
    try {
      expect(await lookup(path.join(root, '.git'), fifos[0], 100)).toEqual(['b.log']);
      expect(await lookup(path.join(root, '.git'), fifos[0], 100)).toEqual(['b.log']);
      expect([copies.mock.calls.length, copierRanAtRemoval]).toEqual([1, []]);
      closePipe();
      while (copierRanAtRemoval.length === 0) await fs.stat(root);
      expect(copierRanAtRemoval).toEqual([false]);
    } finally {
      removals.mockRestore();
      spawned.mockRestore();
      syncBuiltinESMExports();
      for (const pid of copiers.filter(running)) process.kill(pid, 'SIGKILL');
      await release();
    }
  });

  it.runIf(process.platform !== 'win32')('keeps a stalled copier from holding the process open', async () => {
    const { root, fifos, lookup, release } = await stalledIndexes(1);
    const holding = () => process.getActiveResourcesInfo().filter((kind) => kind === 'PipeWrap' || kind === 'ProcessWrap').length;
    const before = holding();
    const spawned = vi.spyOn(childProcess, 'spawn');
    syncBuiltinESMExports();
    const stalled = lookup(path.join(root, '.git'), fifos[0], 0);
    try {
      while (spawned.mock.calls.length === 0) await fs.stat(root);
      await fs.stat(root);
      expect(holding()).toBe(before);
    } finally {
      spawned.mockRestore();
      syncBuiltinESMExports();
      await release();
    }
    expect(await stalled).toEqual(both);
  });

  it.runIf(process.platform !== 'win32')('stops a copy that runs out of time, so the next lookup in that repository copies again while the stalled index stays unread', async () => {
    const { root, fifos, lookup, release } = await stalledIndexes(1);
    const started = Date.now();
    expect(await lookup(path.join(root, '.git'), fifos[0], 200)).toEqual(['b.log']);
    expect(Date.now() - started).toBeLessThan(1000);
    try {
      expect(await lookup(path.join(root, '.git'), path.join(root, 'healthy-index'), 5000)).toEqual(both);
    } finally {
      await release();
    }
  });

  it.runIf(process.platform !== 'win32')('holds one copy at a time for linked worktrees of one repository however git before 2.31 names it, answers a lookup that runs out of time with what it found before, and keeps answering for another repository', async () => {
    const { root, fifos, copies, lookup, healthy, copiesStarted, release, temporary } = await stalledIndexes(4);
    const [copier, short, ...waiters] = fifos;
    const first = lookup('--path-format=absolute\n.git', copier, 10_000);
    const queued = [];
    try {
      await copiesStarted(1);
      const started = Date.now();
      expect(await lookup(`--path-format=absolute\n${path.join(root, '.git')}`, short, 100)).toEqual(['b.log']);
      expect(Date.now() - started).toBeLessThan(1000);
      queued.push(...waiters.map((index, at) => lookup(`--path-format=absolute\n${path.join(root, '.git')}`, index, at === 0 ? 0 : 10_000)));
      expect(await healthy()).toEqual(both);
      expect(copies).toHaveBeenCalledTimes(2);
    } finally {
      await release();
    }
    expect(await Promise.all([first, ...queued])).toEqual(Array(3).fill(both));
    while ((await fs.readdir(temporary)).length > 0) await fs.stat(temporary);
    expect(copies).toHaveBeenCalledTimes(4);
  });

  it('refuses a path inside a submodule, whose own repository decides what it ignores, and still answers for the other paths asked with it, in a batch of any size, until the time limit is spent', async () => {
    const inner = await repository('', ['config.env', 'config[1].env'], ['config.env', 'config[1].env']);
    await git(inner, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Init');
    const root = await repository('*.env\n', ['b1.env', 'b[1].env'], ['b1.env']);
    await git(root, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', inner, 'vendor');

    expect(await isGitIgnored(runGitCommand, root, 'vendor/config.env')).toBe(false);
    expect(await isGitIgnored(runGitCommand, root, 'vendor/config[1].env')).toBe(false);
    expect(await isGitIgnored(runGitCommand, root, 'vendor.env')).toBe(true);
    expect(await listIgnoredPaths(readGitIn(root), ['vendor/config[1].env', 'vendor.env', 'b1.env', 'b[1].env'])).toEqual(['vendor.env', 'b[1].env']);
    const many = Array.from({ length: 200_000 }, (_, index) => `f${index}.log`);
    expect(await listIgnoredPaths(async () => '', many)).toEqual([]);
    const bracketed = many.map((name) => `[${name}]`);
    expect(await listIgnoredPaths(async (args, input) => (args[0] === 'check-ignore' ? input : ''), bracketed)).toHaveLength(200_000);
    let checks = 0;
    const failingChecks = async (args) => (args[0] === 'rev-parse' ? '.git\n' : (checks += 1, null));
    const spentAfterTwoChecks = async (work) => (checks >= 2 ? null : work(0));
    expect(await listIgnoredPaths(failingChecks, many, undefined, spentAfterTwoChecks)).toEqual([]);
    expect(checks).toBeLessThan(40);
  });

  it('takes an exit that comes with a Git warning as an answer, also with pathspec settings inherited and an SSH agent lookup that would stall, and a run cut at its time limit or stopped by its signal as no answer', async () => {
    const root = await repository('*.env\n', ['a1.env', 'a[1].env'], ['a1.env']);
    await git(root, 'config', 'core.fsyncObjectFiles', 'true');
    const tools = mkdtempSync(path.join(os.tmpdir(), 'openchamber-gpgconf-'));
    directories.push(tools);
    await fs.writeFile(path.join(tools, 'gpgconf'), `#!/bin/sh\n: > '${path.join(tools, 'ran')}'\nsleep 5\n`, { mode: 0o755 });
    for (const name of ['GIT_GLOB_PATHSPECS', 'Git_Icase_Pathspecs']) vi.stubEnv(name, '1');
    Object.entries({ PATH: `${tools}${path.delimiter}${process.env.PATH}`, HOME: tools, SSH_AUTH_SOCK: '' }).forEach(([name, value]) => vi.stubEnv(name, value));
    expect(await isGitIgnored(runGitCommand, root, 'a[1].env', 2_000)).toBe(true);
    expect(await fs.stat(path.join(tools, 'ran')).then(() => true, () => false)).toBe(false);
    const trackedCheckUnfinished = async (args) => {
      const trackedCheck = args[0] === 'ls-files' && !args.includes('--others') && !args.includes('-t');
      return { exitCode: trackedCheck ? null : args[0] === 'check-ignore' && !args.includes('--no-index') ? 1 : 0, stdout: args.includes('--no-index') ? './b[1].log\0' : '', stderr: '' };
    };
    expect(await listIgnoredPathsWithin(trackedCheckUnfinished, ['b[1].log'], 1000)).toEqual([]);
    expect((await runGitCommand(root, ['-c', 'alias.held=!sleep 1 & exit 1', 'held'], { timeoutMs: 300 })).exitCode).toBe(null);
    const stop = new AbortController();
    const trace = path.join(tools, 'trace');
    vi.stubEnv('GIT_TRACE', trace);
    const stopped = runGitCommand(root, ['hash-object', '--stdin'], { signal: stop.signal });
    while (!await fs.stat(trace).then(() => true, () => false)) await fs.stat(root);
    stop.abort();
    expect((await stopped).exitCode).toBe(null);
  });

  it('keeps a copy\'s folder until the Git read that holds its index lock has exited, while a cancel returns the lookup at once', async () => {
    const { root, copies, lookup } = await stalledIndexes(0);
    const removals = vi.spyOn(fs, 'rm');
    const cancel = new AbortController();
    let holder;
    const holdLock = async ({ indexFile }) => {
      holder = spawn(process.execPath, ['-e', `require('fs').openSync(${JSON.stringify(`${indexFile}.lock`)}, 'w'); console.log('held'); setInterval(() => {}, 1000);`], { stdio: ['ignore', 'pipe', 'ignore'] });
      await events.once(holder.stdout, 'data');
      cancel.abort();
      await events.once(holder, 'exit');
      return null;
    };
    try {
      expect(await lookup(path.join(root, '.git'), path.join(root, 'healthy-index'), 0, cancel.signal, holdLock)).toEqual(['b.log']);
      const folder = await copies.mock.results[0].value;
      const present = () => fs.stat(folder).then(() => true, () => false);
      const removal = () => removals.mock.calls.findIndex(([target]) => target === folder);
      expect([await present(), removal()]).toEqual([true, -1]);
      holder.kill('SIGKILL');
      while (removal() === -1) await fs.stat(root);
      await removals.mock.results[removal()].value;
      expect(await present()).toBe(false);
    } finally {
      holder?.kill('SIGKILL');
    }
  });

  it('stops the read in flight and starts no Git and no copy once the lookup is cancelled', async () => {
    const root = await repository('', [], []);
    const copies = vi.spyOn(fs, 'mkdtemp');
    const cancel = new AbortController();
    const afterCancel = [];
    const inFlightStopped = [];
    const read = async (args, options) => {
      if (cancel.signal.aborted) afterCancel.push(args.join(' '));
      if (args.includes('-t')) {
        cancel.abort();
        inFlightStopped.push(options.signal?.aborted === true);
      }
      if (args[0] === 'rev-parse') return { exitCode: 0, stdout: `${root}\n`, stderr: '' };
      return { exitCode: 0, stdout: args.includes('-t') ? 'S out/.gitignore\0' : '', stderr: '' };
    };
    expect(await listIgnoredPathsWithin(read, ['out/a[1].log'], 10_000, cancel.signal)).toEqual([]);
    expect([afterCancel, copies.mock.calls.length, inFlightStopped]).toEqual([[], 0, [true]]);
  });

  it.runIf(process.platform !== 'win32')('ends a lookup without a time limit when it is cancelled during a stalled copy or while it waits for that copy, stops the copier and leaves no wait behind', async () => {
    const { root, fifos, lookup, release } = await stalledIndexes(1);
    const spawned = vi.spyOn(childProcess, 'spawn');
    const waits = vi.spyOn(events, 'once');
    syncBuiltinESMExports();
    const [copying, waiting] = [new AbortController(), new AbortController()];
    try {
      const looked = lookup(path.join(root, '.git'), fifos[0], 0, copying.signal);
      while (spawned.mock.results.length === 0) await fs.stat(root);
      const copier = spawned.mock.results[0].value;
      const queued = lookup(path.join(root, '.git'), fifos[0], 0, waiting.signal);
      while (waits.mock.calls.length === 0) await fs.stat(root);
      const [[copyEnded]] = waits.mock.calls;
      waiting.abort();
      expect(await queued).toEqual(['b.log']);
      expect(copyEnded.listenerCount('ended')).toBe(0);
      copying.abort();
      expect(await looked).toEqual(['b.log']);
      while (running(copier.pid)) await fs.stat(root);
    } finally {
      spawned.mockRestore();
      waits.mockRestore();
      syncBuiltinESMExports();
      await release();
    }
  });

  it('asks git on macOS whether it composes names only for a name that composing changes', async () => {
    const asked = [];
    const platform = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    try {
      const readGit = async (args) => { asked.push(args[0]); return ''; };
      await listIgnoredPaths(readGit, ['visible.txt', 'caf\u00e9.log']);
      expect(asked).toEqual(['check-ignore']);
      await listIgnoredPaths(readGit, ['cafe\u0301.log']);
      expect(asked).toEqual(['check-ignore', 'config', 'check-ignore']);
    } finally {
      Object.defineProperty(process, 'platform', platform);
    }
  });

  it.each([
    ['composes names on macOS when the repository says git composes them', 'true', 'caf\u00e9.log'],
    ['keeps the spelling on macOS when the repository does not compose', null, 'cafe\u0301.log'],
  ])('%s', async (_, precompose, tracked) => {
    const root = await repository('*.log\n', [tracked], [tracked]);
    if (precompose) await git(root, 'config', 'core.precomposeunicode', precompose);
    const platform = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    try {
      expect(await listIgnoredPaths(readGitIn(root), ['cafe\u0301.log'])).toEqual([]);
    } finally {
      Object.defineProperty(process, 'platform', platform);
    }
  });
});
