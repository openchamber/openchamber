import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync, spawn as spawnChild } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createWorkspaceFileNameIndex } from './workspace-file-names.js';

// A git child that prints `output` and exits, or never finishes when output is null.
const fakeSpawn = (outputs) => {
  const calls = [];
  const spawn = () => {
    calls.push(1);
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.kill = () => { child.killed = true; };
    const output = outputs[Math.min(calls.length - 1, outputs.length - 1)];
    if (output !== null) {
      queueMicrotask(() => {
        child.stdout.emit('data', Buffer.from(output));
        child.emit('close', 0);
      });
    }
    return child;
  };
  return { spawn, calls };
};

const listing = ['src/chat/Renderer.tsx', 'lib/util.ts', 'src/util.ts', ''].join('\0');

describe('createWorkspaceFileNameIndex', () => {
  it('answers every name from one listing and shares it between concurrent lookups', async () => {
    const { spawn, calls } = fakeSpawn([listing]);
    const index = createWorkspaceFileNameIndex({ spawn, resolveGitBinary: () => 'git' });
    const [renderer, util, missing] = await Promise.all([
      index.find('/repo', 'Renderer.tsx'),
      index.find('/repo', 'util.ts'),
      index.find('/repo', 'Missing.ts'),
    ]);
    expect(renderer).toEqual([path.join('/repo', 'src/chat/Renderer.tsx')]);
    expect(util).toHaveLength(2);
    expect(missing).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it('lists again once the cached listing is older than the TTL', async () => {
    let clock = 0;
    const { spawn, calls } = fakeSpawn([listing, `${listing}src/New.ts\0`]);
    const index = createWorkspaceFileNameIndex({ spawn, resolveGitBinary: () => 'git', ttlMs: 1000, now: () => clock });
    expect(await index.find('/repo', 'New.ts')).toEqual([]);
    clock = 500;
    expect(await index.find('/repo', 'New.ts')).toEqual([]);
    clock = 2000;
    expect(await index.find('/repo', 'New.ts')).toEqual([path.join('/repo', 'src/New.ts')]);
    expect(calls).toHaveLength(2);
  });

  it('reports a listing over the size cap or past the deadline as failed, not as no match', async () => {
    const big = createWorkspaceFileNameIndex({ spawn: fakeSpawn([listing]).spawn, resolveGitBinary: () => 'git', maxOutputBytes: 8 });
    expect(await big.find('/repo', 'util.ts')).toBeNull();
    const slow = createWorkspaceFileNameIndex({ spawn: fakeSpawn([null]).spawn, resolveGitBinary: () => 'git', timeoutMs: 10 });
    expect(await slow.find('/repo', 'util.ts')).toBeNull();
  });
});

describe('findLive, the lookup behind a click', () => {
  let repo;
  let listed;
  let index;
  const write = async (relative) => {
    const file = path.join(repo, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, 'x');
    return file;
  };

  beforeEach(async () => {
    repo = await mkdtemp(path.join(tmpdir(), 'oc-live-names-'));
    execFileSync('git', ['init', '-q', repo]);
    listed = 0;
    index = createWorkspaceFileNameIndex({
      spawn: (...args) => { listed += 1; return spawnChild(...args); },
      resolveGitBinary: () => 'git',
    });
  });
  afterEach(() => rm(repo, { recursive: true, force: true }));

  it('finds a file created after the listing was cached, while a render lookup keeps the cache', async () => {
    expect(await index.find(repo, 'new.md')).toEqual([]);
    const created = await write('docs/new.md');
    expect(await index.find(repo, 'new.md')).toEqual([]);
    expect(listed).toBe(1);

    expect(await index.findLive(repo, 'new.md')).toEqual([created]);
    expect(await index.find(repo, 'new.md')).toEqual([created]);
    expect(listed).toBe(2);
  });

  it('lists again when the click joins a listing that started before it', async () => {
    const { spawn, calls } = fakeSpawn(['', 'package.json\0']);
    const joined = createWorkspaceFileNameIndex({ spawn, resolveGitBinary: () => 'git' });
    const rendered = joined.find(process.cwd(), 'package.json');
    expect(await joined.findLive(process.cwd(), 'package.json')).toEqual([path.join(process.cwd(), 'package.json')]);
    expect(await rendered).toEqual([]);
    expect(calls).toHaveLength(2);
  });

  it('leaves out a tracked file deleted from the working copy', async () => {
    const gone = await write('a/notes.md');
    execFileSync('git', ['add', '-A'], { cwd: repo });
    await rm(gone);
    expect(await index.find(repo, 'notes.md')).toEqual([gone]);
    expect(await index.findLive(repo, 'notes.md')).toEqual([]);

    const kept = await write('b/notes.md');
    expect(await index.findLive(repo, 'notes.md')).toEqual([kept]);
  });

  it('finds the existing match behind more deleted ones than the match limit', async () => {
    const deleted = await Promise.all(Array.from({ length: 25 }, (_, at) => write(`a/${String(at).padStart(2, '0')}/same.ts`)));
    const kept = await write('z/same.ts');
    execFileSync('git', ['add', '-A'], { cwd: repo });
    await Promise.all(deleted.map((file) => rm(file)));
    expect(await index.findLive(repo, 'same.ts')).toEqual([kept]);
  });

  it('finds ignored files and prefers a live match from Git', async () => {
    await writeFile(path.join(repo, '.gitignore'), 'dist/\nnotes/\nnode_modules/\n');
    const setup = await write('docs/setup.md');
    await write('dist/setup.md');
    const guide = await write('notes/guide.md');
    await write('notes/plan.md');
    await write('node_modules/pkg/guide.md');

    expect(await index.findLive(repo, 'setup.md')).toEqual([setup]);
    expect(await index.findLive(repo, 'guide.md')).toEqual([guide]);
    expect(await index.find(repo, 'guide.md')).toEqual([]);

    const plan = await write('docs/plan.md');
    expect(await index.findLive(repo, 'plan.md')).toEqual([plan]);
  });

  it('walks a folder without Git at a click, and reports a missing folder or a walk past the deadline as failed', async () => {
    await rm(path.join(repo, '.git'), { recursive: true, force: true });
    const intro = await write('docs/scripts/intro.md');
    await Promise.all(Array.from({ length: 21 }, (_, at) => write(`many/${String(at).padStart(2, '0')}/same.md`)));
    expect(await index.findLive(repo, 'intro.md')).toEqual([intro]);
    expect(await index.findLive(repo, 'scripts/intro.md')).toEqual([intro]);
    expect(await index.findLive(repo, 'gone.md')).toEqual([]);
    expect(await index.findLive(repo, 'same.md')).toHaveLength(20);
    expect(await index.find(repo, 'intro.md')).toBeNull();
    expect(await index.findLive(path.join(repo, 'missing'), 'intro.md')).toBeNull();

    let clock = 0;
    const slow = createWorkspaceFileNameIndex({ spawn: spawnChild, resolveGitBinary: () => 'git', timeoutMs: 2500, now: () => (clock += 1000) });
    expect(await slow.findLive(repo, 'intro.md')).toBeNull();
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('does not follow links and skips unreadable folders', async () => {
    await rm(path.join(repo, '.git'), { recursive: true, force: true });
    const outside = await mkdtemp(path.join(tmpdir(), 'oc-live-outside-'));
    try {
      await writeFile(path.join(outside, 'secret.md'), 'x');
      const intro = await write('docs/intro.md');
      await symlink(path.join(outside, 'secret.md'), path.join(repo, 'docs/secret.md'));
      await symlink(outside, path.join(repo, 'linked'));
      await mkdir(path.join(repo, 'locked'));
      await chmod(path.join(repo, 'locked'), 0o000);

      expect(await index.findLive(repo, 'secret.md')).toEqual([]);
      expect(await index.findLive(repo, 'intro.md')).toEqual([intro]);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });
});
