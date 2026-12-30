import childProcess, { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { prepareCheckout } from './intake.js';
import { listCarryCandidates, originOf, readCarriedFiles } from './send-project.js';
import { routeCarriesSecrets } from '../nodes/route-privacy.js';

const roots = [];
const tempDir = async () => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-send-')));
  roots.push(root);
  return root;
};
const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' } });

afterEach(async () => {
  for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true });
});

describe('sending a project that git cannot carry', () => {
  it('accepts a desktop SSH forward for files and refuses plain HTTP over the network', () => {
    expect(routeCarriesSecrets({ kind: 'forward' })).toBe(true);
    expect(routeCarriesSecrets({ kind: 'ssh' })).toBe(true);
    expect(routeCarriesSecrets({ kind: 'relay' })).toBe(true);
    expect(routeCarriesSecrets({ kind: 'direct', url: 'https://workshop.example:3000' })).toBe(true);
    expect(routeCarriesSecrets({ kind: 'direct', url: 'http://127.0.0.1:3000' })).toBe(true);
    expect(routeCarriesSecrets({ kind: 'direct', url: 'http://workshop.example:3000' })).toBe(false);
  });

  it('says a project needs a git remote when the folder is not a git repository, and offers no files', async () => {
    const folder = await tempDir();
    await fs.writeFile(path.join(folder, '.env'), 'A=1\n');
    await expect(originOf(folder)).rejects.toMatchObject({ code: 'not_a_repository', message: expect.stringContaining('needs a git remote') });
    expect(await listCarryCandidates(folder)).toEqual({ files: [], truncated: false });
  });

  it('says the project has no remote when the repository has none', async () => {
    const folder = await tempDir();
    git(folder, ['init', '-q']);
    expect(await originOf(folder)).toBeNull();
  });

  it('carries an ignored file whose name, read as a pattern, matches a tracked one, and refuses the tracked one', async () => {
    const folder = await tempDir();
    git(folder, ['init', '-q']);
    await fs.writeFile(path.join(folder, '.gitignore'), '*.env\n');
    await fs.writeFile(path.join(folder, 'secrets1.env'), 'TOKEN=tracked\n');
    await fs.writeFile(path.join(folder, 'secrets[1].env'), 'TOKEN=local\n');
    git(folder, ['add', '-f', '.gitignore', 'secrets1.env']);
    expect(await readCarriedFiles(folder, ['secrets[1].env'])).toMatchObject([{ path: 'secrets[1].env', content: Buffer.from('TOKEN=local\n').toString('base64') }]);
    await expect(readCarriedFiles(folder, ['secrets1.env'])).rejects.toMatchObject({ code: 'file_not_ignored' });
  });

  it('gives up on a picked file whose index copy stalls within its time limit, and carries it on a retry once the copy can run', async () => {
    const folder = await tempDir();
    git(folder, ['init', '-q']);
    await fs.mkdir(path.join(folder, 'out/hidden'), { recursive: true });
    await fs.writeFile(path.join(folder, 'out/.gitignore'), 'hidden/\n');
    await fs.writeFile(path.join(folder, 'out/hidden/file1.env'), 'TOKEN=tracked\n');
    git(folder, ['add', '-f', 'out']);
    git(folder, ['commit', '-qm', 'Init']);
    git(folder, ['sparse-checkout', 'set', '--no-cone', '/*', '!/out/']);
    await fs.mkdir(path.join(folder, 'out/hidden'), { recursive: true });
    await fs.writeFile(path.join(folder, 'out/hidden/file[1].env'), 'TOKEN=local\n');
    const realSpawn = childProcess.spawn;
    const spawned = vi.spyOn(childProcess, 'spawn').mockImplementation((file, args, options) => realSpawn(file, args.map((arg) => (
      arg.includes('copyFile(process.argv') ? arg.replace(/require\('fs'\)\.copyFile[\s\S]*$/, 'setInterval(() => {}, 1000);') : arg
    )), options));
    syncBuiltinESMExports();
    try {
      const started = Date.now();
      await expect(readCarriedFiles(folder, ['out/hidden/file[1].env'])).rejects.toMatchObject({ code: 'file_not_ignored' });
      expect(Date.now() - started).toBeLessThan(5_000);
    } finally {
      spawned.mockRestore();
      syncBuiltinESMExports();
    }
    expect(await readCarriedFiles(folder, ['out/hidden/file[1].env'])).toMatchObject([{ path: 'out/hidden/file[1].env', content: Buffer.from('TOKEN=local\n').toString('base64') }]);
  });

  it.runIf(process.platform !== 'win32')('neither offers nor sends a name with a backslash for the folder file it reads like', async () => {
    const folder = await tempDir();
    git(folder, ['init', '-q']);
    await fs.writeFile(path.join(folder, '.gitignore'), '*.env\n');
    await fs.mkdir(path.join(folder, 'a'));
    await fs.writeFile(path.join(folder, 'a\\b.env'), 'TOKEN=backslash\n');
    await fs.writeFile(path.join(folder, 'a/b.env'), 'TOKEN=folder\n');
    expect((await listCarryCandidates(folder)).files.map((file) => file.path)).toEqual(['a/b.env']);
    await expect(readCarriedFiles(folder, ['a\\b.env'])).rejects.toMatchObject({ code: 'invalid_path' });
    expect(await readCarriedFiles(folder, ['a/b.env'])).toMatchObject([{ path: 'a/b.env', content: Buffer.from('TOKEN=folder\n').toString('base64') }]);
  });
});

