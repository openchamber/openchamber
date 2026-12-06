import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { runGitCommand } from '../git/service.js';
import { carryProjectFiles, fileModeOf, readIgnoredProjectFile, relativeProjectPath, writeProjectFiles } from './project-files.js';
import { readProjectFile, stageProjectFile } from './project-files-disk.js';

const directories = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const tempDir = async () => {
  const directory = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-project-files-')));
  directories.push(directory);
  return directory;
};

const base64 = (text) => Buffer.from(text).toString('base64');
const ignoredAll = { isIgnored: async () => true, git: runGitCommand };
const git = async (directory, ...args) => {
  const result = await runGitCommand(directory, args);
  expect(result.success, result.stderr || result.message).toBe(true);
  return result.stdout.trim();
};

const repository = async () => {
  const project = await tempDir();
  const worktree = await tempDir();
  await git(project, 'init', '-b', 'main');
  await fs.mkdir(path.join(project, 'apps'));
  await fs.writeFile(path.join(project, 'apps', '.gitignore'), '.env*\n.dev.vars\n');
  await git(project, 'add', 'apps/.gitignore');
  await git(project, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', 'Init');
  await git(project, 'worktree', 'add', '-b', 'fixture', worktree);
  return { project, worktree };
};

describe('project files a hub sends', () => {
  it('take only relative paths inside the project, never into .git', () => {
    expect(relativeProjectPath('.env')).toBe('.env');
    expect(relativeProjectPath('apps\\web\\.env.local')).toBe('apps/web/.env.local');
    expect(relativeProjectPath('./config/.dev.vars')).toBe('config/.dev.vars');
    expect(relativeProjectPath('../.env')).toBeNull();
    expect(relativeProjectPath('a/../../.env')).toBeNull();
    expect(relativeProjectPath('/etc/passwd')).toBeNull();
    expect(relativeProjectPath('C:/Users/x/.env')).toBeNull();
    expect(relativeProjectPath('.git/config')).toBeNull();
    expect(relativeProjectPath('.GIT/hooks/post-checkout')).toBeNull();
    expect(relativeProjectPath('nested/.git/config')).toBeNull();
    expect(relativeProjectPath('nested/.git /config')).toBeNull();
  });

  it('keep a private file private and an executable executable, and drop special bits', () => {
    expect(fileModeOf(0o600)).toBe(0o600);
    expect(fileModeOf(0o644)).toBe(0o644);
    expect(fileModeOf(0o4755)).toBe(0o755);
    expect(fileModeOf(0o700)).toBe(0o700);
    expect(fileModeOf(undefined)).toBe(0o644);
  });

  it('are written into the project and copied into a worktree made later, without replacing what the worktree has', async () => {
    const { project, worktree } = await repository();
    await fs.writeFile(path.join(worktree, 'apps/.envrc'), 'kept');

    await writeProjectFiles({ directory: path.join(project, 'apps'), files: [
      { path: '.env', content: base64('SECRET=1'), mode: 0o600 },
      { path: 'web/.dev.vars', content: base64('A=2') },
      { path: '.envrc', content: base64('from hub') },
    ] }, ignoredAll);

    expect(await fs.readFile(path.join(project, 'apps/.env'), 'utf8')).toBe('SECRET=1');
    if (process.platform !== 'win32') expect((await fs.stat(path.join(project, 'apps/.env'))).mode & 0o777).toBe(0o600);
    expect(await fs.readFile(path.join(project, 'apps/web/.dev.vars'), 'utf8')).toBe('A=2');

    await carryProjectFiles(path.join(project, 'apps'), worktree, runGitCommand);
    expect(await fs.readFile(path.join(worktree, 'apps/.env'), 'utf8')).toBe('SECRET=1');
    if (process.platform !== 'win32') expect((await fs.stat(path.join(worktree, 'apps/.env'))).mode & 0o777).toBe(0o600);
    expect(await fs.readFile(path.join(worktree, 'apps/web/.dev.vars'), 'utf8')).toBe('A=2');
    expect(await fs.readFile(path.join(worktree, 'apps/.envrc'), 'utf8')).toBe('kept');
  });

  it.runIf(process.platform !== 'win32')('refuse a path that leaves the project through a link or one git does not ignore', async () => {
    const { project } = await repository();
    const outside = await tempDir();
    await fs.symlink(outside, path.join(project, 'linked'));

    await expect(writeProjectFiles({ directory: project, files: [{ path: 'linked/.env', content: base64('x') }] }, ignoredAll))
      .rejects.toMatchObject({ code: 'path_outside_project' });
    await expect(fs.readdir(outside)).resolves.toEqual([]);

    await expect(writeProjectFiles({ directory: project, files: [{ path: '../.env', content: base64('x') }] }, ignoredAll))
      .rejects.toMatchObject({ code: 'invalid_path' });

    await expect(writeProjectFiles({ directory: project, files: [{ path: 'package.json', content: base64('{}') }] }, { ...ignoredAll, isIgnored: async () => false }))
      .rejects.toMatchObject({ code: 'path_not_ignored' });
    await expect(fs.access(path.join(project, 'package.json'))).rejects.toThrow();
  });

  it('keeps a linked checkout carry list separate and checks its destination before writing payload', async () => {
    const { project, worktree } = await repository();
    await writeProjectFiles({ directory: worktree, files: [{ path: 'apps/.env', content: base64('linked') }] }, ignoredAll);
    const linkedAdmin = await git(worktree, 'rev-parse', '--absolute-git-dir');
    const list = path.join(linkedAdmin, 'openchamber-carried-files.json');
    expect(JSON.parse(await fs.readFile(list, 'utf8'))).toEqual(['apps/.env']);
    await expect(fs.access(path.join(project, '.git/openchamber-carried-files.json'))).rejects.toThrow();
    await fs.unlink(list);
    await fs.mkdir(list);
    await expect(writeProjectFiles({ directory: worktree, files: [{ path: 'apps/.env.new', content: base64('never') }] }, ignoredAll)).rejects.toMatchObject({ code: 'path_outside_project' });
    await expect(fs.access(path.join(worktree, 'apps/.env.new'))).rejects.toThrow();
  });

  it('only carries ignored files and rechecks the worktree rules right before publication', async () => {
    const { project, worktree } = await repository();
    const relative = 'apps/.env';
    await writeProjectFiles({ directory: project, files: [{ path: relative, content: base64('fixture') }] }, ignoredAll);
    const ignoreFile = path.join(worktree, 'apps/.gitignore');
    const payload = path.join(worktree, relative);
    await fs.writeFile(ignoreFile, '');
    await carryProjectFiles(project, worktree, runGitCommand);
    await expect(fs.access(payload)).rejects.toThrow();

    await fs.writeFile(ignoreFile, '.env\n');
    const open = fs.open;
    const staged = vi.spyOn(fs, 'open').mockImplementation(async (target, flags, mode) => {
      const handle = await open(target, flags, mode);
      if (flags === 'wx') {
        const chmod = handle.chmod.bind(handle);
        handle.chmod = async (permissions) => {
          await chmod(permissions);
          await fs.writeFile(ignoreFile, '');
        };
      }
      return handle;
    });
    try {
      await carryProjectFiles(project, worktree, runGitCommand, { warn: () => undefined });
      expect(await fs.readFile(ignoreFile, 'utf8')).toBe('');
      await expect(fs.access(payload)).rejects.toThrow();
    } finally {
      staged.mockRestore();
    }
  });

  it('does not read or carry a hardlink to repository metadata through an ignored filename', async () => {
    const { project, worktree } = await repository();
    const relative = 'apps/.env';
    const source = path.join(project, relative);
    await writeProjectFiles({ directory: project, files: [{ path: relative, content: base64('fixture') }] }, ignoredAll);
    await fs.unlink(source);
    await fs.link(path.join(project, '.git/config'), source);
    expect(await readIgnoredProjectFile(project, relative, runGitCommand)).toBeNull();
    await carryProjectFiles(project, worktree, runGitCommand);
    await expect(fs.access(path.join(worktree, relative))).rejects.toThrow();
  });

  it.runIf(process.platform !== 'win32')('does not read linked parents, Git metadata or oversized files', async () => {
    const { project, worktree } = await repository();
    const outside = await tempDir();
    await fs.writeFile(path.join(outside, '.env'), 'outside');
    await writeProjectFiles({ directory: project, files: [{ path: 'apps/config/.env', content: base64('inside') }] }, ignoredAll);
    await fs.rename(path.join(project, 'apps/config'), path.join(project, 'apps/renamed'));
    await fs.symlink(outside, path.join(project, 'apps/config'), 'dir');
    await expect(readIgnoredProjectFile(project, 'apps/config/.env', runGitCommand)).rejects.toThrow();
    await expect(readIgnoredProjectFile(project, '.git/config', runGitCommand)).rejects.toThrow();
    await fs.writeFile(path.join(project, 'apps/.env.big'), Buffer.alloc(1024 * 1024 + 1));
    await expect(readIgnoredProjectFile(project, 'apps/.env.big', runGitCommand)).resolves.toBeNull();
    await carryProjectFiles(project, worktree, runGitCommand, { warn: () => undefined });
    await expect(fs.access(path.join(worktree, 'apps/config/.env'))).rejects.toThrow();
  });

  it.runIf(process.platform === 'linux')('refuses a parent replaced by a link after opening a destination', async () => {
    const { project } = await repository();
    const outside = await tempDir();
    const parent = path.join(project, 'apps/config');
    const moved = `${parent}-moved`;
    await fs.mkdir(parent);
    await fs.writeFile(path.join(outside, '.env'), 'original');
    let checks = 0;
    const isIgnored = async () => {
      if (++checks === 2) {
        await fs.rename(parent, moved);
        await fs.symlink(outside, parent, 'dir');
      }
      return true;
    };
    await expect(writeProjectFiles({ directory: project, files: [{ path: 'apps/config/.env', content: base64('fixture') }] }, { ...ignoredAll, isIgnored }))
      .rejects.toMatchObject({ code: 'path_outside_project' });
    expect(await fs.readFile(path.join(outside, '.env'), 'utf8')).toBe('original');
    await expect(fs.access(path.join(moved, '.env'))).rejects.toThrow();
    expect(await fs.readdir(moved)).toEqual([]);
  });

  it.each(['darwin', 'win32'])('writes, reads and copies with the portable checks on %s', async (platform) => {
    const project = await tempDir();
    const worktree = await tempDir();
    const original = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { ...original, value: platform });
    try {
      await stageProjectFile(project, 'config/.env', [], Buffer.from('fixture'), 0o600, true);
      const file = await readProjectFile(project, 'config/.env', 7, []);
      expect(file?.content.toString()).toBe('fixture');
      expect(await readProjectFile(project, 'config/.env', 6, [])).toBeNull();
      await stageProjectFile(worktree, 'config/.env', [], file.content, 0o600, false);
      await stageProjectFile(worktree, 'config/.env', [], Buffer.from('different'), 0o600, false);
      expect(await fs.readFile(path.join(worktree, 'config/.env'), 'utf8')).toBe('fixture');
    } finally {
      Object.defineProperty(process, 'platform', original);
    }
  });

  it.runIf(process.platform !== 'win32').each(['directory', 'symlink'])('rolls back publication if a %s replaces the parent during the portable rename', async (replacement) => {
    const project = await tempDir();
    const outside = await tempDir();
    const parent = path.join(project, 'config');
    const moved = `${parent}-moved`;
    await fs.mkdir(parent);
    await fs.writeFile(path.join(outside, 'keep'), 'unrelated');
    const proc = vi.spyOn(fs, 'statfs').mockResolvedValue({ type: 0 });
    const rename = fs.rename;
    const publish = vi.spyOn(fs, 'rename').mockImplementationOnce(async (from, to) => {
      await rename(parent, moved);
      if (replacement === 'symlink') await fs.symlink(outside, parent, 'dir');
      else await fs.mkdir(parent);
      await rename(path.join(moved, path.basename(from)), to);
    });
    try {
      await expect(stageProjectFile(project, 'config/.env', [], Buffer.from('fixture'), 0o600, true)).rejects.toThrow('file path changed');
      await expect(fs.access(path.join(parent, '.env'))).rejects.toThrow();
      expect(await fs.readdir(outside)).toEqual(['keep']);
      expect(await fs.readdir(moved)).toEqual([]);
    } finally {
      publish.mockRestore();
      proc.mockRestore();
    }
  });
});
