import express from 'express';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createProjectConfigRuntime } from '../projects/project-config.js';
import { registerCommonRequestMiddleware } from '../server-frame/core-routes.js';
import { createHooksRuntime } from './runtime.js';
import { registerHookCallbackRoute, registerHooksRoutes } from './routes.js';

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

const okOutcome = (overrides = {}) => ({
  hookId: 'h1',
  hookName: 'Guard',
  scope: 'global',
  status: 'ok',
  exitCode: 0,
  ...overrides,
});

const createFixture = async (readPolicy = () => ({ permissionModes: null, policyError: null })) => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-hooks-routes-'));
  temporaryDirectories.push(tempRoot);
  const dataDir = path.join(tempRoot, 'data');
  const repo = path.join(tempRoot, 'repo');
  await fs.mkdir(dataDir, { recursive: true });
  await fs.mkdir(repo, { recursive: true });
  const projects = [{ id: 'repo', path: repo }];
  const listProjects = vi.fn(() => projects);
  const runtime = createHooksRuntime({
    fsPromises: fs,
    path,
    dataDir,
    projectConfigRuntime: createProjectConfigRuntime({ fsPromises: fs, path, projectsDirPath: path.join(dataDir, 'projects') }),
    listProjects,
    resolveRoots: async directory => ({ primaryRoot: directory, checkoutRoot: directory }),
  });
  let override = () => ({});
  const runner = {
    run: vi.fn(async (hooks, input) => ({
      ran: hooks.length,
      outcomes: hooks.map((entry) => ({ hookId: entry.hook.id, hookName: entry.hook.name, scope: entry.scope, status: 'ok', exitCode: 0 })),
      hasUpdatedInput: false,
      ...override(hooks, input),
    })),
  };
  const app = express();
  const metadata = new Map();
  const updateSessionMetadata = vi.fn(async (sessionID, decide) => {
    const patch = decide(metadata.get(sessionID));
    if (patch) metadata.set(sessionID, { ...metadata.get(sessionID), ...patch });
  });
  registerCommonRequestMiddleware(app, { express });
  registerHooksRoutes(app, { runtime });
  registerHookCallbackRoute(app, express, {
    readPolicy,
    authorizeRequest: (req) => req.headers.authorization === 'Bearer secret',
    runtime,
    runner,
    updateSessionMetadata,
  });
  return {
    app,
    listProjects,
    metadata,
    updateSessionMetadata,
    runtime,
    runner,
    repo,
    dataDir,
    globalPath: path.join(dataDir, 'hooks.json'),
    approvalsPath: path.join(dataDir, 'hook-approvals.json'),
    sharedPath: path.join(repo, '.openchamber', 'project.json'),
    revision: async (scope = 'global') => {
      const { body } = await request(app).get('/api/hooks?projectId=repo').expect(200);
      return scope === 'global' ? body.global.revision : body.project.scope.revision;
    },
    setRunnerResult: (next) => {
      override = next;
    },
  };
};