const createFakeGitChild = () => {
  const child = new EventEmitter();
  child.stdin = null;
  child.stdout = new Readable({ read() {} });
  child.stderr = new Readable({ read() {} });
  child.exitCode = null;
  child.signalCode = null;
  child.kill = vi.fn(() => true);
  return child;
};

describe('streaming and bounding ignored carry candidates', () => {
  it('ranks suggested files ahead of a collapsed ignored directory larger than the per-directory cap', async () => {
    const folder = await tempDir();
    git(folder, ['init', '-q']);
    await fs.writeFile(path.join(folder, '.gitignore'), '.data/\nconfig/\nnode_modules/\n*.env\n');
    await Promise.all([
      fs.mkdir(path.join(folder, '.data')),
      fs.mkdir(path.join(folder, 'config')),
      fs.mkdir(path.join(folder, 'node_modules')),
    ]);
    await Promise.all([
      ...Array.from({ length: 1_200 }, (_, index) => fs.writeFile(path.join(folder, `.data/file-${String(index).padStart(4, '0')}.log`), 'x')),
      fs.writeFile(path.join(folder, '.env'), 'ROOT=1\n'),
      fs.writeFile(path.join(folder, 'config/.env'), 'CFG=1\n'),
      fs.writeFile(path.join(folder, 'node_modules/.env'), 'NO=1\n'),
    ]);

    const result = await listCarryCandidates(folder);
    expect(result.files).toHaveLength(400);
    expect(result.truncated).toBe(true);
    expect(result.files[0]).toEqual({ path: '.env', size: 7, suggested: true });
    expect(result.files[1]).toEqual({ path: 'config/.env', size: 6, suggested: true });
    expect(result.files.some((file) => file.path.includes('node_modules'))).toBe(false);
  });

  it('streams git ls-files output larger than 20 MiB without failing and keeps suggested files first', async () => {
    const folder = await tempDir();
    git(folder, ['init', '-q']);
    await fs.writeFile(path.join(folder, '.env'), 'ROOT=1\n');
    await fs.writeFile(path.join(folder, 'first.log'), 'hi\n');

    const startGit = () => {
      const child = createFakeGitChild();
      setImmediate(() => {
        const targetBytes = 22 * 1024 * 1024;
        const padding = '0'.repeat(180);
        let sent = 0;
        let index = 0;
        const pump = () => {
          const parts = ['first.log\0'];
          sent = 10;
          while (sent < targetBytes) {
            const record = `logs/item-${padding}-${index}.log\0`;
            parts.push(record);
            sent += record.length;
            index += 1;
            if (parts.length >= 512) {
              child.stdout.push(Buffer.from(parts.join('')));
              parts.length = 0;
            }
          }
          if (parts.length > 0) child.stdout.push(Buffer.from(parts.join('')));
          // Split the final suggested record across two chunks to cover boundary reassembly.
          child.stdout.push(Buffer.from('.e'));
          child.stdout.push(Buffer.from('nv\0'));
          child.stdout.push(null);
          child.stderr.push(null);
          child.emit('close', 0, null);
        };
        pump();
      });
      return child;
    };

    const result = await listCarryCandidates(folder, { startGit });
    expect(result.truncated).toBe(true);
    expect(result.files[0]).toEqual({ path: '.env', size: 7, suggested: true });
    expect(result.files.some((file) => file.path === 'first.log')).toBe(true);
  });

  it('skips nested git repositories inside ignored directories while keeping ignored siblings', async () => {
    const folder = await tempDir();
    git(folder, ['init', '-q']);
    await fs.writeFile(path.join(folder, '.gitignore'), 'ignored/\n');
    await fs.mkdir(path.join(folder, 'ignored/nested'), { recursive: true });
    git(path.join(folder, 'ignored/nested'), ['init', '-q']);
    await fs.writeFile(path.join(folder, 'ignored/nested/.env'), 'NESTED=1\n');
    await fs.writeFile(path.join(folder, 'ignored/keep.env'), 'KEEP=1\n');

    const result = await listCarryCandidates(folder);
    expect(result.truncated).toBe(false);
    expect(result.files).toEqual([{ path: 'ignored/keep.env', size: 7, suggested: false }]);
  });

  it('deduplicates non-ignored folders that contain only ignored files and omits unignored siblings', async () => {
    const folder = await tempDir();
    git(folder, ['init', '-q']);
    await fs.writeFile(path.join(folder, '.gitignore'), '*.tmp\n');
    await fs.mkdir(path.join(folder, 'only_tmp/sub'), { recursive: true });
    await fs.mkdir(path.join(folder, 'mixed'), { recursive: true });
    await Promise.all([
      fs.writeFile(path.join(folder, 'only_tmp/a.tmp'), 'a'),
      fs.writeFile(path.join(folder, 'only_tmp/sub/b.tmp'), 'bb'),
      fs.writeFile(path.join(folder, 'mixed/a.tmp'), 'a'),
      fs.writeFile(path.join(folder, 'mixed/unignored.txt'), 'keep'),
    ]);

    const result = await listCarryCandidates(folder);
    expect(result.truncated).toBe(false);
    expect(result.files.map((file) => file.path)).toEqual([
      'mixed/a.tmp',
      'only_tmp/a.tmp',
      'only_tmp/sub/b.tmp',
    ]);
  });

  it.runIf(process.platform !== 'win32')('skips symlinked files and directories inside ignored folders', async () => {
    const folder = await tempDir();
    const external = await tempDir();
    git(folder, ['init', '-q']);
    await fs.writeFile(path.join(folder, '.gitignore'), 'ignored/\n');
    await fs.mkdir(path.join(folder, 'ignored'));
    await fs.writeFile(path.join(external, 'secret.env'), 'EXT=1\n');
    await fs.symlink(external, path.join(folder, 'ignored/linked-dir'));
    await fs.symlink(path.join(external, 'secret.env'), path.join(folder, 'ignored/linked.env'));
    await fs.writeFile(path.join(folder, 'ignored/real.env'), 'REAL=1\n');

    const result = await listCarryCandidates(folder);
    expect(result.truncated).toBe(false);
    expect(result.files).toEqual([{ path: 'ignored/real.env', size: 7, suggested: false }]);
  });

  it('skips excluded directory names inside ignored folders while keeping a regular file named target', async () => {
    const folder = await tempDir();
    git(folder, ['init', '-q']);
    await fs.writeFile(path.join(folder, '.gitignore'), 'ignored/\n');
    await Promise.all([
      fs.mkdir(path.join(folder, 'ignored/node_modules'), { recursive: true }),
      fs.mkdir(path.join(folder, 'ignored/.venv'), { recursive: true }),
      fs.mkdir(path.join(folder, 'ignored/target'), { recursive: true }),
      fs.mkdir(path.join(folder, 'ignored/sub'), { recursive: true }),
    ]);
    await Promise.all([
      fs.writeFile(path.join(folder, 'ignored/node_modules/.env'), '1'),
      fs.writeFile(path.join(folder, 'ignored/.venv/.env'), '1'),
      fs.writeFile(path.join(folder, 'ignored/target/.env'), '1'),
      fs.writeFile(path.join(folder, 'ignored/sub/target'), 'file'),
    ]);

    const result = await listCarryCandidates(folder);
    expect(result.truncated).toBe(false);
    expect(result.files).toEqual([{ path: 'ignored/sub/target', size: 4, suggested: false }]);
  });

  it('excludes tracked files inside ignored directories and treats empty ignored folders as empty', async () => {
    const folder = await tempDir();
    git(folder, ['init', '-q']);
    await fs.writeFile(path.join(folder, '.gitignore'), 'ignored/\nempty/\n');
    await fs.mkdir(path.join(folder, 'ignored'));
    await fs.mkdir(path.join(folder, 'empty'));
    await fs.writeFile(path.join(folder, 'ignored/tracked.env'), 'TRACKED=1\n');
    await fs.writeFile(path.join(folder, 'ignored/local.env'), 'LOCAL=1\n');
    git(folder, ['add', '-f', 'ignored/tracked.env']);

    const result = await listCarryCandidates(folder);
    expect(result.truncated).toBe(false);
    expect(result.files).toEqual([{ path: 'ignored/local.env', size: 8, suggested: false }]);

    await fs.rm(path.join(folder, 'ignored'), { recursive: true, force: true });
    expect(await listCarryCandidates(folder)).toEqual({ files: [], truncated: false });
  });

  it('reports git stderr when ls-files fails and falls back when stderr is empty', async () => {
    const folder = await tempDir();
    git(folder, ['init', '-q']);

    const withStderr = () => {
      const child = createFakeGitChild();
      setImmediate(() => {
        child.stderr.push(Buffer.from('fatal: bad index\n'));
        child.stdout.push(null);
        child.stderr.push(null);
        child.emit('close', 128, null);
      });
      return child;
    };
    const withoutStderr = () => {
      const child = createFakeGitChild();
      setImmediate(() => {
        child.stdout.push(null);
        child.stderr.push(null);
        child.emit('close', 2, null);
      });
      return child;
    };

    await expect(listCarryCandidates(folder, { startGit: withStderr }))
      .rejects.toMatchObject({ code: 'git_failed', status: 500, message: 'fatal: bad index' });
    await expect(listCarryCandidates(folder, { startGit: withoutStderr }))
      .rejects.toMatchObject({ code: 'git_failed', status: 500, message: 'git ls-files failed' });
  });

  it('rejects immediately when already aborted and kills the child on mid-stream abort', async () => {
    const folder = await tempDir();
    git(folder, ['init', '-q']);

    const alreadyAborted = new AbortController();
    alreadyAborted.abort();
    const neverCalled = vi.fn(createFakeGitChild);
    await expect(listCarryCandidates(folder, { signal: alreadyAborted.signal, startGit: neverCalled }))
      .rejects.toMatchObject({ name: 'AbortError' });
    expect(neverCalled).not.toHaveBeenCalled();

    const controller = new AbortController();
    const child = createFakeGitChild();
    const startGit = () => {
      setImmediate(() => {
        child.stdout.push(Buffer.from('a.log\0'));
        controller.abort();
      });
      return child;
    };
    await expect(listCarryCandidates(folder, { signal: controller.signal, startGit }))
      .rejects.toMatchObject({ name: 'AbortError' });
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
  });

  it('rejects oversized records and incomplete listings from git ls-files', async () => {
    const folder = await tempDir();
    git(folder, ['init', '-q']);

    const oversizedChild = createFakeGitChild();
    const oversized = () => {
      setImmediate(() => {
        oversizedChild.stdout.push(Buffer.alloc(1024 * 1024 + 1, 'a'));
      });
      return oversizedChild;
    };
    await expect(listCarryCandidates(folder, { startGit: oversized }))
      .rejects.toMatchObject({ code: 'git_failed', status: 500, message: expect.stringMatching(/oversized record/) });
    expect(oversizedChild.kill).toHaveBeenCalledWith('SIGKILL');

    const incomplete = () => {
      const child = createFakeGitChild();
      setImmediate(() => {
        child.stdout.push(Buffer.from('trailing-without-nul'));
        child.stdout.push(null);
        child.stderr.push(null);
        child.emit('close', 0, null);
      });
      return child;
    };
    await expect(listCarryCandidates(folder, { startGit: incomplete }))
      .rejects.toMatchObject({ code: 'git_failed', status: 500, message: expect.stringMatching(/incomplete listing/) });
  });

  it('keeps prefix-similar collapsed folders distinct and skips parent folders with only excluded children', async () => {
    const folder = await tempDir();
    git(folder, ['init', '-q']);
    await fs.mkdir(path.join(folder, 'foo'), { recursive: true });
    await fs.mkdir(path.join(folder, 'foo-bar'), { recursive: true });
    await fs.mkdir(path.join(folder, 'only_excluded/node_modules'), { recursive: true });
    await Promise.all([
      fs.writeFile(path.join(folder, 'foo/inside.txt'), 'in'),
      fs.writeFile(path.join(folder, 'foo-bar/file.txt'), 'fb'),
      fs.writeFile(path.join(folder, 'only_excluded/node_modules/pkg.txt'), 'nm'),
    ]);

    const startGit = () => {
      const child = createFakeGitChild();
      setImmediate(() => {
        child.stdout.push(Buffer.from('foo/\0foo-bar/file.txt\0only_excluded/\0only_excluded/node_modules/\0'));
        child.stdout.push(null);
        child.stderr.push(null);
        child.emit('close', 0, null);
      });
      return child;
    };

    const result = await listCarryCandidates(folder, { startGit });
    expect(result.truncated).toBe(false);
    expect(result.files.map((file) => file.path)).toEqual(['foo-bar/file.txt', 'foo/inside.txt']);
  });

  it('stops a stalled git ls-files process after the 60s stall timeout', async () => {
    const folder = await tempDir();
    git(folder, ['init', '-q']);
    const child = createFakeGitChild();
    let timerArmed = false;
    const startGit = () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      timerArmed = true;
      queueMicrotask(() => {
        if (timerArmed) void vi.advanceTimersByTimeAsync(60_000);
      });
      return child;
    };
    try {
      await expect(listCarryCandidates(folder, { startGit }))
        .rejects.toMatchObject({ code: 'git_failed', status: 500, message: expect.stringMatching(/no output/) });
      expect(child.kill).toHaveBeenCalledWith('SIGKILL');
    } finally {
      timerArmed = false;
      vi.useRealTimers();
    }
  });
});

describe('moving a session to a checkout whose remote the machine cannot read', () => {
  it('names the host and what to do instead of saying the commit is not pushed', async () => {
    const checkout = await tempDir();
    git(checkout, ['init', '-q', '-b', 'main']);
    await fs.writeFile(path.join(checkout, 'a.txt'), 'a\n');
    git(checkout, ['add', '.']);
    git(checkout, ['commit', '-qm', 'a']);
    git(checkout, ['remote', 'add', 'origin', 'https://127.0.0.1:9/team/app.git']);
    const missing = 'f'.repeat(40);
    await expect(prepareCheckout({ directory: checkout, branch: 'main', commit: missing, patch: null, untracked: [] }))
      .rejects.toMatchObject({ code: 'fetch_failed', message: expect.stringMatching(/^The machine could not fetch from 127\.0\.0\.1.*Sign in to 127\.0\.0\.1 on that machine, or add its key there\.$/s) });
  });
});
