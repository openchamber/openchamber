import { afterEach, describe, expect, it } from 'vitest';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createProjectConfigRuntime } from '../projects/project-config.js';
import { createProjectContextRuntime } from '../project-context/runtime.js';
import { createAgentMemoryRuntime } from '../agent-memory/runtime.js';
import { createEnvironmentStore } from '../environment/store.js';
import { createProjectIdFromPath, projectConfigFileStemOf } from '../projects/project-id.js';
import { createProjectIdentityRuntime } from './runtime.js';
import { gitIdentityIdOf } from './identity.js';

const roots = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fsPromises.rm(root, { recursive: true, force: true })));
});

const REPO = 'github.com/openchamber/openchamber';
const gitIdentity = (url = REPO) => ({ kind: 'git', id: gitIdentityIdOf(url, ''), remote: { name: 'origin', url }, subpath: '' });

// The whole storage stack runs for real; only git is answered by `remotes`.
const createStack = async () => {
  const root = await fsPromises.realpath(await fsPromises.mkdtemp(path.join(os.tmpdir(), 'oc-identity-')));
  roots.push(root);
  const projectsDirPath = path.join(root, 'projects');
  const remotes = new Map();
  const probes = [];
  let identity;
  const storageIdOf = (projectId) => identity.storageIdOf(projectId);
  const failures = { adopt: 0 };
  const config = createProjectConfigRuntime({ fsPromises, path, projectsDirPath, storageIdOf, switchNotesTodosStorage: (id, change) => context.switchNotesTodosStorage(id, change) });
  const context = createProjectContextRuntime({
    fsPromises, path, projectsDirPath, storageIdOf,
    resolveNotesTodosFile: (id) => config.resolveNotesTodosFile(id),
    isStorageShared: (id) => identity.projectIdsWithIdentity(storageIdOf(id)).length > 1,
  });
  const memory = createAgentMemoryRuntime({ fsPromises, path, projectsDirPath, userConfigRoot: root, storageIdOf });
  const environment = createEnvironmentStore({ filePath: path.join(root, 'environment.json'), storageIdOf });
  const gitConfigs = new Map();
  identity = createProjectIdentityRuntime({
    registryFilePath: path.join(root, 'project-identities.json'),
    projectsDirPath,
    fsPromises,
    path,
    probe: async (directory, projectId) => {
      probes.push(directory);
      const answer = remotes.get(directory);
      if (answer === 'fail') return { status: 'failed', reason: 'git timed out' };
      const gitConfig = gitConfigs.get(directory) ?? null;
      return { status: 'resolved', identity: answer ? gitIdentity(answer) : { kind: 'path', id: projectId }, gitConfig };
    },
    statGitConfig: async (configPath) => [...gitConfigs.values()].find((stamp) => stamp.path === configPath) ?? null,
    storageStemOf: projectConfigFileStemOf,
    adopters: [
      async () => {
        if (failures.adopt > 0) {
          failures.adopt -= 1;
          throw new Error('disk hiccup');
        }
      },
      ({ projectId, source, target }) => config.adoptPersonalSetup({ projectID: projectId, sourceStorageID: source, targetStorageID: target }),
      ({ projectId, source, target }) => context.adoptProjectContext(source, target, projectId),
      ({ source, target }) => memory.adoptProjectMemory(source, target),
      ({ source, target }) => environment.adoptProject(source, target),
    ],
    warn: () => {},
  });
  const project = (name) => {
    const projectPath = path.join(root, name);
    return { id: createProjectIdFromPath(projectPath), path: projectPath };
  };
  const remember = async (p, label) => {
    await context.createNote(p.id, { body: `${label} note` });
    await context.createPlan(p.id, { title: `${label} plan`, body: '- step' });
    await memory.create({ scope: 'project', projectId: p.id }, { title: `${label} fact`, body: `${label} remembers this` });
    await environment.updateProject(p.id, { variables: { [`${label.toUpperCase()}_VAR`]: label } });
  };
  const seen = async (p) => {
    const read = await context.readContext(p.id);
    return {
      notes: read.notes.map((note) => note.body).sort(),
      plans: read.plans.map((plan) => plan.title).sort(),
      memory: (await memory.read({ scope: 'project', projectId: p.id })).entries.map((entry) => entry.title).sort(),
      variables: environment.projectEntry(p.id).variables,
    };
  };
  return { failures, root, projectsDirPath, remotes, probes, gitConfigs, identity, config, context, memory, environment, project, remember, seen };
};

