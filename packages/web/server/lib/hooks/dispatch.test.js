import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, expect, it } from 'vitest';
import { createProjectConfigRuntime } from '../projects/project-config.js';
import { createServerHooks } from './server.js';

const roots = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => fs.rm(root, { recursive: true, force: true })));
});

const fixture = async ({ scope = 'project', enabled = true } = {}) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-dispatch-'));
  roots.push(root);
  const project = { id: 'repo', path: path.join(root, 'repo') };
  await fs.mkdir(project.path);
  const dataDir = path.join(root, 'data');
  const app = express();
  const hooks = createServerHooks({
    dataDir, projectConfigRuntime: createProjectConfigRuntime({ fsPromises: fs, path, projectsDirPath: path.join(dataDir, 'projects') }),
    listProjects: async () => [project], updateSessionMetadata: async () => ({ changed: false }),
  }, {});
  hooks.registerRoutes(app, express, () => true);
  app.use(express.json());
  hooks.registerSettings(app);
  const url = '/api/hooks?projectId=repo';
  const { body } = await request(app).get(url).expect(200);
  const guard = { id: 'guard', name: 'Guard', command: 'exit 2', event: 'PreToolUse', matcher: '', timeoutMs: 3000, enabled };
  const revision = scope === 'global' ? body.global.revision : body.project.scope.revision;
  await request(app).put(`${url}&scope=${scope}`).send({ revision, hooks: [guard], approveIds: ['guard'] }).expect(200);
  const evaluate = directory => request(app).post('/api/openchamber/hooks/event').send({ directory, event: 'PreToolUse', data: { tool_name: 'read' } });
  return { project, root, evaluate };
};

it('requires a valid checkout for a user guard only while it can run', async () => {
  for (const enabled of [false, true]) {
    const { project, evaluate } = await fixture({ scope: 'global', enabled });
    await fs.writeFile(path.join(project.path, '.git'), 'gitdir: ../missing/worktrees/linked\n');
    const result = await evaluate(project.path).expect(enabled ? 500 : 200);
    if (!enabled) expect(result.body).toEqual({ ran: 0 });
  }
});

it('keeps a real non-Git project but refuses an unreadable repository marker', async () => {
  const { project, root, evaluate } = await fixture();
  expect((await evaluate(project.path).expect(200)).body.blocked).toBeDefined();
  for (const parent of [root, project.path]) {
    const linked = path.join(parent, 'linked');
    await fs.mkdir(linked);
    await fs.writeFile(path.join(linked, '.git'), 'gitdir: ../missing/worktrees/linked\n');
    await evaluate(linked).expect(500);
  }
});

it('resolves an approved primary guard from a real linked checkout', async () => {
  const { root, project, evaluate } = await fixture();
  const linked = path.join(root, 'feature');
  const git = args => execFileSync('git', ['-C', project.path, ...args], { env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1' }, stdio: 'pipe' });
  git(['init', '-b', 'main']);
  git(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-m', 'initial']);
  git(['worktree', 'add', '--detach', linked]);
  expect((await evaluate(linked).expect(200)).body.blocked).toBeDefined();
});
