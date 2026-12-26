import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { closeMachinesRuntimes, createMachinesRuntime } from '../nodes/wiring.js';

let root;
let app;
let registered = [];
const at = (...parts) => path.join(root, ...parts).replace(/\\/g, '/');

const git = (directory, ...args) => execFileSync('git', ['-C', directory, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { stdio: 'pipe' });

const createRepository = (name) => {
  const directory = at(name);
  fs.mkdirSync(path.join(directory, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(directory, 'docs', 'readme.md'), 'docs\n');
  git(directory, 'init', '-b', 'main');
  git(directory, 'add', '.');
  git(directory, 'commit', '-m', 'first');
  return directory;
};

const addOrigin = (directory, url) => {
  git(directory, 'remote', 'add', 'origin', url);
  git(directory, 'update-ref', 'refs/remotes/origin/main', 'main');
  git(directory, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
};

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'oc-projects-report-')));

  const main = createRepository('app');
  addOrigin(main, 'https://github.com/me/app.git');
  git(main, 'worktree', 'add', '-b', 'feature', at('app-feature'));
  git(main, 'config', 'branch.main.description', 'Main task');
  git(main, 'config', 'branch.feature.description', 'Feature task\nmore detail');
  git(main, 'config', 'branch.feature.openchamberPinned', '1700000000000 listA');

  createRepository('local');

  const two = createRepository('two');
  git(two, 'config', 'url.https://github.com/.insteadOf', 'gh:');
  addOrigin(two, 'gh:me/two.git');
  git(two, 'remote', 'add', 'upstream', 'gh:them/two.git');

  const detached = createRepository('detached');
  addOrigin(detached, 'https://github.com/me/detached.git');
  git(detached, 'worktree', 'add', '--detach', at('detached-side'));
  git(detached, 'config', 'branch.main.openchamberPinned', '1600000000000');

  git(root, 'clone', '--bare', main, at('bare.git'));
  git(at('bare.git'), 'remote', 'set-url', 'origin', 'https://github.com/me/bare.git');
  git(at('bare.git'), 'update-ref', 'refs/remotes/origin/main', 'main');
  git(at('bare.git'), 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
  git(at('bare.git'), 'worktree', 'add', at('bare-side'), 'main');
  git(at('bare.git'), 'config', 'branch.main.description', 'Bare task');

  fs.mkdirSync(at('plain'));
  fs.mkdirSync(at('orphan'));
  fs.writeFileSync(at('orphan', '.git'), `gitdir: ${at('gone', 'worktrees', 'orphan')}\n`);

  app = express();
  const machines = createMachinesRuntime({
    dataDir: at('data'),
    version: '0.0.0',
    readSettings: async () => ({ projects: registered.map((directory) => ({ path: directory })) }),
    readSessionStates: () => ({}),
    openCodeClient: () => { throw new Error('no OpenCode here'); },
    getServerId: async () => 'server-test',
    getRelayIdentity: () => Promise.reject(new Error('no relay here')),
    authenticateClientToken: async () => null,
    readSessionMetadata: async () => undefined,
    updateSessionMetadata: async () => ({ changed: false }),
    globalEventHub: { subscribeStatus: () => () => {}, subscribeEvent: () => () => {}, injectEvent: () => {} },
    broadcastUiEvent: () => {},
    buildOpenCodeUrl: () => 'http://127.0.0.1:9',
    getOpenCodeAuthHeaders: () => ({}),
  });
  machines.registerRoutes(app, express, { classifyRequestScope: () => 'local' }, {});
});

afterAll(() => {
  closeMachinesRuntimes();
  fs.rmSync(root, { recursive: true, force: true });
});

const report = async (...names) => {
  registered = names.map((name) => at(name));
  const response = await request(app).get('/api/openchamber/node/projects').expect(200);
  return response.body.projects;
};

const project = (name, fields) => ({
  directory: at(name),
  name: name.split('/').pop(),
  identity: null,
  identityUnread: false,
  defaultBranch: null,
  worktrees: [],
  ...fields,
});