describe('project identity runtime', () => {
  it('moves an existing project\'s data to its repository identity and keeps scheduled tasks with the checkout', async () => {
    const stack = await createStack();
    const a = stack.project('a');
    await stack.remember(a, 'a');
    // A build before identities kept setup in the checkout's tasks file.
    await fsPromises.mkdir(stack.projectsDirPath, { recursive: true });
    await fsPromises.writeFile(path.join(stack.projectsDirPath, `${a.id}.json`), JSON.stringify({
      version: 1,
      scheduledTasks: [{ id: 'nightly', name: 'Nightly' }],
      'setup-worktree': ['bun install'],
    }));
    const before = await stack.seen(a);

    stack.remotes.set(a.path, REPO);
    await stack.identity.reconcile([a]);

    expect(stack.identity.storageIdOf(a.id)).toBe(gitIdentity().id);
    expect(await stack.seen(a)).toEqual(before);
    expect((await stack.config.readProjectSetup(a.id)).setupWorktree).toEqual(['bun install']);
    const tasksFile = JSON.parse(await fsPromises.readFile(path.join(stack.projectsDirPath, `${a.id}.json`), 'utf8'));
    expect(tasksFile.scheduledTasks).toEqual([{ id: 'nightly', name: 'Nightly' }]);
    expect(tasksFile).not.toHaveProperty('setup-worktree');
    await expect(fsPromises.stat(path.join(stack.projectsDirPath, a.id))).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await fsPromises.readdir(path.join(stack.projectsDirPath, '.identity-backup')))[0]).toMatch(/^path_[\w-]+-\d+$/);
    const registry = JSON.parse(await fsPromises.readFile(path.join(stack.root, 'project-identities.json'), 'utf8'));
    expect(registry.projects[a.id].identity).toEqual(gitIdentity());
  });

  it('joins two checkouts of one repository, and both show everything', async () => {
    const stack = await createStack();
    const a = stack.project('a');
    const b = stack.project('b');
    await stack.remember(a, 'a');
    await stack.remember(b, 'b');
    stack.remotes.set(a.path, REPO);
    stack.remotes.set(b.path, REPO);

    await stack.identity.reconcile([a, b]);

    const expected = {
      notes: ['a note', 'b note'],
      plans: ['a plan', 'b plan'],
      memory: ['a fact', 'b fact'],
      variables: { A_VAR: 'a', B_VAR: 'b' },
    };
    expect(await stack.seen(a)).toEqual(expected);
    expect(await stack.seen(b)).toEqual(expected);
    expect(stack.identity.projectIdsWithIdentity(gitIdentity().id).sort()).toEqual([a.id, b.id]);

    await stack.context.createNote(b.id, { body: 'written in b' });
    expect((await stack.seen(a)).notes).toContain('written in b');
  });

  it('starts a checkout whose remote changed on the new identity and leaves the old data with the other checkout', async () => {
    const stack = await createStack();
    const a = stack.project('a');
    const b = stack.project('b');
    stack.remotes.set(a.path, REPO);
    stack.remotes.set(b.path, REPO);
    await stack.identity.reconcile([a, b]);
    await stack.remember(a, 'shared');

    stack.remotes.set(a.path, 'github.com/me/fork');
    await stack.identity.reconcile([a, b]);

    expect(stack.identity.storageIdOf(a.id)).toBe(gitIdentity('github.com/me/fork').id);
    expect((await stack.seen(a)).notes).toEqual([]);
    expect((await stack.seen(b)).notes).toEqual(['shared note']);
  });

  it('carries the data along when the only checkout\'s remote changes', async () => {
    const stack = await createStack();
    const a = stack.project('a');
    stack.remotes.set(a.path, REPO);
    await stack.identity.reconcile([a]);
    await stack.remember(a, 'a');

    stack.remotes.set(a.path, 'github.com/openchamber/renamed');
    await stack.identity.reconcile([a]);

    expect(stack.identity.storageIdOf(a.id)).toBe(gitIdentity('github.com/openchamber/renamed').id);
    expect((await stack.seen(a)).notes).toEqual(['a note']);
  });

  it.each(['context.json', 'memory.json'])('keeps the old directory when adopting a %s link that needs it', async (file) => {
    const stack = await createStack();
    const project = stack.project('a');
    const remote = 'github.com/openchamber/renamed';
    stack.remotes.set(project.path, REPO);
    await stack.identity.reconcile([project]);
    await stack.remember(project, 'a');
    const before = await stack.seen(project);
    const oldDirectory = path.join(stack.projectsDirPath, gitIdentity().id);
    const newDirectory = path.join(stack.projectsDirPath, gitIdentity(remote).id);
    const oldFile = path.join(oldDirectory, file);
    const newFile = path.join(newDirectory, file);
    await fsPromises.mkdir(newDirectory);
    if (file === 'memory.json') {
      // The final target is outside the old directory, but an intermediate link is inside it.
      const shared = path.join(stack.root, 'shared-memory.json');
      await fsPromises.rename(oldFile, shared);
      await fsPromises.symlink(shared, oldFile);
    }
    await fsPromises.symlink(path.join('..', gitIdentity().id, file), newFile);
    stack.remotes.set(project.path, remote);

    await stack.identity.reconcile([project]);
    expect(stack.identity.storageIdOf(project.id)).toBe(gitIdentity(remote).id);
    expect(await stack.seen(project)).toEqual(before);
    expect((await fsPromises.lstat(newFile)).isSymbolicLink()).toBe(true);
    expect((await fsPromises.stat(oldDirectory)).isDirectory()).toBe(true);
    const registry = JSON.parse(await fsPromises.readFile(path.join(stack.root, 'project-identities.json'), 'utf8'));
    expect(registry.projects[project.id]).not.toHaveProperty('pendingFrom');
  });

  it('keeps what it knew when git fails, and skips git while the repository config is unchanged', async () => {
    const stack = await createStack();
    const a = stack.project('a');
    stack.remotes.set(a.path, REPO);
    stack.gitConfigs.set(a.path, { path: path.join(a.path, '.git', 'config'), mtimeMs: 1, size: 10 });
    await stack.identity.reconcile([a]);
    expect(stack.probes).toHaveLength(1);

    await stack.identity.reconcile([a]);
    expect(stack.probes).toHaveLength(1);

    stack.gitConfigs.set(a.path, { path: path.join(a.path, '.git', 'config'), mtimeMs: 2, size: 10 });
    stack.remotes.set(a.path, 'fail');
    await stack.identity.reconcile([a]);
    expect(stack.probes).toHaveLength(2);
    expect(stack.identity.storageIdOf(a.id)).toBe(gitIdentity().id);
  });

  it('rebuilds an unreadable registry without losing the data stored under an identity', async () => {
    const stack = await createStack();
    const a = stack.project('a');
    stack.remotes.set(a.path, REPO);
    await stack.identity.reconcile([a]);
    await stack.remember(a, 'a');
    await fsPromises.writeFile(path.join(stack.root, 'project-identities.json'), '{ not json');

    const fresh = createProjectIdentityRuntime({
      registryFilePath: path.join(stack.root, 'project-identities.json'),
      projectsDirPath: stack.projectsDirPath,
      fsPromises,
      path,
      probe: async () => ({ status: 'resolved', identity: gitIdentity(), gitConfig: null }),
      statGitConfig: async () => null,
      storageStemOf: projectConfigFileStemOf,
      adopters: [],
      warn: () => {},
    });
    await fresh.load();
    expect(fresh.storageIdOf(a.id)).toBe(a.id);
    await fresh.reconcile([a]);
    expect(fresh.storageIdOf(a.id)).toBe(gitIdentity().id);
    expect((await stack.context.readContext(a.id)).notes.map((note) => note.body)).toEqual(['a note']);
  });

  it('leaves a repository\'s data with a checkout added in the same pass when another checkout moves away', async () => {
    const stack = await createStack();
    const a = stack.project('a');
    stack.remotes.set(a.path, REPO);
    await stack.identity.reconcile([a]);
    await stack.remember(a, 'a');

    const b = stack.project('b');
    stack.remotes.set(a.path, 'github.com/me/fork');
    stack.remotes.set(b.path, REPO);
    await stack.identity.reconcile([a, b]);

    expect((await stack.seen(b)).notes).toEqual(['a note']);
    expect((await stack.seen(a)).notes).toEqual([]);
  });

  it('finishes a failed move before following a second remote change', async () => {
    const stack = await createStack();
    const a = stack.project('a');
    await stack.remember(a, 'a');
    stack.remotes.set(a.path, REPO);
    stack.failures.adopt = 1;
    await stack.identity.reconcile([a]);

    stack.remotes.set(a.path, 'github.com/openchamber/renamed');
    await stack.identity.reconcile([a]);
    await stack.identity.reconcile([a]);

    expect(stack.identity.storageIdOf(a.id)).toBe(gitIdentity('github.com/openchamber/renamed').id);
    expect((await stack.seen(a)).notes).toEqual(['a note']);
  });

  it('imports a second checkout\'s pre-context notes and keeps the losing setup value in the backup', async () => {
    const stack = await createStack();
    const a = stack.project('a');
    const b = stack.project('b');
    await stack.remember(a, 'a');
    await stack.config.updateProjectSetup(a.id, { createWorktreeCommand: 'wt-a' });
    await fsPromises.writeFile(path.join(stack.projectsDirPath, `${projectConfigFileStemOf(b.id)}.json`), JSON.stringify({
      projectNotes: 'old note in b',
      createWorktreeCommand: 'wt-b',
    }));
    stack.remotes.set(a.path, REPO);
    stack.remotes.set(b.path, REPO);

    await stack.identity.reconcile([a, b]);

    expect((await stack.seen(a)).notes).toEqual(['a note', 'old note in b']);
    expect((await stack.config.readProjectSetup(b.id)).personal.createWorktreeCommand).toBe('wt-a');
    const backups = await fsPromises.readdir(path.join(stack.projectsDirPath, '.identity-backup'));
    const kept = await Promise.all(backups.map((dir) => fsPromises.readFile(path.join(stack.projectsDirPath, '.identity-backup', dir, 'setup.json'), 'utf8').catch(() => '')));
    expect(kept.join('\n')).toContain('wt-b');
  });

  it('keeps the other checkout\'s notes when one checkout moves its notes into the repository', async () => {
    const stack = await createStack();
    const a = stack.project('a');
    const b = stack.project('b');
    await fsPromises.mkdir(a.path, { recursive: true });
    stack.remotes.set(a.path, REPO);
    stack.remotes.set(b.path, REPO);
    await stack.identity.reconcile([a, b]);
    await stack.context.createNote(b.id, { body: 'shared note' });

    await stack.config.updateProjectSetup(a.id, { notesTodosInRepository: true });

    expect((await stack.config.readProjectSetup(a.id)).personal.notesTodosInRepository).toBe(true);
    expect((await stack.config.readProjectSetup(b.id)).personal.notesTodosInRepository).toBe(false);
    expect((await stack.seen(b)).notes).toEqual(['shared note']);
    expect((await stack.seen(a)).notes).toEqual(['shared note']);
  });

  it('leaves an environment entry under its old key when the joined one would break the limits', async () => {
    const stack = await createStack();
    const a = stack.project('a');
    const b = stack.project('b');
    const variables = (prefix) => Object.fromEntries(Array.from({ length: 150 }, (_, index) => [`${prefix}_${index}`, 'x']));
    await stack.environment.updateProject(a.id, { variables: variables('A') });
    await stack.environment.updateProject(b.id, { variables: variables('B') });
    stack.remotes.set(a.path, REPO);
    stack.remotes.set(b.path, REPO);

    await stack.identity.reconcile([a, b]);

    expect(Object.keys(stack.environment.projectEntry(a.id).variables)).toHaveLength(150);
    const reread = createEnvironmentStore({ filePath: path.join(stack.root, 'environment.json') });
    expect(reread.projectEntry(b.id).variables.B_0).toBe('x');
    const registry = JSON.parse(await fsPromises.readFile(path.join(stack.root, 'project-identities.json'), 'utf8'));
    expect(registry.projects[b.id].pendingFrom).toBe(b.id);
  });

  it('drops a failed move when a checkout joining the old identity will use its data', async () => {
    const stack = await createStack();
    const a = stack.project('a');
    stack.remotes.set(a.path, REPO);
    await stack.identity.reconcile([a]);
    await stack.remember(a, 'a');
    stack.remotes.set(a.path, 'github.com/me/fork');
    stack.failures.adopt = 1;
    await stack.identity.reconcile([a]);

    const b = stack.project('b');
    stack.remotes.set(b.path, REPO);
    await stack.identity.reconcile([a, b]);

    expect((await stack.seen(b)).notes).toEqual(['a note']);
    expect(stack.identity.storageIdOf(a.id)).toBe(gitIdentity('github.com/me/fork').id);
  });
});
