import { afterEach, describe, expect, mock, test } from 'bun:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createFsSearchRuntime } from '../../host-shared/lib/fs/search.js';

const uri = (fsPath) => ({ fsPath });
let directoryEntries;
let workspaceMatches;
let onGit;
mock.module('vscode', () => ({
  Uri: { file: uri, joinPath: (base, name) => uri(path.join(base.fsPath, name)) },
  FileType: { File: 1, Directory: 2 },
  RelativePattern: class {},
  CancellationTokenSource: class {
    token = { isCancellationRequested: false };
    cancel() { this.token.isCancellationRequested = true; }
    dispose() {}
  },
  workspace: {
    workspaceFolders: [],
    findFiles: async (include, exclude, limit, token) => (typeof workspaceMatches === 'function' ? workspaceMatches(token) : workspaceMatches ?? []),
    fs: {
      readDirectory: async (directory) => directoryEntries
        ? directoryEntries.get(directory.fsPath) ?? []
        : (await fs.readdir(directory.fsPath, { withFileTypes: true }))
          .map((entry) => [entry.name, entry.isDirectory() ? 2 : entry.isFile() ? 1 : 64]),
    },
  },
}));
mock.module('./bridge-git-process-runtime', () => ({
  execGit: async (args, cwd, options) => {
    onGit?.(args, cwd, options);
    if (directoryEntries) return { stdout: '', exitCode: 1 };
    try {
      return { stdout: execFileSync('git', args, { cwd, encoding: 'utf8', input: options?.input, env: { ...process.env, ...options?.env }, stdio: 'pipe' }), stderr: '', exitCode: 0 };
    } catch (error) {
      return { stdout: error.stdout ?? '', stderr: error.stderr ?? '', exitCode: error.status };
    }
  },
}));

const { searchDirectory } = await import('./bridge-fs-helpers-runtime');
let root;
afterEach(async () => {
  workspaceMatches = undefined;
  onGit = undefined;
  if (root) await fs.rm(root, { recursive: true, force: true });
});

describe('filesystem search inspected-file ceiling', () => {
  const web = createFsSearchRuntime({
    path,
    fsPromises: {
      readdir: async (directory) => (directoryEntries.get(directory) ?? []).map(([name, type]) => ({
        name, isFile: () => type === 1, isDirectory: () => type === 2,
      })),
    },
    spawn: () => { throw new Error('Not a Git repository'); },
    resolveGitBinaryForSpawn: () => 'git',
  });
  const searches = [
    ['VS Code', () => searchDirectory('/workspace', 'needle', 1)],
    ['web', () => web.searchFilesystemFiles('/workspace', { query: 'needle', limit: 1 })],
  ];
  for (const [label, search] of searches) {
    test(`${label} query searches stop on inspected files, not the old candidate cap`, async () => {
      try {
        directoryEntries = new Map([
          ['/workspace', [...Array.from({ length: 201 }, (_, index) => [`${'needle'.split('').join('x'.repeat(30))}-${index}`, 1]), ['deep', 2]]],
          ['/workspace/deep', [['needle', 1]]],
        ]);
        expect((await search()).map((file) => file.relativePath)).toEqual(['deep/needle']);

        for (const inspected of [9_999, 10_000]) {
          directoryEntries = new Map([
            ['/workspace', [...Array.from({ length: inspected }, (_, index) => [`haystack-${index}`, 1]), ['deep', 2]]],
            ['/workspace/deep', [['needle', 1]]],
          ]);
          expect((await search()).map((file) => file.relativePath))
            .toEqual(inspected === 9_999 ? ['deep/needle'] : []);
        }
      } finally {
        directoryEntries = undefined;
      }
    });
  }
});