const featureRow = () => ({ directory: at('app-feature'), branch: 'feature', title: 'Feature task', pinnedAt: 1700000000000, pinList: 'listA' });
const mainRow = () => ({ directory: at('app'), branch: 'main', title: 'Main task' });
const appProject = (fields) => project('app', { identity: 'github.com/me/app', prefix: '', defaultBranch: 'main', worktrees: [featureRow()], ...fields });

describe('the project report read from real repositories', () => {
  it('reports every kind of folder', async () => {
    expect(await report('app', 'app-feature', 'app/docs', 'local', 'two', 'detached', 'detached-side', 'bare.git', 'plain', 'missing', 'orphan')).toEqual([
      appProject(),
      project('app-feature', { identity: 'github.com/me/app', prefix: '', defaultBranch: 'main', worktrees: [mainRow()] }),
      project('app/docs', { identity: 'github.com/me/app', prefix: 'docs', defaultBranch: 'main', worktrees: [mainRow(), featureRow()] }),
      project('local', { prefix: '' }),
      project('two', { identity: 'github.com/me/two', prefix: '', defaultBranch: 'main' }),
      project('detached', { identity: 'github.com/me/detached', prefix: '', defaultBranch: 'main', worktrees: [{ directory: at('detached-side'), branch: null }] }),
      project('detached-side', { identity: 'github.com/me/detached', prefix: '', defaultBranch: 'main', worktrees: [{ directory: at('detached'), branch: 'main', pinnedAt: 1600000000000 }] }),
      project('bare.git', { identityUnread: true, defaultBranch: 'main', worktrees: [{ directory: at('bare-side'), branch: 'main', title: 'Bare task' }] }),
      project('plain', { identityUnread: true }),
      project('missing', { identityUnread: true }),
      project('orphan', { identityUnread: true, worktreesUnread: true }),
    ]);
  });
});

// The git stand-in is a shell script, which Git for Windows cannot be replaced with.
describe.skipIf(process.platform === 'win32')('the git processes behind the project report', () => {
  let log;
  const calls = () => fs.readFileSync(log, 'utf8').split('\n').filter(Boolean);

  const watchGit = (failing = '') => {
    const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    const script = at('git-stand-in');
    log = at('git-calls');
    const refuse = failing ? `case "$*" in *'${failing}'*) echo 'fatal: refused by the test' >&2; exit 128;; esac\n` : '';
    fs.writeFileSync(script, `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\n${refuse}exec '${real}' "$@"\n`, { mode: 0o755 });
    fs.writeFileSync(log, '');
    vi.stubEnv('OPENCHAMBER_GIT_BINARY', script);
    vi.stubEnv('GIT_BINARY', script);
  };

  afterEach(() => vi.unstubAllEnvs());

  it('reads a repository with a linked worktree with five', async () => {
    watchGit();
    expect(await report('app')).toEqual([appProject()]);
    expect(calls(), calls().join('\n')).toHaveLength(5);
  });

  it('reads a plain folder with one', async () => {
    watchGit();
    expect(await report('plain')).toEqual([project('plain', { identityUnread: true })]);
    expect(calls(), calls().join('\n')).toHaveLength(1);
  });

  it.each([
    ['the remotes', 'remote -v', { identity: null, identityUnread: true }],
    ['the default branch', 'symbolic-ref --short refs/remotes/origin/HEAD', { defaultBranch: null }],
    ['the prefix', '--show-prefix', { prefix: undefined }],
    ['the branch settings', '--get-regexp', { worktrees: [], worktreesUnread: true }],
    ['the worktree listing', 'worktree list', { worktrees: [], worktreesUnread: true }],
  ])('loses only its own field when %s cannot be read', async (_part, failing, lost) => {
    watchGit(failing);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await report('app')).toEqual([appProject(lost)]);
    vi.mocked(console.error).mockRestore();
  });

  it('asks each part by itself when the shared question fails', async () => {
    watchGit('--show-prefix --path-format=absolute');
    expect(await report('app')).toEqual([appProject()]);
  });
});
