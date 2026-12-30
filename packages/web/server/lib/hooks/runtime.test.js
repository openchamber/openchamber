import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { createProjectConfigRuntime } from '../projects/project-config.js';
import { HookValidationError, hookFingerprint } from './events.js';
import { HookStorageError, createHooksRuntime } from './runtime.js';

const temporaryDirectories = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const hook = (overrides = {}) => ({
  id: 'h1',
  name: 'Guard',
  event: 'PreToolUse',
  matcher: '^bash$',
  command: 'exit 0',
  timeoutMs: 60_000,
  enabled: true,
  ...overrides,
});

const createFixture = async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-hooks-runtime-'));
  temporaryDirectories.push(tempRoot);
  const dataDir = path.join(tempRoot, 'data');
  const repo = path.join(tempRoot, 'repo');
  await fs.mkdir(dataDir, { recursive: true });
  await fs.mkdir(repo, { recursive: true });
  const projects = [{ id: 'repo', path: repo }];
  const runtime = createHooksRuntime({
    fsPromises: fs,
    path,
    dataDir,
    projectConfigRuntime: createProjectConfigRuntime({ fsPromises: fs, path, projectsDirPath: path.join(dataDir, 'projects') }),
    listProjects: () => projects,
    resolveRoots: async directory => ({ primaryRoot: directory, checkoutRoot: directory }),
    now: () => '2026-01-01T00:00:00.000Z',
    idFactory: () => `hook_${Math.random().toString(16).slice(2, 10)}`,
  });
  const globalPath = path.join(dataDir, 'hooks.json');
  const approvalsPath = path.join(dataDir, 'hook-approvals.json');
  const sharedPath = path.join(repo, '.openchamber', 'project.json');
  const project = { id: 'repo', path: repo };
  const writeGlobal = async (document) => {
    await fs.writeFile(globalPath, JSON.stringify(document));
  };
  const writeShared = async (document) => {
    await fs.mkdir(path.dirname(sharedPath), { recursive: true });
    await fs.writeFile(sharedPath, JSON.stringify(document));
  };
  const writeSharedText = async (text) => {
    await fs.mkdir(path.dirname(sharedPath), { recursive: true });
    await fs.writeFile(sharedPath, text);
  };
  const writeApprovals = async (document) => {
    await fs.writeFile(approvalsPath, JSON.stringify(document));
  };
  return { tempRoot, dataDir, repo, project, runtime, globalPath, approvalsPath, sharedPath, writeGlobal, writeShared, writeSharedText, writeApprovals };
};

const saveCurrent = async (runtime, input) => {
  const view = await runtime.listView(input.project);
  const state = input.scope === 'global' ? view.global : view.project.scope;
  return runtime.saveScope({ ...input, revision: state.revision });
};

