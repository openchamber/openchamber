import { EventEmitter, once } from 'node:events';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createFsSearchRuntime, listGitIgnoredNames } from './search.js';

// i, n, d, e and x in order, each buried under filler characters with the
// maximum gap penalty: a weak in-order subsequence of "index".
const WEAK_SUBSEQUENCE_STEM = 'qqqqqqqqqiqqqqqqqqqqnqqqqqqqqqqdqqqqqqqqqqeqqqqqqqqqqx';

const createSearchRuntime = (spawn) =>
  createFsSearchRuntime({ fsPromises: fs, path, spawn, resolveGitBinaryForSpawn: () => 'git' });

const neverSpawn = () => {
  throw new Error('spawn must not run while respectGitignore is disabled');
};

describe('filesystem search', () => {
  it('respects ignored Unicode and whitespace names when hidden files are included', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-fs-search-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: root });
      await fs.writeFile(path.join(root, '.gitignore'), '.ігнор.ts\n*ignored.ts\n space.ts\\ \n');
      for (const name of ['.ігнор.ts', '.line\nignored.ts', ' space.ts ', '.visible.ts']) {
        await fs.writeFile(path.join(root, name), '');
      }
      const search = createFsSearchRuntime({ fsPromises: fs, path, spawn, resolveGitBinaryForSpawn: () => 'git', workspaceSearch: true });
      const files = await search.searchFilesystemFiles(root, { query: 'ts', limit: 60, includeHidden: true, respectGitignore: true });
      expect(files.map((file) => file.name)).toEqual(['.visible.ts']);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('respects ignored Unicode and bracket names, and on POSIX names with a newline or edge spaces, when hidden files are included', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-fs-search-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: root });
      await fs.writeFile(path.join(root, '.gitignore'), '.ігнор.ts\n*ignored.ts\n space.ts\\ \n*].ts\n');
      for (const name of ['.ігнор.ts', '.visible.ts', 'page1.ts', 'page[1].ts', ...(process.platform === 'win32' ? [] : ['.line\nignored.ts', ' space.ts '])]) {
        await fs.writeFile(path.join(root, name), '');
      }
      execFileSync('git', ['add', 'page1.ts'], { cwd: root });
      const search = createSearchRuntime(spawn);
      const files = await search.searchFilesystemFiles(root, { query: 'ts', limit: 60, includeHidden: true, respectGitignore: true });
      expect(files.map((file) => file.name).sort()).toEqual(['.visible.ts', 'page1.ts']);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('reaches an exact deep match after weak shallow subsequence matches', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-fs-search-'));
    try {
      const shallow = path.join(root, 'a_shallow');
      const deep = path.join(root, 'z_deep', 'nested');
      await fs.mkdir(shallow, { recursive: true });
      await fs.mkdir(deep, { recursive: true });
      // 220 weak shallow matches exceed the old 200-candidate stop and would
      // end the walk before the deep directory is ever read.
      for (let index = 1; index <= 220; index += 1) {
        const name = `${WEAK_SUBSEQUENCE_STEM}_${String(index).padStart(3, '0')}.txt`;
        await fs.writeFile(path.join(shallow, name), '');
      }
      await fs.writeFile(path.join(deep, 'index.ts'), '');

      const search = createSearchRuntime(neverSpawn);
      const files = await search.searchFilesystemFiles(root, {
        query: 'index',
        limit: 20,
        respectGitignore: false,
      });

      expect(files[0]?.relativePath).toBe('z_deep/nested/index.ts');
      expect(files).toHaveLength(20);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('stops an empty query at the limit', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-fs-search-'));
    try {
      for (let index = 1; index <= 5; index += 1) {
        await fs.writeFile(path.join(root, `file_${index}.txt`), '');
      }

      const search = createSearchRuntime(neverSpawn);
      const files = await search.searchFilesystemFiles(root, {
        query: '',
        limit: 3,
        respectGitignore: false,
      });

      expect(files).toHaveLength(3);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('workspace search includes generated directories and goes past the icon-search ceiling', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-workspace-search-'));
    try {
      await fs.mkdir(path.join(root, 'build'));
      await fs.writeFile(path.join(root, 'build/needle.ts'), '');
      const search = createFsSearchRuntime({
        fsPromises: {
          ...fs,
          async readdir(directory, options) {
            if (directory !== root) return fs.readdir(directory, options);
            return [
              ...Array.from({ length: 10_001 }, (_, index) => ({ name: `ordinary-${index}.ts`, isDirectory: () => false, isFile: () => true })),
              ...(await fs.readdir(directory, options)),
            ];
          },
        },
        path, spawn: neverSpawn, resolveGitBinaryForSpawn: () => 'git', workspaceSearch: true,
      });
      expect((await search.searchFilesystemFiles(root, { query: 'needle', limit: 10, respectGitignore: false }))
        .map((file) => file.relativePath)).toEqual(['build/needle.ts']);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('rejects unreadable workspace searches instead of returning an empty success', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-workspace-search-'));
    try {
      const search = createFsSearchRuntime({ fsPromises: fs, path, spawn: neverSpawn, workspaceSearch: true });
      await expect(search.searchFilesystemFiles(path.join(root, 'missing'), { query: 'needle', limit: 10, respectGitignore: false }))
        .rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('rejects a workspace search that completes after its deadline', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValueOnce(0).mockReturnValueOnce(0).mockReturnValue(30_001);
    try {
      const search = createFsSearchRuntime({ fsPromises: { readdir: async () => [] }, path, spawn: neverSpawn, workspaceSearch: true });
      await expect(search.searchFilesystemFiles('/repo', { query: 'needle', limit: 10, respectGitignore: false }))
        .rejects.toThrow('File search exceeded its time limit');
    } finally {
      clock.mockRestore();
    }
  });

  it('starts no more Git reads once the caller stops a search', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-fs-search-'));
    try {
      for (const name of ['a[1].log', 'b[1].log']) await fs.writeFile(path.join(root, name), '');
      const abort = new AbortController();
      const reads = [];
      const answers = { 'check-ignore --stdin -z': '' };
      const spawnGit = (_binary, args) => {
        const command = args.slice(2).filter((arg) => arg !== '--' && !arg.startsWith(':(')).join(' ');
        reads.push(command);
        const child = new EventEmitter();
        child.stdout = new EventEmitter();
        child.stdin = { on() {}, end() {} };
        child.kill = () => child.emit('close', null);
        if (command in answers) {
          queueMicrotask(() => {
            child.stdout.emit('data', Buffer.from(answers[command]));
            child.emit('close', 0);
          });
        } else {
          queueMicrotask(() => abort.abort());
        }
        return child;
      };
      const search = createFsSearchRuntime({ fsPromises: fs, path, spawn: spawnGit, resolveGitBinaryForSpawn: () => 'git' });
      await expect(search.searchFilesystemFiles(root, { query: '', limit: 10, respectGitignore: true, signal: abort.signal }))
        .rejects.toMatchObject({ name: 'AbortError' });
      expect(reads.filter((command) => command.startsWith('ls-files'))).toHaveLength(1);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('gives one Git ignore lookup one time limit, however many names need a second check, also when its timers fire before the clock reaches the limit', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-fs-search-'));
    const previousTimeout = process.env.OPENCHAMBER_GIT_CHECK_IGNORE_TIMEOUT_MS;
    try {
      for (const name of ['a[1].log', 'b[1].log', 'c[1].log']) await fs.writeFile(path.join(root, name), '');
      process.env.OPENCHAMBER_GIT_CHECK_IGNORE_TIMEOUT_MS = '100';
      const reads = [];
      const stalled = (_binary, args) => {
        const command = args.slice(2).filter((arg) => arg !== '--' && !arg.startsWith(':(')).join(' ');
        reads.push(command);
        const child = new EventEmitter();
        child.stdout = new EventEmitter();
        child.stdin = { on() {}, end() {} };
        child.kill = () => child.emit('close', null);
        if (command === 'check-ignore --stdin -z') queueMicrotask(() => child.emit('close', 0));
        return child;
      };
      const search = createFsSearchRuntime({ fsPromises: fs, path, spawn: stalled, resolveGitBinaryForSpawn: () => 'git' });
      const realNow = Date.now;
      const start = realNow();
      vi.spyOn(Date, 'now').mockImplementation(() => start + Math.floor((realNow() - start) * 0.9));
      const files = await search.searchFilesystemFiles(root, { query: '', limit: 10, respectGitignore: true });
      vi.restoreAllMocks();
      expect(files.map((file) => file.name).sort()).toEqual(['a[1].log', 'b[1].log', 'c[1].log']);
      expect(reads).toEqual(['check-ignore --stdin -z', 'ls-files -z --others --ignored --exclude-standard --directory']);
    } finally {
      if (previousTimeout === undefined) delete process.env.OPENCHAMBER_GIT_CHECK_IGNORE_TIMEOUT_MS;
      else process.env.OPENCHAMBER_GIT_CHECK_IGNORE_TIMEOUT_MS = previousTimeout;
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('removes the scratch index folder once Git lets its lock go, also when the Git helper reports the read failed while that Git still held the lock', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-fs-search-'));
    await fs.writeFile(path.join(root, 'index'), '');
    const copies = vi.spyOn(fs, 'mkdtemp');
    const realRm = fs.rm;
    const refusedWhileHeld = [];
    const removals = vi.spyOn(fs, 'rm').mockImplementation(async (...args) => {
      const held = holder !== undefined && holder.exitCode === null && holder.signalCode === null;
      if (!held || args[0] !== await copies.mock.results[0]?.value) return realRm(...args);
      refusedWhileHeld.push(args[0]);
      throw Object.assign(new Error('EBUSY: resource busy or locked, as Git for Windows holds index.lock'), { code: 'EBUSY' });
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const answers = { '--show-toplevel': root, '--show-prefix': '', '--git-path': 'index', '--path-format=absolute': path.join(root, '.git') };
    let holder;
    const startGit = (_file, argv, options) => {
      const args = argv.slice(2);
      const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stdin: { on() {}, end() {} }, kill: () => true });
      const answer = (stdout) => queueMicrotask(() => { child.stdout.emit('data', Buffer.from(stdout)); child.emit('close', 0); });
      if (args.includes('update-index')) {
        holder = spawn(process.execPath, ['-e', `require('fs').openSync(${JSON.stringify(`${options.env.GIT_INDEX_FILE}.lock`)}, 'w'); console.log('held'); setInterval(() => {}, 1000);`], { stdio: ['ignore', 'pipe', 'ignore'] });
        holder.stdout.once('data', () => { child.emit('error', new Error('The Git helper stopped')); child.emit('close', null); });
      } else if (args[0] === 'rev-parse') answer(`${answers[args[1]]}\n`);
      else if (args[0] === 'check-ignore') answer('./b.log\0');
      else if (args.includes('-t')) answer('S out/.gitignore\0');
      else answer(args.at(-1) === './out/a[1].log' ? 'out/a1.log\0' : '');
      return child;
    };
    try {
      expect(await listGitIgnoredNames(startGit, 'git', root, ['b.log', 'out/a[1].log'], 10_000)).toEqual(['b.log']);
      const folder = await copies.mock.results[0].value;
      expect(refusedWhileHeld).toEqual([folder]);
      holder.kill('SIGKILL');
      await once(holder, 'exit');
      await vi.advanceTimersByTimeAsync(5_000);
      await removals.mock.results[removals.mock.calls.map(([target]) => target).lastIndexOf(folder)].value;
      expect(await fs.stat(folder).then(() => true, () => false)).toBe(false);
    } finally {
      vi.useRealTimers();
      holder?.kill('SIGKILL');
      removals.mockRestore();
      copies.mockRestore();
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it.each([false, true])('kills a stuck Git ignore read without hanging, workspaceSearch=%s', async (workspaceSearch) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-fs-search-'));
    const previousTimeout = process.env.OPENCHAMBER_GIT_CHECK_IGNORE_TIMEOUT_MS;
    let guard;
    try {
      await fs.writeFile(path.join(root, 'visible.txt'), '');
      process.env.OPENCHAMBER_GIT_CHECK_IGNORE_TIMEOUT_MS = '50';

      const kills = [];
      const started = Promise.withResolvers();
      let killed = Promise.withResolvers();
      const neverCloses = () => {
        const child = new EventEmitter();
        child.stdout = new EventEmitter();
        child.stdin = { on() {}, end() {} };
        child.kill = (signal) => {
          kills.push(signal);
          killed.resolve();
          child.emit('close');
        };
        queueMicrotask(() => started.resolve());
        return child;
      };

      const search = createFsSearchRuntime({ fsPromises: fs, path, spawn: neverCloses, resolveGitBinaryForSpawn: () => 'git', workspaceSearch });

      // A caller that moved on kills the Git read at once and gets no answer,
      // with the 50 ms timeout pushed out of the way.
      process.env.OPENCHAMBER_GIT_CHECK_IGNORE_TIMEOUT_MS = '0';
      const stoppable = createFsSearchRuntime({ fsPromises: fs, path, spawn: neverCloses, resolveGitBinaryForSpawn: () => 'git', workspaceSearch });
      const abort = new AbortController();
      const stopped = stoppable.searchFilesystemFiles(root, { query: '', limit: 10, respectGitignore: true, signal: abort.signal });
      await started.promise;
      abort.abort();
      await expect(stopped).rejects.toMatchObject({ name: 'AbortError' });
      expect(kills).toEqual(['SIGKILL']);
      kills.length = 0;
      killed = Promise.withResolvers();

      const files = await Promise.race([
        search.searchFilesystemFiles(root, { query: '', limit: 10, respectGitignore: true }),
        new Promise((_, reject) => {
          guard = setTimeout(() => reject(new Error('git check-ignore outlived its timeout')), 2000);
        }),
      ]);

      expect(files.map((file) => file.name)).toEqual(['visible.txt']);
      await killed.promise;
      expect(kills).toEqual(['SIGKILL']);
    } finally {
      clearTimeout(guard);
      if (previousTimeout === undefined) {
        delete process.env.OPENCHAMBER_GIT_CHECK_IGNORE_TIMEOUT_MS;
      } else {
        process.env.OPENCHAMBER_GIT_CHECK_IGNORE_TIMEOUT_MS = previousTimeout;
      }
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
