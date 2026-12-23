import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { consumeRelayProof, relayProofHeaders } from '../relay/provenance.js';
import { markHubRequest } from '../upstreams/own-origin.js';
import { claudeSignIn } from './claude-sign-in.js';
import { registerEnvironmentRoutes } from './routes.js';
import { createEnvironmentStore } from './store.js';

describe('environment routes', () => {
  let root;
  let store;
  let runtime;
  let app;
  let onClaudeConfigChanged;
  let openCode;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-environment-routes-'));
    store = createEnvironmentStore({ filePath: path.join(root, 'environment.json') });
    runtime = {
      projectStatus: vi.fn(() => null),
      invalidateProject: vi.fn(),
      reloadProject: vi.fn(async () => ({ state: 'applied', count: 3, at: 1 })),
    };
    app = express();
    app.use(express.json());
    // The relay's ingress marks its requests this way before any route sees them.
    app.use((req, _res, next) => { consumeRelayProof(req); next(); });
    onClaudeConfigChanged = vi.fn();
    openCode = { managed: true, local: true };
    registerEnvironmentRoutes(app, {
      store,
      runtime,
      readClaudeConfigDir: () => store.userVariables().CLAUDE_CONFIG_DIR,
      onClaudeConfigChanged,
      isManagedOpenCode: () => openCode.managed,
      openCodeSharesFilesystem: () => openCode.local,
      listProjects: async () => [{ id: 'path_project', path: '/repo' }],
    });
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('stores user variables and never answers a value', async () => {
    const saved = await request(app).put('/api/environment').send({ variables: { API_TOKEN: 'secret-value' } });
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({ names: ['API_TOKEN'], secrets: [], canSaveSecrets: true });

    const read = await request(app).get('/api/environment');
    expect(read.body).toEqual({ names: ['API_TOKEN'], secrets: [], canSaveSecrets: true });
    expect(read.text).not.toContain('secret-value');
  });

  it('answers 400 for a malformed update', async () => {
    const response = await request(app).put('/api/environment').send({ variables: { 'BAD NAME': 'x' } });
    expect(response.status).toBe(400);
    expect(onClaudeConfigChanged).not.toHaveBeenCalled();
  });

  it('announces a successfully saved or removed Claude home, without its value', async () => {
    await request(app).put('/api/environment').send({ variables: { OTHER: 'value' } });
    expect(onClaudeConfigChanged).not.toHaveBeenCalled();
    await request(app).put('/api/environment').send({ variables: { CLAUDE_CONFIG_DIR: '/selected' } });
    expect(onClaudeConfigChanged.mock.calls).toEqual([[]]);
    // Saving the same home again leaves the effective selection as it was.
    await request(app).put('/api/environment').send({ variables: { CLAUDE_CONFIG_DIR: '/selected' } });
    expect(onClaudeConfigChanged.mock.calls).toEqual([[]]);
    await request(app).put('/api/environment').send({ variables: { CLAUDE_CONFIG_DIR: null } });
    expect(onClaudeConfigChanged.mock.calls).toEqual([[], []]);
  });

  it('answers 500 when the stored file is broken instead of an empty list', async () => {
    fs.writeFileSync(path.join(root, 'environment.json'), 'broken');
    const response = await request(app).get('/api/environment');
    expect(response.status).toBe(500);
  });

  it('saves a project environment and forgets what the runtime kept for it', async () => {
    const response = await request(app)
      .put('/api/environment/projects/path_project')
      .send({ variables: { DATABASE_URL: 'postgres://user:pw@db' }, command: 'direnv export json' });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ names: ['DATABASE_URL'], command: 'direnv export json', secrets: [], agents: true, status: null, canSaveSecrets: true });
    expect(response.text).not.toContain('postgres://');
    expect(runtime.invalidateProject).toHaveBeenCalledWith('path_project');
  });

  it('keeps what the runtime kept for a project when only its saved secrets change', async () => {
    const response = await request(app).put('/api/environment/projects/path_project').send({ secrets: { API_TOKEN: 'tok' } });
    expect(response.status).toBe(200);
    expect(response.body.secrets).toEqual(['API_TOKEN']);
    expect(runtime.invalidateProject).not.toHaveBeenCalled();
  });

  it('refuses saved secrets inside an isolated space and keeps its variables working', async () => {
    const spaceStore = createEnvironmentStore({ filePath: path.join(root, 'space.json'), savesSecrets: false });
    const space = express();
    space.use(express.json());
    registerEnvironmentRoutes(space, { store: spaceStore, runtime, listProjects: async () => [], isManagedOpenCode: () => true, openCodeSharesFilesystem: () => true });

    expect((await request(space).get('/api/environment')).body.canSaveSecrets).toBe(false);
    expect((await request(space).get('/api/environment/projects/path_project')).body.canSaveSecrets).toBe(false);
    const user = await request(space).put('/api/environment').send({ secrets: { API_TOKEN: 'tok' } });
    expect(user.status).toBe(400);
    const project = await request(space).put('/api/environment/projects/path_project').send({ variables: { DEBUG: '1' }, secrets: { API_TOKEN: 'tok' } });
    expect(project.status).toBe(400);
    expect(spaceStore.projectSecrets('path_project')).toEqual({});
    expect(spaceStore.projectEntry('path_project').variables).toEqual({});
    expect(fs.existsSync(path.join(root, 'space.json'))).toBe(false);

    const variables = await request(space).put('/api/environment').send({ variables: { DEBUG: '1' } });
    expect(variables.status).toBe(200);
  });

  it('signs in to the Claude home the failed login uses, whatever the terminal environment says', async () => {
    const commandFor = async (query = {}) => (await request(app).get('/api/environment/claude-sign-in').query(query)).body.command;
    await store.updateUser({ variables: { CLAUDE_CONFIG_DIR: '/home/me/user-claude' } });
    const pinned = claudeSignIn('/work/claude home');

    expect(await commandFor()).toBe(claudeSignIn('/home/me/user-claude').command);
    expect(await commandFor({ home: '/work/claude home' })).toBe(pinned.command);

    openCode.managed = false;
    expect(await commandFor()).toBeNull();
    expect(await commandFor({ home: '/work/claude home' })).toBe(pinned.command);

    openCode.local = false;
    expect(await commandFor({ home: '/work/claude home' })).toBeNull();
  });

  it('writes the command for the shell that runs it and gives none for a home it cannot quote', () => {
    expect(claudeSignIn(null, 'linux')).toEqual({ command: 'env -u CLAUDE_CONFIG_DIR claude auth login' });
    expect(claudeSignIn('/a b/$(id)', 'darwin')).toEqual({ command: "env CLAUDE_CONFIG_DIR='/a b/$(id)' claude auth login" });
    expect(claudeSignIn('C:\\a b', 'win32')).toEqual({ command: "$env:CLAUDE_CONFIG_DIR = 'C:\\a b'; claude auth login", shell: 'powershell' });
    expect(claudeSignIn(null, 'win32')).toEqual({ command: '$env:CLAUDE_CONFIG_DIR = $null; claude auth login', shell: 'powershell' });
    for (const home of ["/a'; id; '", '/a\nid', 'relative', '']) expect(claudeSignIn(home, 'linux')).toEqual({ command: null });
  });

  it('refuses a project id that is not one', async () => {
    const response = await request(app).put('/api/environment/projects/__proto__').send({ command: 'x' });
    expect(response.status).toBe(400);
  });

  it('runs the command in the project on reload', async () => {
    await store.updateProject('path_project', { command: 'direnv export json' });
    runtime.projectStatus.mockReturnValue({ state: 'applied', count: 3, at: 1 });
    const response = await request(app).post('/api/environment/projects/path_project/reload');
    expect(response.status).toBe(200);
    expect(runtime.reloadProject).toHaveBeenCalledWith('path_project', '/repo');
    expect(response.body.status).toEqual({ state: 'applied', count: 3, at: 1 });
  });

  it('answers 404 when reloading a project that is not configured', async () => {
    const response = await request(app).post('/api/environment/projects/path_other/reload');
    expect(response.status).toBe(404);
  });

  it('refuses every request from a paired hub and changes nothing', async () => {
    await store.updateUser({ variables: { A: '1' } });
    const fromHub = express();
    fromHub.use(express.json(), (req, _res, next) => { markHubRequest(req, 'hub-server'); next(); });
    registerEnvironmentRoutes(fromHub, {
      store,
      runtime,
      isManagedOpenCode: () => true,
      openCodeSharesFilesystem: () => true,
      listProjects: async () => [{ id: 'path_project', path: '/repo' }],
    });
    const routes = [
      ['get', '/api/environment'],
      ['put', '/api/environment'],
      ['get', '/api/environment/claude-sign-in'],
      ['get', '/api/environment/projects/path_project'],
      ['put', '/api/environment/projects/path_project'],
      ['post', '/api/environment/projects/path_project/reload'],
    ];
    for (const [method, route] of routes) {
      const response = await request(fromHub)[method](route).send({ variables: { B: '2' } });
      expect([method, route, response.status, response.body.code]).toEqual([method, route, 403, 'host_only_route']);
    }
    expect(store.userVariables()).toEqual({ A: '1' });
    expect(store.describeProject('path_project').names).toEqual([]);
    expect(runtime.reloadProject).not.toHaveBeenCalled();
  });

  describe('a saved secret\'s value and the connection it travels on', () => {
    const FAKE_VALUE = 'fake-secret-value-for-tests';
    const fromAnotherComputer = (req) => req.set('X-Forwarded-For', '192.168.1.20');
    const overHttps = (req) => req.set('X-Forwarded-Proto', 'https').set('X-Forwarded-For', '203.0.113.9');
    const throughTheRelay = (req) => req.set(relayProofHeaders()).set('X-Forwarded-For', '203.0.113.9');
    const onThisComputer = (req) => req;

    it('refuses a value over plain HTTP from another computer, saves nothing, and says why', async () => {
      const read = await fromAnotherComputer(request(app).get('/api/environment'));
      expect(read.body.canSaveSecrets).toBe(false);
      const project = await fromAnotherComputer(request(app).get('/api/environment/projects/path_project'));
      expect(project.body.canSaveSecrets).toBe(false);

      const user = await fromAnotherComputer(request(app).put('/api/environment')).send({ secrets: { API_TOKEN: FAKE_VALUE } });
      const scoped = await fromAnotherComputer(request(app).put('/api/environment/projects/path_project')).send({ variables: { DEBUG: '1' }, secrets: { API_TOKEN: FAKE_VALUE } });
      expect([user.status, scoped.status]).toEqual([403, 403]);
      expect([user.body.code, scoped.body.code]).toEqual(['insecure_connection', 'insecure_connection']);
      expect(user.text + scoped.text).not.toContain(FAKE_VALUE);
      expect(store.userSecrets()).toEqual({});
      expect(store.projectSecrets('path_project')).toEqual({});
      expect(store.projectEntry('path_project').variables).toEqual({});
    });

    it.each([
      ['over HTTPS', overHttps],
      ['through the relay', throughTheRelay],
      ['on this computer', onThisComputer],
    ])('accepts a value %s, for the user and a project', async (_name, route) => {
      expect((await route(request(app).get('/api/environment'))).body.canSaveSecrets).toBe(true);
      const user = await route(request(app).put('/api/environment')).send({ secrets: { API_TOKEN: FAKE_VALUE } });
      const scoped = await route(request(app).put('/api/environment/projects/path_project')).send({ secrets: { DEPLOY_TOKEN: FAKE_VALUE } });
      expect([user.status, scoped.status]).toEqual([200, 200]);
      expect(user.body).toMatchObject({ secrets: ['API_TOKEN'], canSaveSecrets: true });
      expect(scoped.body).toMatchObject({ secrets: ['DEPLOY_TOKEN'], canSaveSecrets: true });
      expect(user.text + scoped.text).not.toContain(FAKE_VALUE);
      expect(store.userSecrets()).toEqual({ API_TOKEN: FAKE_VALUE });
      expect(store.projectSecrets('path_project')).toEqual({ DEPLOY_TOKEN: FAKE_VALUE });
    });

    it('refuses to add a name that is already saved, for the user and a project, and keeps its value', async () => {
      for (const [route, saved] of [
        ['/api/environment', () => store.userSecrets()],
        ['/api/environment/projects/path_project', () => store.projectSecrets('path_project')],
      ]) {
        const add = (secrets) => request(app).put(route).send({ secrets, onlyNewSecrets: true });
        expect((await add({ API_TOKEN: FAKE_VALUE })).status).toBe(200);
        const again = await add({ API_TOKEN: 'fake-other-value', OTHER_TOKEN: 'fake-other-value' });
        expect([again.status, again.body.code]).toEqual([409, 'secret_exists']);
        expect(again.text).not.toContain('fake-other-value');
        expect(saved()).toEqual({ API_TOKEN: FAKE_VALUE });

        const replaced = await request(app).put(route).send({ secrets: { API_TOKEN: 'fake-other-value' }, onlyNewSecrets: false });
        expect(replaced.status).toBe(200);
        expect(saved()).toEqual({ API_TOKEN: 'fake-other-value' });
      }
    });

    it('answers a value over plain HTTP 403 whatever the shape of the update around it', async () => {
      const secretUpdates = [
        { API_TOKEN: 'a'.repeat(32_001) },
        { '1_NOT_A_NAME': FAKE_VALUE },
        { [`A${'B'.repeat(300)}`]: FAKE_VALUE },
        { API_TOKEN: FAKE_VALUE, OTHER_TOKEN: 42 },
        { API_TOKEN: FAKE_VALUE, OTHER_TOKEN: { nested: FAKE_VALUE } },
        { API_TOKEN: null, OTHER_TOKEN: false },
        [FAKE_VALUE],
      ];
      for (const secrets of secretUpdates) {
        const user = await fromAnotherComputer(request(app).put('/api/environment')).send({ secrets, unknown: true });
        const scoped = await fromAnotherComputer(request(app).put('/api/environment/projects/path_project')).send({ secrets, command: 42 });
        expect([user.status, user.body.code, scoped.status, scoped.body.code]).toEqual([403, 'insecure_connection', 403, 'insecure_connection']);
        expect(user.text + scoped.text).not.toContain(FAKE_VALUE);
      }
      expect(store.userSecrets()).toEqual({});
      expect(store.projectSecrets('path_project')).toEqual({});
    });

    it('names the secret rules for a name or value the variable rules refuse too', async () => {
      for (const secrets of [{ API_TOKEN: 'a'.repeat(32_001) }, { [`A${'B'.repeat(300)}`]: FAKE_VALUE }, { API_TOKEN: FAKE_VALUE, OTHER_TOKEN: 42 }]) {
        const user = await request(app).put('/api/environment').send({ secrets });
        const scoped = await request(app).put('/api/environment/projects/path_project').send({ secrets });
        expect([user.status, scoped.status]).toEqual([400, 400]);
        expect([user.body.error, scoped.body.error]).toEqual([expect.stringContaining('16,000'), expect.stringContaining('16,000')]);
      }
      expect(store.userSecrets()).toEqual({});
      expect(store.projectSecrets('path_project')).toEqual({});
    });

    it('removes a saved secret from anywhere, since removal carries no value', async () => {
      await store.updateUser({ secrets: { API_TOKEN: FAKE_VALUE } });
      await store.updateProject('path_project', { secrets: { DEPLOY_TOKEN: FAKE_VALUE } });
      const user = await fromAnotherComputer(request(app).put('/api/environment')).send({ secrets: { API_TOKEN: null } });
      const scoped = await fromAnotherComputer(request(app).put('/api/environment/projects/path_project')).send({ secrets: { DEPLOY_TOKEN: null } });
      expect([user.status, scoped.status]).toEqual([200, 200]);
      expect(store.userSecrets()).toEqual({});
      expect(store.projectSecrets('path_project')).toEqual({});
    });

    it('leaves plain variables as they were over plain HTTP from another computer', async () => {
      const user = await fromAnotherComputer(request(app).put('/api/environment')).send({ variables: { DEBUG: '1' } });
      const scoped = await fromAnotherComputer(request(app).put('/api/environment/projects/path_project')).send({ variables: { DEBUG: '1' } });
      expect([user.status, scoped.status]).toEqual([200, 200]);
      expect(store.userVariables()).toEqual({ DEBUG: '1' });
    });

    it('refuses a value or a name the agent\'s secret card would refuse, and still removes such a name', async () => {
      for (const value of ['   ', 'a'.repeat(16_001), 'a\u0000b']) {
        const response = await request(app).put('/api/environment').send({ secrets: { API_TOKEN: value } });
        expect(response.status).toBe(400);
      }
      const longName = `A${'B'.repeat(64)}`;
      const refused = await request(app).put('/api/environment/projects/path_project').send({ secrets: { [longName]: 'fake-value' } });
      expect(refused.status).toBe(400);
      expect(refused.body.error).toContain('64');
      expect((await request(app).put('/api/environment').send({ secrets: { [longName]: 'fake-value' } })).status).toBe(400);
      expect(store.userSecrets()).toEqual({});
      expect((await request(app).put('/api/environment').send({ secrets: { [longName]: null } })).status).toBe(200);
    });

    it('refuses a "__proto__" name instead of answering success for a write that saved nothing', async () => {
      const user = await request(app).put('/api/environment').set('Content-Type', 'application/json').send('{"secrets":{"__proto__":"fake-value"}}');
      const scoped = await request(app).put('/api/environment/projects/path_project').set('Content-Type', 'application/json').send('{"secrets":{"__proto__":"fake-value"}}');
      expect([user.status, scoped.status]).toEqual([400, 400]);
    });
  });
});
