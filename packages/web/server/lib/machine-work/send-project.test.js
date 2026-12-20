import childProcess, { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';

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