describe('workspace file search supplements', () => {
  test('respects ignored Unicode and bracket names, and on POSIX names with a newline or edge spaces, when hidden files are included', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-vscode-file-search-'));
    execFileSync('git', ['init', '-q'], { cwd: root });
    await fs.writeFile(path.join(root, '.gitignore'), '.ігнор.ts\n*ignored.ts\n space.ts\\ \n*].ts\n');
    for (const name of ['.ігнор.ts', '.visible.ts', 'page1.ts', 'page[1].ts', ...(process.platform === 'win32' ? [] : ['.line\nignored.ts', ' space.ts '])]) {
      await fs.writeFile(path.join(root, name), '');
    }
    execFileSync('git', ['add', 'page1.ts'], { cwd: root });
    expect((await searchDirectory(root, 'ts', 60, true, true)).map((file) => file.name).sort()).toEqual(['.visible.ts', 'page1.ts']);
  });

  test.skipIf(process.platform === 'win32')('leaves out an ignored file below a folder whose name has a backslash', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-vscode-file-search-'));
    execFileSync('git', ['init', '-q'], { cwd: root });
    await fs.writeFile(path.join(root, '.gitignore'), '*.log\n');
    await fs.mkdir(path.join(root, 'a\\b'));
    for (const name of ['nested.log', 'visible.txt']) await fs.writeFile(path.join(root, 'a\\b', name), '');
    expect((await searchDirectory(root, '', 60, true, true)).map((file) => file.name).sort()).toEqual(['.gitignore', 'visible.txt']);
  });

  test('leaves out a file below an ignored folder that a sparse checkout keeps only in the index', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-vscode-file-search-'));
    const git = (...args) => execFileSync('git', args, { cwd: root });
    git('init', '-q');
    await fs.mkdir(path.join(root, 'out/hidden'), { recursive: true });
    await fs.writeFile(path.join(root, 'out/.gitignore'), 'hidden/\n');
    await fs.writeFile(path.join(root, 'out/hidden/file1.env'), '');
    git('add', '-f', 'out');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Init');
    git('sparse-checkout', 'set', '--no-cone', '/*', '!/out/');
    await fs.mkdir(path.join(root, 'out/hidden'), { recursive: true });
    for (const name of ['file1.env', 'file[1].env']) await fs.writeFile(path.join(root, 'out/hidden', name), '');
    expect((await searchDirectory(path.join(root, 'out/hidden'), '', 60, true, true)).map((file) => file.name)).toEqual(['file1.env']);
  });

  test.skipIf(process.platform === 'win32')('leaves out an ignored workspace match whose name has a backslash', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-vscode-file-search-'));
    execFileSync('git', ['init', '-q'], { cwd: root });
    await fs.writeFile(path.join(root, '.gitignore'), 'back\\\\slash.ts\n');
    workspaceMatches = ['back\\slash.ts', 'visible.ts'].map((name) => uri(path.join(root, name)));
    for (const { fsPath } of workspaceMatches) await fs.writeFile(fsPath, '');
    expect((await searchDirectory(root, 'ts', 60, false, true)).map((file) => file.name)).toEqual(['visible.ts']);
  });

  test('a stopped search rejects, cancels its workspace file search and starts no Git or fuzzy search after the stop, in each way it searches', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-vscode-file-search-'));
    execFileSync('git', ['init', '-q'], { cwd: root });
    await fs.mkdir(path.join(root, 'deep'));
    await fs.writeFile(path.join(root, '.gitignore'), '*.ts\n');
    for (const name of ['deep/needle.ts', 'page1.ts', 'page[1].ts']) await fs.writeFile(path.join(root, name), '');
    execFileSync('git', ['add', '-f', 'page1.ts'], { cwd: root });
    const pages = () => ['page1.ts', 'page[1].ts'].map((name) => uri(path.join(root, name)));
    const afterStop = [];
    let abort;
    onGit = (args) => { if (abort.signal.aborted) afterStop.push(args.join(' ')); };
    for (const [query, hidden, respect] of [['needle', true, false], ['', false, true], ['nothing-matches', false, true]]) {
      abort = new AbortController();
      abort.abort();
      await expect(searchDirectory(root, query, 60, hidden, respect, abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
    }
    abort = new AbortController();
    let release;
    const finds = [];
    workspaceMatches = (token) => {
      finds.push(token);
      return new Promise((resolve) => { release = resolve; });
    };
    const pending = searchDirectory(root, 'page', 60, false, true, abort.signal);
    abort.abort();
    expect(finds.map((token) => token.isCancellationRequested)).toEqual([true]);
    release(pages());
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    abort = new AbortController();
    workspaceMatches = (token) => {
      finds.push(token);
      abort.abort();
      return [];
    };
    await expect(searchDirectory(root, 'page', 60, false, true, abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(finds).toHaveLength(2);
    const inFlightStopped = [];
    const stopAt = (stops) => (args, cwd, options) => {
      if (abort.signal.aborted) afterStop.push(args.join(' '));
      else if (args[0] === 'check-ignore' && stops(cwd)) {
        abort.abort();
        inFlightStopped.push(options?.signal?.aborted === true);
      }
    };
    abort = new AbortController();
    workspaceMatches = pages();
    onGit = stopAt(() => true);
    await expect(searchDirectory(root, 'page', 60, false, true, abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
    abort = new AbortController();
    onGit = stopAt((cwd) => path.basename(cwd) === 'deep');
    await expect(searchDirectory(root, '', 60, false, true, abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect([afterStop, inFlightStopped]).toEqual([[], [true, true]]);
  });

  test('includes ignored build files and honors the hidden flag with real filesystem entries', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-vscode-file-search-'));
    execFileSync('git', ['init', '-q'], { cwd: root });
    await fs.mkdir(path.join(root, 'build'));
    await fs.writeFile(path.join(root, 'build/needle.ts'), '');
    await fs.writeFile(path.join(root, '.needle.ts'), '');
    await fs.writeFile(path.join(root, '.gitignore'), 'build/\n');

    const paths = async (hidden, respect) => (await searchDirectory(root, 'needle', 60, hidden, respect))
      .map((file) => file.relativePath).sort();
    expect(await paths(false, false)).toEqual(['build/needle.ts']);
    expect(await paths(true, false)).toEqual(['.needle.ts', 'build/needle.ts']);
    expect(await paths(true, true)).toEqual(['.needle.ts']);
    await expect(searchDirectory(path.join(root, 'missing'), 'needle', 60, false, false)).rejects.toBeDefined();
  });
});