describe('hooks routes', () => {
  it.each(['global', 'project'])('preserves concurrent %s additions and approvals on a conflicting save', async (scope) => {
    const fixture = await createFixture();
    const url = `/api/hooks?scope=${scope}&projectId=repo`;
    const put = body => request(fixture.app).put(url).send(body);
    const initial = await fixture.revision(scope);
    await put({ revision: initial, hooks: [hook()] }).expect(200);
    const revision = await fixture.revision(scope);
    const newer = [hook(), hook({ id: 'h2' })];
    await put({ revision, hooks: newer, approveIds: ['h2'] }).expect(200);
    const before = await fs.readFile(fixture.approvalsPath, 'utf8');
    const stale = await put({ revision, hooks: [hook()], approveIds: ['h1'] }).expect(409);
    expect(stale.body.code).toBe('hooks_conflict');
    await put({ hooks: [] }).expect(409);
    expect(await fs.readFile(fixture.approvalsPath, 'utf8')).toBe(before);
    const file = scope === 'project' ? fixture.sharedPath : fixture.globalPath;
    expect(JSON.parse(await fs.readFile(file, 'utf8')).hooks).toEqual(newer);
    const fresh = await fixture.revision(scope);
    await put({ revision: fresh, hooks: newer, approveIds: ['h1'] }).expect(200);
    await put({ revision: fresh, hooks: [] }).expect(409);
  });

  it('returns a failure when a project guard cannot be resolved', async () => {
    const fixture = await createFixture();
    await request(fixture.app).put('/api/hooks?scope=project&projectId=repo')
      .send({ revision: await fixture.revision('project'), hooks: [hook()], approveIds: ['h1'] }).expect(200);
    fixture.listProjects.mockRejectedValueOnce(new Error('lookup failed'));
    await request(fixture.app).post('/api/openchamber/hooks/event').set('Authorization', 'Bearer secret')
      .send({ event: 'PreToolUse', directory: fixture.repo, data: { tool_name: 'bash' } }).expect(500);
    expect(fixture.runner.run).not.toHaveBeenCalled();
  });

  it('reads the global state and an optional project scope', async () => {
    const fixture = await createFixture();
    const global = await request(fixture.app).get('/api/hooks').expect(200);
    expect(global.body).toMatchObject({
      version: 1,
      approvals: { status: 'ok' },
      global: { status: 'ok', hooks: [] },
    });
    expect(global.body.events.map((entry) => entry.event)).toContain('PreToolUse');
    expect(global.body.events.find(entry => entry.event === 'UserPromptSubmit').experimental).toBe(true);
    expect(global.body.project).toBeUndefined();

    const scoped = await request(fixture.app).get('/api/hooks?projectId=repo').expect(200);
    expect(scoped.body.project).toMatchObject({
      id: 'repo',
      path: fixture.repo,
      file: '.openchamber/project.json',
      scope: { status: 'ok', hooks: [] },
    });

    await request(fixture.app).get('/api/hooks?projectId=missing').expect(404);
    await request(fixture.app).get('/api/hooks?projectId=repo&projectId=other').expect(400);
  });

  it('requires a distinct approval for child hooks and a valid parent on the authenticated callback', async () => {
    const fixture = await createFixture();
    const start = hook({ event: 'SessionStart', matcher: 'review' });
    const child = { ...start, event: 'SubagentStart' };
    const save = async (definition, approveIds) => request(fixture.app).put('/api/hooks').send({ revision: await fixture.revision(), hooks: [definition], approveIds }).expect(200);
    await save(start, ['h1']);
    const changed = await save(child, []);
    expect(changed.body.events).toContainEqual({ event: 'SubagentStart', matcherTarget: 'agent', blocking: false, experimental: true });
    expect(changed.body.global.hooks[0].approved).toBe(false);
    const callback = (data, sessionID = 'child') => request(fixture.app)
      .post('/api/openchamber/hooks/event')
      .set('Authorization', 'Bearer secret')
      .send({ event: child.event, directory: fixture.repo, sessionID, data });
    const data = { agent: 'review', parent_id: 'parent' };
    expect((await callback(data).expect(200)).body.ran).toBe(0);
    await save(child, ['h1']);
    for (const parent_id of [undefined, 123, '  ', 'child', ' child ']) {
      await callback({ ...data, parent_id }).expect(400);
    }
    await callback(data, ' ').expect(400);
    expect(fixture.runner.run).not.toHaveBeenCalled();
    fixture.setRunnerResult(() => ({ additionalContext: 'child policy', blocked: { reason: 'ignore' } }));
    const response = await callback(data).expect(200);
    expect(response.body).toEqual({ ran: 1, additionalContext: 'child policy', outcomes: [okOutcome()] });
  });

  it('reports intentional Stop skips separately from completed hooks', async () => {
    const fixture = await createFixture();
    await request(fixture.app).put('/api/hooks').send({ revision: await fixture.revision(), hooks: [hook({ event: 'Stop' })], approveIds: ['h1'] }).expect(200);
    fixture.setRunnerResult(() => ({ ran: 0, skipped: 1, outcomes: [] }));
    const response = await request(fixture.app).post('/api/openchamber/hooks/event')
      .set('Authorization', 'Bearer secret').send({ event: 'Stop', sessionID: 'idle', directory: fixture.repo }).expect(200);
    expect(response.body).toEqual({ ran: 0, skipped: 1, outcomes: [] });
    expect(fixture.updateSessionMetadata).not.toHaveBeenCalled();
  });

  it('runs late Stop observers without publishing stale results or passing delivery flags to the command', async () => {
    const fixture = await createFixture();
    await request(fixture.app).put('/api/hooks').send({ revision: await fixture.revision(), hooks: [hook({ event: 'Stop' })], approveIds: ['h1'] }).expect(200);
    const response = await request(fixture.app).post('/api/openchamber/hooks/event')
      .set('Authorization', 'Bearer secret')
      .send({ event: 'Stop', sessionID: 'idle', directory: fixture.repo, skipStopNotice: true }).expect(200);
    expect(response.body.ran).toBe(1);
    expect(fixture.runner.run.mock.calls[0][1].data).toEqual({});
    expect(fixture.updateSessionMetadata).not.toHaveBeenCalled();
  });

  it('publishes the latest Stop summary outside the model inbox without command details', async () => {
    const fixture = await createFixture();
    await request(fixture.app).put('/api/hooks').send({ revision: await fixture.revision(), hooks: [hook({ event: 'Stop' })], approveIds: ['h1'] }).expect(200);
    const stop = () => request(fixture.app).post('/api/openchamber/hooks/event')
      .set('Authorization', 'Bearer secret').send({ event: 'Stop', sessionID: 'idle', directory: fixture.repo }).expect(200);
    fixture.setRunnerResult(() => ({ outcomes: [okOutcome({ status: 'error', warning: true, reason: 'PRIVATE' })] }));
    await stop();
    expect(fixture.metadata.get('idle')).toEqual({ openchamberHookStop: {
      at: expect.any(Number), sessionID: 'idle', count: 1, status: 'warning', unsupported: false,
      outcomes: [okOutcome({ status: 'error', warning: true })],
    } });
    expect(fixture.updateSessionMetadata).toHaveBeenCalledWith('idle', expect.any(Function), { directory: fixture.repo });
    const decide = fixture.updateSessionMetadata.mock.calls[0][1];
    const current = fixture.metadata.get('idle').openchamberHookStop;
    expect(decide({ openchamberHookStop: { ...current, at: current.at + 1 } })).toBeNull();
    fixture.setRunnerResult(() => ({ outcomes: [okOutcome({ status: 'error', warning: true,
      reason: 'Stop cannot block the turn. Use a waiting form for questions.' }), okOutcome({ status: 'error' })] }));
    await stop();
    expect(fixture.metadata.get('idle').openchamberHookStop).toMatchObject({ status: 'error', unsupported: true });
    const notice = { version: 1, component: 'hindsight', code: 'usage', recall: 'late', docs: 'current', memory: 'no_change' };
    fixture.setRunnerResult(() => ({ outcomes: [okOutcome({ notice: { ...notice, private: 'private' }, reason: 'private' })] }));
    await stop();
    expect(fixture.metadata.get('idle').openchamberHookStop.outcomes).toEqual([okOutcome({ notice })]);
    const retained = { ...notice, memory: 'retained' };
    fixture.setRunnerResult(() => ({ outcomes: [okOutcome({ notice: { ...retained, topic: 'access-key-fixture-value' } })] }));
    await stop();
    expect(fixture.metadata.get('idle').openchamberHookStop.outcomes).toEqual([okOutcome({ notice: retained })]);
    fixture.setRunnerResult(() => ({ outcomes: [okOutcome({
      hookName: 'Authorization: private', hookId: 'github_pat_private', reason: 'private',
      stdout: 'private', command: 'private', status: 'error', warning: true, exitCode: 2, notice,
    })] }));
    await stop();
    expect(fixture.metadata.get('idle').openchamberHookStop.outcomes).toEqual([okOutcome({
      hookName: '', hookId: '', status: 'error', warning: true, exitCode: 2,
    })]);
    fixture.setRunnerResult(() => ({ outcomes: [okOutcome({ status: 'error', reason: 'Hook returned invalid JSON output' })] }));
    await stop();
    expect(fixture.metadata.get('idle').openchamberHookStop.outcomes).toEqual([okOutcome({ status: 'error', failure: 'invalid' })]);
    fixture.setRunnerResult(() => ({ outcomes: Array.from({ length: 100 }, () => okOutcome({ notice })) }));
    await stop();
    expect(fixture.metadata.get('idle').openchamberHookStop).toMatchObject({ count: 100, outcomes: [] });
  });

  it('saves hooks and approvals only for the scope named in the query', async () => {
    const fixture = await createFixture();
    const saved = await request(fixture.app)
      .put('/api/hooks')
      .send({ revision: await fixture.revision(), hooks: [hook()], approveIds: ['h1'] })
      .expect(200);
    expect(saved.body.global).toMatchObject({
      status: 'ok',
      hooks: [{ id: 'h1', scope: 'global', approved: true }],
    });
    expect(JSON.parse(await fs.readFile(fixture.globalPath, 'utf8'))).toEqual({ version: 1, hooks: [hook()] });

    const external = await request(fixture.app)
      .put('/api/hooks')
      .send({ revision: await fixture.revision(), hooks: [hook({ name: 'Changed elsewhere' })] })
      .expect(200);
    expect(external.body.global.hooks[0].approved).toBe(false);

    const project = await request(fixture.app)
      .put('/api/hooks?scope=project&projectId=repo')
      .send({ revision: await fixture.revision('project'), hooks: [hook({ id: 'p1' })], approveIds: ['p1'] })
      .expect(200);
    expect(project.body.project).toMatchObject({ id: 'repo' });
    expect(project.body.project.scope.hooks).toEqual([expect.objectContaining({ id: 'p1', scope: 'project', approved: true })]);
    expect(JSON.parse(await fs.readFile(fixture.sharedPath, 'utf8'))).toEqual({ version: 1, hooks: [hook({ id: 'p1' })] });

    const globalWhileViewingProject = await request(fixture.app)
      .put('/api/hooks?scope=global&projectId=repo')
      .send({ revision: await fixture.revision(), hooks: [hook({ id: 'g2' })], approveIds: ['g2'] })
      .expect(200);
    expect(globalWhileViewingProject.body.global.hooks).toEqual([expect.objectContaining({ id: 'g2', approved: true })]);
    expect(globalWhileViewingProject.body.project.scope.hooks).toEqual([expect.objectContaining({ id: 'p1', approved: true })]);
  });

  it('rejects malformed selectors, request bodies and unknown approval ids', async () => {
    const fixture = await createFixture();
    await request(fixture.app).put('/api/hooks').send({ scope: 'global', hooks: [hook()] }).expect(400);
    await request(fixture.app).put('/api/hooks?projectId=repo').send({ hooks: [hook()] }).expect(400);
    await request(fixture.app).put('/api/hooks?scope=project').send({ hooks: [hook()] }).expect(400);
    await request(fixture.app).put('/api/hooks?scope=project&projectId=missing').send({ hooks: [hook()] }).expect(404);
    await request(fixture.app).put('/api/hooks?scope=other').send({ hooks: [hook()] }).expect(400);
    await request(fixture.app).put('/api/hooks').send({ hooks: [hook({ matcher: '([' })] }).expect(400);
    const unknownApproval = await request(fixture.app)
      .put('/api/hooks')
      .send({ hooks: [hook()], approveIds: ['missing'] })
      .expect(400);
    expect(unknownApproval.body.code).toBe('invalid_hook');
    await request(fixture.app).put('/api/hooks').send('[]').set('Content-Type', 'application/json').expect(400);
    await expect(fs.readFile(fixture.globalPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('reports invalid files as state and refuses writes with 409', async () => {
    const fixture = await createFixture();
    await fs.writeFile(fixture.globalPath, '{"version":1,"hooks":[');
    const read = await request(fixture.app).get('/api/hooks').expect(200);
    expect(read.body.global).toMatchObject({ status: 'invalid' });
    const write = await request(fixture.app).put('/api/hooks').send({ hooks: [hook()], approveIds: ['h1'] }).expect(409);
    expect(write.body.code).toBe('global_hooks_invalid');
    expect(await fs.readFile(fixture.globalPath, 'utf8')).toBe('{"version":1,"hooks":[');

    await fs.writeFile(fixture.globalPath, JSON.stringify({ version: 1, hooks: [] }));
    await fs.writeFile(fixture.approvalsPath, 'not json');
    const approvalsRead = await request(fixture.app).get('/api/hooks').expect(200);
    expect(approvalsRead.body.approvals).toMatchObject({ status: 'invalid' });
    const approvalsWrite = await request(fixture.app).put('/api/hooks').send({ hooks: [hook()], approveIds: ['h1'] }).expect(409);
    expect(approvalsWrite.body.code).toBe('approvals_invalid');
  });

  it('authorizes hook callbacks and never invokes the runner for unapproved or disabled hooks', async () => {
    const fixture = await createFixture();
    const body = { event: 'PreToolUse', directory: fixture.repo, sessionID: 'ses_1', data: { tool_name: 'bash', tool_input: { command: 'ls' } } };

    await request(fixture.app).post('/api/openchamber/hooks/event').send(body).expect(401);
    await request(fixture.app).post('/api/openchamber/hooks/event').set('Authorization', 'Bearer wrong').send(body).expect(401);
    await request(fixture.app)
      .post('/api/openchamber/hooks/event')
      .set('Content-Type', 'application/json')
      .send('{')
      .expect(401);
    await request(fixture.app).post('/api/openchamber/hooks/event').set('Authorization', 'Bearer secret').send({ event: 'Unknown' }).expect(400);

    const idle = await request(fixture.app).post('/api/openchamber/hooks/event').set('Authorization', 'Bearer secret').send(body).expect(200);
    expect(idle.body).toEqual({ ran: 0 });
    expect(fixture.runner.run).not.toHaveBeenCalled();

    await request(fixture.app).put('/api/hooks').send({ revision: await fixture.revision(), hooks: [hook()], approveIds: ['h1'] }).expect(200);
    await request(fixture.app).post('/api/openchamber/hooks/event').set('Authorization', 'Bearer secret')
      .send({ event: 'PreToolUse', data: { tool_name: 'bash' } }).expect(400);
    await request(fixture.app).post('/api/openchamber/hooks/event').set('Authorization', 'Bearer secret')
      .send({ event: 'PreToolUse', directory: 'relative/repo', data: { tool_name: 'bash' } }).expect(400);
    expect(fixture.runner.run).not.toHaveBeenCalled();
    const run = await request(fixture.app).post('/api/openchamber/hooks/event').set('Authorization', 'Bearer secret').send(body).expect(200);
    expect(run.body).toEqual({ ran: 1, outcomes: [okOutcome()] });
    expect(fixture.runner.run).toHaveBeenCalledTimes(1);
    expect(fixture.runner.run.mock.calls[0][0]).toEqual([{ scope: 'global', hook: hook() }]);
    expect(fixture.runner.run.mock.calls[0][1]).toEqual({
      event: 'PreToolUse',
      directory: fixture.repo,
      workingDirectory: fixture.repo,
      sessionID: 'ses_1',
      data: { tool_name: 'bash', tool_input: { command: 'ls' } },
    });

    await request(fixture.app).put('/api/hooks').send({ revision: await fixture.revision(), hooks: [hook({ enabled: false })], approveIds: ['h1'] }).expect(200);
    fixture.runner.run.mockClear();
    await request(fixture.app).post('/api/openchamber/hooks/event').set('Authorization', 'Bearer secret').send(body).expect(200);
    expect(fixture.runner.run).not.toHaveBeenCalled();
  });

  it('forwards the incomplete-input flag to the runner for blocking events', async () => {
    const fixture = await createFixture();
    await request(fixture.app).put('/api/hooks').send({ revision: await fixture.revision(), hooks: [hook()], approveIds: ['h1'] }).expect(200);
    fixture.setRunnerResult((_hooks, input) => (
      input.inputIncomplete === true
        ? { blocked: { reason: 'incomplete input' }, hasUpdatedInput: false }
        : { hasUpdatedInput: false }
    ));
    const response = await request(fixture.app)
      .post('/api/openchamber/hooks/event')
      .set('Authorization', 'Bearer secret')
      .send({
        event: 'PreToolUse',
        directory: fixture.repo,
        data: { tool_name: 'bash', tool_input: { command: 'x'.repeat(100) } },
        inputIncomplete: true,
      })
      .expect(200);
    expect(response.body).toEqual({ ran: 1, blocked: { reason: 'incomplete input' }, outcomes: [okOutcome()] });
    expect(fixture.runner.run.mock.calls[0][1].inputIncomplete).toBe(true);
  });

  it('forwards the incomplete-input flag to the runner for observe-only events too', async () => {
    const fixture = await createFixture();
    await request(fixture.app).put('/api/hooks').send({ revision: await fixture.revision(), hooks: [hook()], approveIds: ['h1'] }).expect(200);
    fixture.setRunnerResult(() => ({ ran: 1 }));
    const response = await request(fixture.app)
      .post('/api/openchamber/hooks/event')
      .set('Authorization', 'Bearer secret')
      .send({
        event: 'PostToolUse',
        directory: fixture.repo,
        data: { tool_name: 'bash', status: 'completed' },
        inputIncomplete: true,
      })
      .expect(200);
    expect(response.body).toEqual({ ran: 1, outcomes: [okOutcome()] });
    expect(fixture.runner.run.mock.calls[0][1].inputIncomplete).toBe(true);
  });

  it('preserves required questions even when policy changes during a hook', async () => {
    let policy = { permissionModes: ['ask'], policyError: null };
    const fixture = await createFixture(() => policy);
    const evaluate = async data => (await request(fixture.app).post('/api/openchamber/hooks/event')
      .set('Authorization', 'Bearer secret').send({ event: 'PermissionRequest', directory: fixture.repo, data }).expect(200)).body;
    const automatic = { effect: 'allow', rule_effect: 'ask' };
    expect((await evaluate(automatic)).effect).toBe('ask');
    await request(fixture.app).put('/api/hooks').send({ revision: await fixture.revision(),
      hooks: [hook({ event: 'PermissionRequest' })], approveIds: ['h1'] }).expect(200);
    policy = { permissionModes: null, policyError: null };
    fixture.setRunnerResult(() => {
      policy = { permissionModes: ['ask'], policyError: null };
      return { permission: { effect: 'allow' } };
    });
    expect((await evaluate({ effect: 'ask' })).effect).toBe('ask');
    expect((await evaluate({ effect: 'allow' })).effect).toBe('allow');
    fixture.setRunnerResult(() => ({ permission: { effect: 'ask', message: 'Review this action' } }));
    expect(await evaluate({ effect: 'ask' })).toMatchObject({ effect: 'ask', message: 'Review this action' });
    fixture.setRunnerResult(() => ({ permission: { effect: 'allow' } }));
    policy = { permissionModes: null, policyError: 'invalid' };
    expect((await evaluate(automatic)).effect).toBe('ask');
    policy = { permissionModes: null, policyError: null };
    expect((await evaluate({ effect: 'ask' })).effect).toBe('allow');
  });

  it('runs approved project hooks inside their project and formats decisions for each event', async () => {
    const fixture = await createFixture();
    await request(fixture.app)
      .put('/api/hooks?scope=project&projectId=repo')
      .send({ revision: await fixture.revision('project'), hooks: [hook({ id: 'p1', event: 'PreToolUse' })], approveIds: ['p1'] })
      .expect(200);

    fixture.setRunnerResult(() => ({ blocked: { reason: 'no' }, updatedInput: { safe: true }, hasUpdatedInput: true, additionalContext: 'tool context' }));
    const tool = await request(fixture.app)
      .post('/api/openchamber/hooks/event')
      .set('Authorization', 'Bearer secret')
      .send({ event: 'PreToolUse', directory: fixture.repo, data: { tool_name: 'bash' } })
      .expect(200);
    expect(tool.body).toEqual({
      ran: 1,
      blocked: { reason: 'no' },
      updatedInput: { safe: true },
      additionalContext: 'tool context',
      outcomes: [okOutcome({ hookId: 'p1', scope: 'project' })],
    });
    expect(fixture.runner.run.mock.calls[0][0]).toEqual([{ scope: 'project', hook: hook({ id: 'p1' }) }]);

    fixture.setRunnerResult(() => ({ permission: { effect: 'deny', message: 'nope' } }));
    const permission = await request(fixture.app)
      .post('/api/openchamber/hooks/event')
      .set('Authorization', 'Bearer secret')
      .send({ event: 'PermissionRequest', directory: fixture.repo, data: { action: 'bash', effect: 'ask' } })
      .expect(200);
    expect(permission.body).toEqual({ ran: 1, effect: 'deny', message: 'nope', outcomes: [okOutcome({ hookId: 'p1', scope: 'project' })] });

    fixture.setRunnerResult(() => ({ blocked: { reason: 'prompt no' }, additionalContext: 'extra' }));
    const prompt = await request(fixture.app)
      .post('/api/openchamber/hooks/event')
      .set('Authorization', 'Bearer secret')
      .send({ event: 'UserPromptSubmit', directory: fixture.repo, data: { prompt: 'hi' } })
      .expect(200);
    expect(prompt.body).toEqual({
      ran: 1,
      blocked: { reason: 'prompt no' },
      additionalContext: 'extra',
      outcomes: [okOutcome({ hookId: 'p1', scope: 'project' })],
    });

    fixture.setRunnerResult(() => ({ additionalContext: 'session context' }));
    const sessionStart = await request(fixture.app)
      .post('/api/openchamber/hooks/event')
      .set('Authorization', 'Bearer secret')
      .send({ event: 'SessionStart', directory: fixture.repo, data: { agent: 'build' } })
      .expect(200);
    expect(sessionStart.body).toEqual({
      ran: 1,
      additionalContext: 'session context',
      outcomes: [okOutcome({ hookId: 'p1', scope: 'project' })],
    });

    fixture.setRunnerResult(() => ({}));
    const stop = await request(fixture.app)
      .post('/api/openchamber/hooks/event')
      .set('Authorization', 'Bearer secret')
      .send({ event: 'PostToolUse', directory: fixture.repo, data: { tool_name: 'bash' } })
      .expect(200);
    expect(stop.body).toEqual({ ran: 1, outcomes: [okOutcome({ hookId: 'p1', scope: 'project' })] });

    fixture.runner.run.mockRejectedValueOnce(new Error('unexpected'));
    const failed = await request(fixture.app)
      .post('/api/openchamber/hooks/event')
      .set('Authorization', 'Bearer secret')
      .send({ event: 'PostToolUse', directory: fixture.repo, data: {} })
      .expect(500);
    expect(failed.body).toEqual({ error: 'Hook evaluation failed' });
  });

  it('projects the allowed result through the callback without echoing private fields', async () => {
    const fixture = await createFixture();
    await request(fixture.app).put('/api/hooks').send({ revision: await fixture.revision(), hooks: [hook()], approveIds: ['h1'] }).expect(200);
    const notice = { version: 1, component: 'hindsight', code: 'usage', recall: 'late', docs: 'updated', memory: 'privacy' };
    fixture.setRunnerResult(() => ({ outcomes: [
      okOutcome({ notice: { ...notice, topic: 'ignored-topic', memoryText: 'private' } }),
      okOutcome({ notice: { ...notice, recall: 'private' } }),
      okOutcome({ status: 'error', warning: true, notice }),
    ] }));
    const response = await request(fixture.app).post('/api/openchamber/hooks/event').set('Authorization', 'Bearer secret')
      .send({ event: 'Stop', directory: fixture.repo, data: { message_id: 'msg' } }).expect(200);
    expect(response.body.outcomes.map((entry) => entry.notice)).toEqual([notice, undefined, undefined]);
    expect(JSON.stringify(response.body)).not.toContain('private');
  });

  it('keeps whitelisted nonblocking warning details without command or stdout', async () => {
    const fixture = await createFixture();
    await request(fixture.app).put('/api/hooks').send({ revision: await fixture.revision(), hooks: [hook()], approveIds: ['h1'] }).expect(200);
    const outcome = { hookId: 'h1', hookName: 'Optional memory', scope: 'global', status: 'error',
      warning: true, exitCode: 0, reason: 'optional dependency failed' };
    fixture.setRunnerResult(() => ({ outcomes: [{ ...outcome, command: 'private', stdout: 'private' }] }));
    const response = await request(fixture.app).post('/api/openchamber/hooks/event').set('Authorization', 'Bearer secret')
      .send({ event: 'UserPromptSubmit', directory: fixture.repo, data: {} }).expect(200);
    expect(response.body.outcomes).toEqual([outcome]);
  });

  it('sanitizes hook outcomes and keeps optional failure fields', async () => {
    const fixture = await createFixture();
    await request(fixture.app).put('/api/hooks').send({ revision: await fixture.revision(), hooks: [hook()], approveIds: ['h1'] }).expect(200);

    fixture.setRunnerResult(() => ({
      outcomes: [
        {
          hookId: 'h1',
          hookName: 'Guard',
          scope: 'global',
          status: 'error',
          exitCode: 2,
          timedOut: true,
          reason: 'timed out',
          command: 'should not leak',
          stdout: 'secret output',
        },
        {
          hookId: 'h2',
          hookName: 'Blocked guard',
          scope: 'project',
          status: 'blocked',
          reason: 'denied by policy',
        },
      ],
    }));
    const response = await request(fixture.app)
      .post('/api/openchamber/hooks/event')
      .set('Authorization', 'Bearer secret')
      .send({ event: 'PostToolUse', directory: fixture.repo, data: { tool_name: 'bash' } })
      .expect(200);
    expect(response.body).toEqual({
      ran: 1,
      outcomes: [
        {
          hookId: 'h1',
          hookName: 'Guard',
          scope: 'global',
          status: 'error',
          exitCode: 2,
          timedOut: true,
          reason: 'timed out',
        },
        {
          hookId: 'h2',
          hookName: 'Blocked guard',
          scope: 'project',
          status: 'blocked',
          reason: 'denied by policy',
        },
      ],
    });

    fixture.setRunnerResult(() => ({ outcomes: 'not-an-array' }));
    const fallback = await request(fixture.app)
      .post('/api/openchamber/hooks/event')
      .set('Authorization', 'Bearer secret')
      .send({ event: 'Stop', directory: fixture.repo, data: {} })
      .expect(200);
    expect(fallback.body).toEqual({ ran: 1, outcomes: [] });
  });
});