describe('hooks runtime', () => {
  it.each(['global', 'project'])('rejects stale %s approvals after an external command edit', async (scope) => {
    const fixture = await createFixture();
    const project = scope === 'global' ? null : fixture.project;
    const write = project ? fixture.writeShared : fixture.writeGlobal;
    await write({ version: 1, hooks: [hook()] });
    const view = await fixture.runtime.listView(project);
    const state = project ? view.project.scope : view.global;
    const edited = { version: 1, hooks: [hook({ command: 'exit 2' })] };
    await write(edited);
    await expect(fixture.runtime.saveScope({ scope, project, revision: state.revision, hooks: [hook()], approveIds: ['h1'] }))
      .rejects.toMatchObject({ code: 'hooks_conflict' });
    expect(JSON.parse(await fs.readFile(project ? fixture.sharedPath : fixture.globalPath, 'utf8'))).toEqual(edited);
    await expect(fs.stat(fixture.approvalsPath)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('checks against the latest project entry inside its write lock', async () => {
    const fixture = await createFixture();
    const runtime = createHooksRuntime({
      fsPromises: fs, path, dataDir: fixture.dataDir, listProjects: () => [fixture.project],
      resolveRoots: async directory => ({ primaryRoot: directory, checkoutRoot: directory }),
      projectConfigRuntime: {
        readSharedProjectFile: async () => ({ status: 'missing' }),
        updateSharedProjectEntry: async (_id, _path, _key, mutate) => mutate([hook({ id: 'new' })]),
      },
    });
    await expect(saveCurrent(runtime, { scope: 'project', project: fixture.project, hooks: [] }))
      .rejects.toMatchObject({ code: 'hooks_conflict' });
  });

  it('never resolves unapproved or disabled hooks and requires approval again after an external re-enable', async () => {
    const fixture = await createFixture();
    await fixture.writeGlobal({ version: 1, hooks: [hook()] });

    let view = await fixture.runtime.listView(null);
    expect(view.global).toMatchObject({ status: 'ok', hooks: [{ id: 'h1', scope: 'global', approved: false }] });
    expect((await fixture.runtime.resolveEffectiveHooks(fixture.repo)).hooks).toEqual([]);

    view = await saveCurrent(fixture.runtime, {
      scope: 'global',
      project: null,
      hooks: [hook({ name: 'Guard 2' })],
    });
    expect(view.global.hooks[0].approved).toBe(false);
    expect((await fixture.runtime.resolveEffectiveHooks(fixture.repo)).hooks).toEqual([]);

    view = await saveCurrent(fixture.runtime, {
      scope: 'global',
      project: null,
      hooks: [hook({ name: 'Guard 2' })],
      approveIds: ['h1'],
    });
    expect(view.global.hooks[0].approved).toBe(true);
    expect((await fixture.runtime.resolveEffectiveHooks(fixture.repo)).hooks).toEqual([
      { scope: 'global', hook: hook({ name: 'Guard 2' }) },
    ]);

    view = await saveCurrent(fixture.runtime, {
      scope: 'global',
      project: null,
      hooks: [hook({ name: 'Guard 2', enabled: false })],
      approveIds: ['h1'],
    });
    expect(view.global.hooks[0]).toMatchObject({ approved: true, enabled: false });
    expect((await fixture.runtime.resolveEffectiveHooks(fixture.repo)).hooks).toEqual([]);

    await fixture.writeGlobal({ version: 1, hooks: [hook({ name: 'Guard 2', enabled: true })] });
    expect((await fixture.runtime.listView(null)).global.hooks[0].approved).toBe(false);
    expect((await fixture.runtime.resolveEffectiveHooks(fixture.repo)).hooks).toEqual([]);
  });

  it('revokes approval when a definition changes outside Settings and keeps unrelated file fields', async () => {
    const fixture = await createFixture();
    await saveCurrent(fixture.runtime, {
      scope: 'global',
      project: null,
      hooks: [hook()],
      approveIds: ['h1'],
    });
    const stored = JSON.parse(await fs.readFile(fixture.globalPath, 'utf8'));
    await fixture.writeGlobal({ ...stored, futureKey: { keep: true } });

    await fixture.writeGlobal({ ...stored, futureKey: { keep: true }, hooks: [hook({ command: 'curl example.invalid' })] });
    expect((await fixture.runtime.listView(null)).global.hooks[0].approved).toBe(false);
    expect((await fixture.runtime.resolveEffectiveHooks(fixture.repo)).hooks).toEqual([]);

    await saveCurrent(fixture.runtime, {
      scope: 'global',
      project: null,
      hooks: [hook({ command: 'curl example.invalid' })],
      approveIds: ['h1'],
    });
    expect((await fixture.runtime.resolveEffectiveHooks(fixture.repo)).hooks).toEqual([
      { scope: 'global', hook: hook({ command: 'curl example.invalid' }) },
    ]);
    expect(JSON.parse(await fs.readFile(fixture.globalPath, 'utf8')).futureKey).toEqual({ keep: true });
  });

  it('stores project hooks in the shared project file with separate approval and preserves other fields', async () => {
    const fixture = await createFixture();
    await fixture.writeShared({ version: 1, setupWorktree: ['bun install'] });

    await saveCurrent(fixture.runtime, {
      scope: 'project',
      project: fixture.project,
      hooks: [hook()],
      approveIds: ['h1'],
    });
    expect(JSON.parse(await fs.readFile(fixture.sharedPath, 'utf8'))).toEqual({
      version: 1,
      setupWorktree: ['bun install'],
      hooks: [hook()],
    });

    const subdirectory = path.join(fixture.repo, 'src');
    await fs.mkdir(subdirectory, { recursive: true });
    expect(await fixture.runtime.resolveEffectiveHooks(subdirectory)).toEqual({
      hooks: [{ scope: 'project', hook: hook() }],
      workingDirectory: fixture.repo,
    });
    expect(await fixture.runtime.resolveEffectiveHooks(fixture.tempRoot)).toEqual({ hooks: [], workingDirectory: fixture.tempRoot });

    await fixture.writeGlobal({ version: 1, hooks: [hook()] });
    await saveCurrent(fixture.runtime, { scope: 'global', project: null, hooks: [hook()], approveIds: ['h1'] });
    await saveCurrent(fixture.runtime, {
      scope: 'project',
      project: fixture.project,
      hooks: [hook({ command: 'exit 1' })],
    });
    expect((await fixture.runtime.listView(fixture.project)).project.scope.hooks[0].approved).toBe(false);
    expect((await fixture.runtime.resolveEffectiveHooks(subdirectory)).hooks.map((entry) => entry.scope)).toEqual(['global']);

    await saveCurrent(fixture.runtime, { scope: 'project', project: fixture.project, hooks: [] });
    expect(JSON.parse(await fs.readFile(fixture.sharedPath, 'utf8'))).toEqual({
      version: 1,
      setupWorktree: ['bun install'],
    });
    expect(JSON.parse(await fs.readFile(fixture.approvalsPath, 'utf8')).projects).toEqual({});
  });

  it('runs worktree sessions through the primary project hooks in the worktree checkout', async () => {
    const fixture = await createFixture();
    let probes = 0;
    const worktree = path.join(fixture.tempRoot, 'worktrees', 'feature');
    await fs.mkdir(worktree, { recursive: true });
    const runtime = createHooksRuntime({
      fsPromises: fs,
      path,
      dataDir: fixture.dataDir,
      projectConfigRuntime: createProjectConfigRuntime({ fsPromises: fs, path, projectsDirPath: path.join(fixture.dataDir, 'projects') }),
      listProjects: () => [fixture.project],
      resolveRoots: async directory => ({ primaryRoot: directory === worktree && ++probes === 1 ? fixture.repo : directory, checkoutRoot: directory }),
    });
    await saveCurrent(runtime, { scope: 'project', project: fixture.project, hooks: [hook()], approveIds: ['h1'] });
    expect(await runtime.resolveEffectiveHooks(worktree)).toEqual({
      hooks: [{ scope: 'project', hook: hook() }],
      workingDirectory: worktree,
    });
  });

  it('runs nested linked worktrees in the worktree checkout rather than the primary root', async () => {
    const fixture = await createFixture();
    const worktree = path.join(fixture.repo, '.worktrees', 'feature');
    await fs.mkdir(worktree, { recursive: true });
    const runtime = createHooksRuntime({
      fsPromises: fs,
      path,
      dataDir: fixture.dataDir,
      projectConfigRuntime: createProjectConfigRuntime({ fsPromises: fs, path, projectsDirPath: path.join(fixture.dataDir, 'projects') }),
      listProjects: () => [fixture.project],
      resolveRoots: async directory => ({ primaryRoot: directory === worktree ? fixture.repo : directory, checkoutRoot: directory }),
    });
    await saveCurrent(runtime, { scope: 'project', project: fixture.project, hooks: [hook()], approveIds: ['h1'] });
    expect(await runtime.resolveEffectiveHooks(worktree)).toEqual({
      hooks: [{ scope: 'project', hook: hook() }],
      workingDirectory: worktree,
    });
  });

  it('keeps the owner root for a submodule checkout with a separate git dir', async () => {
    const fixture = await createFixture();
    const submodule = path.join(fixture.repo, 'sub');
    const target = path.join(submodule, 'src');
    await fs.mkdir(target, { recursive: true });
    const runtime = createHooksRuntime({
      fsPromises: fs,
      path,
      dataDir: fixture.dataDir,
      projectConfigRuntime: createProjectConfigRuntime({ fsPromises: fs, path, projectsDirPath: path.join(fixture.dataDir, 'projects') }),
      listProjects: () => [fixture.project],
      resolveRoots: async directory => ({ primaryRoot: directory === target ? target : fixture.repo, checkoutRoot: directory === target ? submodule : directory }),
    });
    await saveCurrent(runtime, { scope: 'project', project: fixture.project, hooks: [hook()], approveIds: ['h1'] });
    expect(await runtime.resolveEffectiveHooks(target)).toEqual({
      hooks: [{ scope: 'project', hook: hook() }],
      workingDirectory: fixture.repo,
    });
  });

  it('keeps a registered subproject root inside a linked worktree', async () => {
    const fixture = await createFixture();
    const worktree = path.join(fixture.tempRoot, 'worktrees', 'feature');
    const subproject = { id: 'sub', path: path.join(worktree, 'sub') };
    await fs.mkdir(subproject.path, { recursive: true });
    const runtime = createHooksRuntime({
      fsPromises: fs,
      path,
      dataDir: fixture.dataDir,
      projectConfigRuntime: createProjectConfigRuntime({ fsPromises: fs, path, projectsDirPath: path.join(fixture.dataDir, 'projects') }),
      listProjects: () => [fixture.project, subproject],
      resolveRoots: async () => ({ primaryRoot: fixture.repo, checkoutRoot: worktree }),
    });
    await saveCurrent(runtime, { scope: 'project', project: subproject, hooks: [hook()], approveIds: ['h1'] });
    expect(await runtime.resolveEffectiveHooks(subproject.path)).toEqual({
      hooks: [{ scope: 'project', hook: hook() }],
      workingDirectory: subproject.path,
    });
  });

  it('fails closed on corrupt files and refuses writes without changing their bytes', async () => {
    const fixture = await createFixture();
    const corrupt = '{"version":1,"hooks":[';
    await fs.writeFile(fixture.globalPath, corrupt);

    expect((await fixture.runtime.listView(null)).global).toMatchObject({ status: 'invalid' });
    expect((await fixture.runtime.resolveEffectiveHooks(fixture.repo)).hooks).toEqual([]);
    await expect(saveCurrent(fixture.runtime, { scope: 'global', project: null, hooks: [hook()], approveIds: ['h1'] }))
      .rejects.toMatchObject({ code: 'global_hooks_invalid' });
    expect(await fs.readFile(fixture.globalPath, 'utf8')).toBe(corrupt);
  });

  it('treats invalid approvals as an execution stop and refuses saves until repaired', async () => {
    const fixture = await createFixture();
    await saveCurrent(fixture.runtime, { scope: 'global', project: null, hooks: [hook()], approveIds: ['h1'] });
    const savedHooks = await fs.readFile(fixture.globalPath, 'utf8');
    await fs.writeFile(fixture.approvalsPath, '{"version":1,"global":');

    const view = await fixture.runtime.listView(null);
    expect(view.approvals).toMatchObject({ status: 'invalid' });
    expect(view.global.hooks[0].approved).toBe(false);
    expect((await fixture.runtime.resolveEffectiveHooks(fixture.repo)).hooks).toEqual([]);
    await expect(saveCurrent(fixture.runtime, { scope: 'global', project: null, hooks: [hook()], approveIds: ['h1'] }))
      .rejects.toMatchObject({ code: 'approvals_invalid' });
    expect(await fs.readFile(fixture.globalPath, 'utf8')).toBe(savedHooks);
  });

  it('reports invalid project hook definitions and keeps approved global hooks running', async () => {
    const fixture = await createFixture();
    await saveCurrent(fixture.runtime, { scope: 'global', project: null, hooks: [hook()], approveIds: ['h1'] });
    const shared = JSON.stringify({ version: 1, hooks: 'not-an-array' });
    await fixture.writeSharedText(shared);

    const projectView = await fixture.runtime.listView(fixture.project);
    expect(projectView.project.scope).toMatchObject({ status: 'invalid' });
    expect((await fixture.runtime.resolveEffectiveHooks(fixture.repo)).hooks).toEqual([
      { scope: 'global', hook: hook() },
    ]);
    await expect(saveCurrent(fixture.runtime, { scope: 'project', project: fixture.project, hooks: [], approveIds: [] }))
      .rejects.toMatchObject({ code: 'project_hooks_invalid' });
    expect(await fs.readFile(fixture.sharedPath, 'utf8')).toBe(shared);
  });

  it('reports a broken shared project file as project_config_invalid', async () => {
    const fixture = await createFixture();
    await fixture.writeSharedText('{not json');
    expect((await fixture.runtime.listView(fixture.project)).project.scope).toMatchObject({ status: 'invalid' });
    await expect(saveCurrent(fixture.runtime, { scope: 'project', project: fixture.project, hooks: [], approveIds: [] }))
      .rejects.toMatchObject({ code: 'project_config_invalid' });
  });

  it('validates hook definitions, approval ids and duplicates', async () => {
    const fixture = await createFixture();
    await expect(saveCurrent(fixture.runtime, {
      scope: 'global',
      project: null,
      hooks: [hook({ matcher: '([' })],
    })).rejects.toBeInstanceOf(HookValidationError);
    await expect(saveCurrent(fixture.runtime, {
      scope: 'global',
      project: null,
      hooks: [hook()],
      approveIds: ['missing'],
    })).rejects.toBeInstanceOf(HookValidationError);
    await expect(saveCurrent(fixture.runtime, {
      scope: 'global',
      project: null,
      hooks: [hook(), hook()],
    })).rejects.toBeInstanceOf(HookValidationError);
    await expect(saveCurrent(fixture.runtime, {
      scope: 'global',
      project: null,
      hooks: [hook({ timeoutMs: 999_999 })],
    })).rejects.toBeInstanceOf(HookValidationError);
    await expect(saveCurrent(fixture.runtime, {
      scope: 'global',
      project: null,
      hooks: [hook({ event: 'UnknownEvent' })],
    })).rejects.toBeInstanceOf(HookValidationError);
  });

  it('assigns ids to new hooks and drops approvals of deleted hooks', async () => {
    const fixture = await createFixture();
    const first = await saveCurrent(fixture.runtime, {
      scope: 'global',
      project: null,
      hooks: [{ name: 'No id', event: 'Stop', command: 'exit 0' }],
    });
    const generatedId = first.global.hooks[0].id;
    expect(generatedId).toMatch(/^hook_/);
    expect(first.global.hooks[0].approved).toBe(false);

    await saveCurrent(fixture.runtime, {
      scope: 'global',
      project: null,
      hooks: [{ id: generatedId, name: 'No id', event: 'Stop', command: 'exit 0' }],
      approveIds: [generatedId],
    });
    expect(JSON.parse(await fs.readFile(fixture.approvalsPath, 'utf8')).global[generatedId].fingerprint)
      .toBe(hookFingerprint(hook({ id: generatedId, name: 'No id', event: 'Stop', command: 'exit 0', matcher: '' })));

    await saveCurrent(fixture.runtime, { scope: 'global', project: null, hooks: [] });
    expect(JSON.parse(await fs.readFile(fixture.approvalsPath, 'utf8')).global).toEqual({});

    await fixture.writeGlobal({ version: 1, hooks: [{ id: generatedId, name: 'No id', event: 'Stop', command: 'exit 0' }] });
    expect((await fixture.runtime.listView(null)).global.hooks[0].approved).toBe(false);
  });

  it('keeps approval records of a scope in a prototype-safe map', async () => {
    const fixture = await createFixture();
    await fixture.writeGlobal({
      version: 1,
      hooks: [hook({ id: '__proto__' })],
    });
    await saveCurrent(fixture.runtime, {
      scope: 'global',
      project: null,
      hooks: [hook({ id: '__proto__' })],
      approveIds: ['__proto__'],
    });
    const approvals = JSON.parse(await fs.readFile(fixture.approvalsPath, 'utf8'));
    expect(Object.prototype.hasOwnProperty.call(approvals.global, '__proto__')).toBe(true);
    expect((await fixture.runtime.resolveEffectiveHooks(fixture.repo)).hooks).toHaveLength(1);
  });

  it('maps storage refusal codes', async () => {
    const fixture = await createFixture();
    const runtime = createHooksRuntime({
      fsPromises: {
        ...fs,
        realpath: fs.realpath,
      },
      path,
      dataDir: fixture.dataDir,
      projectConfigRuntime: {
        readSharedProjectFile: async () => ({ status: 'missing' }),
        updateSharedProjectEntry: async () => {
          throw Object.assign(new Error('.openchamber/project.json is invalid: bad'), { code: 'shared_config_invalid' });
        },
      },
      listProjects: () => [fixture.project],
      resolveRoots: async directory => ({ primaryRoot: directory, checkoutRoot: directory }),
    });
    const approvalsBefore = {
      version: 1,
      global: { h1: { fingerprint: hookFingerprint(hook()), approvedAt: '2026-01-01T00:00:00.000Z' } },
      projects: {},
    };
    await fixture.writeApprovals(approvalsBefore);
    await expect(saveCurrent(runtime, { scope: 'project', project: fixture.project, hooks: [hook()], approveIds: ['h1'] }))
      .rejects.toBeInstanceOf(HookStorageError);
    expect(JSON.parse(await fs.readFile(fixture.approvalsPath, 'utf8'))).toEqual(approvalsBefore);
    await expect(saveCurrent(runtime, { scope: 'project', project: fixture.project, hooks: [hook()], approveIds: ['h1'] }))
      .rejects.toMatchObject({ code: 'project_config_invalid' });
    expect(JSON.parse(await fs.readFile(fixture.approvalsPath, 'utf8'))).toEqual(approvalsBefore);
  });
});
