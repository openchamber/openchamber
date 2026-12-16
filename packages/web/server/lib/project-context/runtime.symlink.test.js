import { afterEach, beforeEach, expect, test } from 'bun:test';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createAgentMemoryRuntime } from '../agent-memory/runtime.js';
import { createProjectContextRuntime } from './runtime.js';

const PROJECT_ID = 'path_dGVzdA';
let projectsDirPath;
let runtime;

const contextPath = () => path.join(projectsDirPath, PROJECT_ID, 'context.json');
const readJson = async (file) => JSON.parse(await fsPromises.readFile(file, 'utf8'));
const writeJson = async (file, value) => {
  await fsPromises.mkdir(path.dirname(file), { recursive: true });
  await fsPromises.writeFile(file, JSON.stringify(value), 'utf8');
};

beforeEach(async () => {
  projectsDirPath = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'oc-context-symlinks-'));
  runtime = createProjectContextRuntime({ fsPromises, path, projectsDirPath });
});

afterEach(async () => {
  await fsPromises.rm(projectsDirPath, { recursive: true, force: true });
});

test('an app-data todo save goes through a relative link to its target', async () => {
  const shared = path.join(projectsDirPath, 'shared');
  const target = path.join(shared, 'context.json');
  await writeJson(target, { version: 2, notes: [], todos: [] });
  await fsPromises.chmod(target, 0o600);
  await fsPromises.mkdir(path.dirname(contextPath()));
  const link = path.join('..', 'shared', 'context.json');
  await fsPromises.symlink(link, contextPath());
  await runtime.createTodo(PROJECT_ID, { text: 'ship it' });
  expect(await fsPromises.readlink(contextPath())).toBe(link);
  expect((await readJson(target)).todos.map((todo) => todo.text)).toEqual(['ship it']);
  expect((await fsPromises.stat(target)).mode & 0o777).toBe(0o600);
  expect(await fsPromises.readdir(shared)).toEqual(['context.json']);
});

test('a dangling context link creates its target', async () => {
  const target = path.join(projectsDirPath, 'shared', 'nested', 'context.json');
  await fsPromises.mkdir(path.dirname(contextPath()));
  await fsPromises.symlink(path.join('..', 'shared', 'nested', 'context.json'), contextPath());
  await runtime.createTodo(PROJECT_ID, { text: 'ship it' });
  expect((await fsPromises.lstat(contextPath())).isSymbolicLink()).toBe(true);
  expect((await readJson(target)).todos).toHaveLength(1);
});

test('a repository-backed todo save replaces the link in the checkout', async () => {
  const outside = path.join(projectsDirPath, 'outside.json');
  const repository = path.join(projectsDirPath, 'checkout', '.openchamber', 'notes-todos.json');
  const repoRuntime = createProjectContextRuntime({ fsPromises, path, projectsDirPath, resolveNotesTodosFile: async () => repository });
  await writeJson(outside, { notes: [], todos: [] });
  await fsPromises.mkdir(path.dirname(repository), { recursive: true });
  await fsPromises.symlink(outside, repository);
  await repoRuntime.createTodo(PROJECT_ID, { text: 'First' });
  expect((await fsPromises.lstat(repository)).isSymbolicLink()).toBe(false);
  expect((await readJson(repository)).todos.map((todo) => todo.text)).toEqual(['First']);
  expect(await readJson(outside)).toEqual({ notes: [], todos: [] });
});

test.each([true, false])('switching to repository storage preserves an aliased local store (outbound link: %s)', async (outbound) => {
  const peer = 'other-project';
  const peerFile = path.join(projectsDirPath, peer, 'context.json');
  const [owner, link] = outbound ? [peerFile, contextPath()] : [contextPath(), peerFile];
  const repository = path.join(projectsDirPath, 'checkout', '.openchamber', 'notes-todos.json');
  let enabled = false;
  const context = createProjectContextRuntime({
    fsPromises, path, projectsDirPath,
    resolveNotesTodosFile: async (projectId) => enabled && projectId === PROJECT_ID ? repository : null,
  });
  await context.createTodo(outbound ? peer : PROJECT_ID, { text: 'Shared local todo' });
  await fsPromises.mkdir(path.dirname(link), { recursive: true });
  await fsPromises.symlink(owner, link);

  await context.switchNotesTodosStorage(PROJECT_ID, {
    enabled: true, file: repository, commit: async () => { enabled = true; },
  });
  expect((await readJson(repository)).todos.map((todo) => todo.text)).toEqual(['Shared local todo']);
  expect((await context.readContext(peer)).todos.map((todo) => todo.text)).toEqual(['Shared local todo']);
  expect(await fsPromises.readlink(link)).toBe(owner);
});

test('aliased project saves cannot replace snapshots read by a concurrent save', async () => {
  const target = contextPath();
  const alias = path.join(projectsDirPath, 'another-project', 'context.json');
  await writeJson(target, { version: 2, notes: [], todos: [] });
  await fsPromises.mkdir(path.dirname(alias));
  await fsPromises.symlink(target, alias);
  const readyToCommit = Promise.withResolvers();
  const release = Promise.withResolvers();
  const blocked = createProjectContextRuntime({
    fsPromises: {
      ...fsPromises,
      async rename(from, to) {
        readyToCommit.resolve();
        await release.promise;
        await fsPromises.rename(from, to);
      },
    },
    path, projectsDirPath,
  });
  const firstSave = blocked.createTodo(PROJECT_ID, { text: 'First edit' });
  try {
    await Promise.race([readyToCommit.promise, firstSave]);
    await expect(blocked.createTodo('another-project', { text: 'Second edit' })).rejects.toMatchObject({ status: 409 });
    expect((await readJson(target)).todos).toEqual([]);
  } finally {
    release.resolve();
    await firstSave;
  }
  await blocked.createTodo('another-project', { text: 'Second edit' });
  expect((await readJson(target)).todos.map((todo) => todo.text)).toEqual(['First edit', 'Second edit']);
  expect(await fsPromises.readlink(alias)).toBe(target);
});

test('a todo save refuses to replace a file shared with agent memory', async () => {
  const memory = createAgentMemoryRuntime({ fsPromises, path, userConfigRoot: projectsDirPath, projectsDirPath });
  const global = { scope: 'global' };
  await memory.create(global, { title: 'Build', body: 'Use the default target.' });
  const target = memory.resolveTarget(global).filePath;
  const before = await fsPromises.readFile(target, 'utf8');
  await fsPromises.mkdir(path.dirname(contextPath()));
  await fsPromises.symlink(target, contextPath());
  await expect(runtime.createTodo(PROJECT_ID, { text: 'First' })).rejects.toThrow('points to an agent memory file');
  expect(await fsPromises.readFile(target, 'utf8')).toBe(before);
  expect(await fsPromises.readlink(contextPath())).toBe(target);
});
