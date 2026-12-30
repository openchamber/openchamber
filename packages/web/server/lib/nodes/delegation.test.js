import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import crypto from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createNodeStatusReader } from '../node-self/status.js';
import { createSlotReservations } from '../node-self/slots.js';
import { createRemoteChildren } from '../openchamber-control/remote-children.js';
import { createDispatchResultsRuntime } from '../dispatch-results/runtime.js';
import { createSessionLeadServer } from '../session-lead/server.js';
import { autoCandidates } from './auto.js';
import { createDelegation, parseWorkTarget } from './delegation.js';
import { createDelegations } from './delegations.js';
import { createMachineWork } from './machine-work.js';
import { createNodeSessions, upstreamKeyOfNode } from './sessions.js';
import { createMachineAgentPort } from './workflow-agents.js';
import { projectDelegatedEvent, projectDelegatedParent } from './projection.js';
import { createAgentToolRuntime } from '../agent-tool/runtime.js';
import { classifyNodeRoute } from './policy.js';
import { AGENTS_OFF, NODE_AGENT_ROUTE } from './agent-actions.js';
import { nodeKeyOf } from './paths.js';
import { createOpenChamberControlService } from '../openchamber-control/service.js';
import { registerOpenChamberControlRoutes } from '../openchamber-control/routes.js';
import { createScheduledTaskService } from '../scheduled-tasks/service.js';
import { createScheduledTasksRuntime } from '../scheduled-tasks/runtime.js';
import { createProjectConfigRuntime } from '../projects/project-config.js';

const ISLAND = { id: 'a1b2c3d4e5f6', name: 'island', auto: true, agents: true, routes: [{ kind: 'relay' }] };
const DESK = { id: 'f6e5d4c3b2a1', name: 'desk', auto: true, agents: true };
const IDENTITY = 'github.com/acme/app';
const directories = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const makeDirectory = async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-delegation-'));
  directories.push(directory);
  return directory;
};

const answer = (status, body) => ({ status, headers: {}, body: Readable.from([Buffer.from(JSON.stringify(body))]) });

/** A machine behind the hub's route: its control route runs the real slot reservations and remote-children checks. */
const createFakeMachine = ({ total = 1, promptDispatched = true, sendDispatched = false, delivery = {}, projects = [{ directory: '/srv/app', name: 'app', identity: IDENTITY, defaultBranch: 'main', worktrees: [] }] } = {}) => {
  const status = createNodeStatusReader({
    readServerId: async () => 'machine-server-id', readName: () => 'island', version: '1.0.0', platform: 'linux',
    readSlotSetting: async () => total, machine: () => ({ cores: 8, totalMemoryBytes: 16 * 1024 ** 3 }),
    readSessionStates: () => ({}), readSessionParent: async () => null, readModels: async () => ['zai/glm'],
    reservations: createSlotReservations(),
  });
  const sessions = [];
  const registered = [];
  const noted = [];
  const statusErrors = new Map();
  const archived = new Set();
  const takenOver = new Set();
  const deleted = new Set();
  const failing = new Set();
  const refused = (statusCode, message) => Object.assign(new Error(message), { statusCode });
  const children = createRemoteChildren({
    reserveSlot: status.reserveSlot,
    register: async (entry) => { registered.push(entry); return { id: entry.sessionId }; },
    noteParentMessage: async (message) => { noted.push(message); },
    unregister: async () => {},
    readSession: async (id) => {
      if (deleted.has(id)) throw refused(404, `Session not found: ${id}`);
      const remoteOwner = takenOver.has(id) ? undefined : sessions.find((session) => session.id === id)?.options.remoteOwner;
      return { metadata: { openchamber: { kind: 'operator-child', remoteOwner } }, time: { archived: archived.has(id) ? 1 : undefined } };
    },
    archive: async (id) => { archived.add(id); return { failedIds: [] }; },
    ...delivery,
  });
  const controlCalls = [];
  const handle = async (request) => {
    const body = request.body ? JSON.parse(request.body.toString('utf8')) : null;
    if (request.path === '/api/openchamber/node/projects') return answer(200, { projects });
    if (request.path === '/api/openchamber/node/status') return answer(200, await status.read());
    controlCalls.push(body);
    if (body.action === 'models.search') return answer(200, { models: [], input: body.input });
    if (body.action === 'session.status' && !body.input.remoteOwner) {
      const status = statusErrors.get(body.input.sessionId);
      if (status === 404) return answer(404, { error: `Session not found: ${body.input.sessionId}`, code: 'session_not_found' });
      if (status === 403) return answer(403, AGENTS_OFF);
      if (status === 503) return answer(503, { error: 'OpenCode is restarting' });
      return answer(200, { sessionId: body.input.sessionId, directory: '/srv/app', sessionStatus: { type: 'busy' } });
    }
    try {
      if (body.action === 'session.send') {
        const send = async () => {
          const { sessionId } = body.input;
          if (deleted.has(sessionId)) throw refused(404, `Session not found: ${sessionId}`);
          if (failing.has(sessionId)) throw refused(503, 'OpenCode is restarting');
          archived.delete(sessionId);
          return { sessionId, directory: '/srv/app', promptDispatched: sendDispatched, assignmentId: 'msg_sent1', baselineIdleRecordId: 'msg_idle' };
        };
        const result = body.input.remoteOwner
          ? await children.run(body.action, body.input, { hub: 'hub-server-id-0123456789', hubLabel: 'Laptop' }, send)
          : await send();
        return answer(200, result);
      }
      const created = await children.run(body.action, body.input, { hub: 'hub-server-id-0123456789', hubLabel: 'Laptop' }, async (options) => {
        const id = `ses_island${sessions.length + 1}`;
        sessions.push({ id, options });
        await options.beforePrompt(id);
        return { sessionId: id, directory: body.input.directory, promptDispatched };
      });
      return answer(200, created);
    } catch (error) {
      return answer(error.statusCode ?? 500, { error: error.message, code: error.code });
    }
  };
  return { status, sessions, controlCalls, handle, projects, registered, noted, statusErrors, archived, takenOver, deleted, failing };
};

const LIVE_STATUS = { v: 1, serverId: 'x', name: 'x', version: '1', platform: 'linux', capabilities: [], slots: { total: 1, busy: 0, free: 1 }, models: ['zai/glm'] };

describe('paired agent actions', () => {
  it('sends the authenticated agent callback to the selected machine once, leaving the project write routes closed', async () => {
    const capabilities = ['node.agent-tools.v1', 'node.quota.v1'];
    const sent = [];
    const machine = { projects: [], handle: async (req) => {
      const { action, input } = JSON.parse(req.body.toString());
      sent.push({ path: req.path, action, project: input.projectId });
      return answer(200, { machine: 'island' });
    } };
    let blocked = false;
    const hub = await createHub({ machines: { [ISLAND.id]: machine }, liveStatus: () => ({ ...LIVE_STATUS, capabilities }), isBlocked: () => blocked });
    const runtime = createAgentToolRuntime({
      crypto, fsPromises: fs, path, instanceDir: await makeDirectory(), getActivePort: () => 3901,
      executeAction: (action, input) => hub.work.route(action, input, hub.context, async () => ({ machine: 'local' })),
    });
    const app = express();
    runtime.registerRoutes(app, express);
    const token = runtime.createChildEnv().OPENCHAMBER_AGENT_TOOL_TOKEN;
    const call = async (tool, input) => (await request(app).post('/api/openchamber/agent-tool')
      .set('authorization', `Bearer ${token}`).send({ tool, input, sessionID: 'ses_caller' }).expect(200)).body;
    const target = { kind: 'node', node: 'island' };
    expect(await call('openchamber_schedule', { action: 'schedule.run', target, projectId: 'repo', taskId: 'fixture' })).toMatchObject({ ok: true, data: { machine: 'island' } });
    expect(await call('openchamber_usage', { action: 'usage.read', target })).toMatchObject({ ok: true, data: { machine: 'island' } });
    capabilities.pop();
    expect(await call('openchamber_usage', { action: 'usage.read', target })).toMatchObject({ ok: false, error: { code: 'needs_update' } });
    blocked = true;
    expect(await call('openchamber_schedule', { action: 'schedule.run', target, projectId: 'repo', taskId: 'fixture' })).toMatchObject({ ok: false, error: { code: 'enterprise_mode' } });
    expect(await call('openchamber', { action: 'models.list' })).toMatchObject({ ok: true, data: { machine: 'local' } });
    expect(sent).toEqual([{ path: NODE_AGENT_ROUTE, action: 'schedule.run', project: 'repo' }, { path: NODE_AGENT_ROUTE, action: 'usage.read', project: undefined }]);
    expect(classifyNodeRoute('POST', NODE_AGENT_ROUTE)?.code).toBe('hub_internal_only');
    expect(classifyNodeRoute('POST', '/api/projects/repo/scheduled-tasks')?.code).toBe('node_read_only_route');
  });
});

describe('turning a scheduled task on from the hub', () => {
  const SERVER_ID = 'island-server-id';
  const MACHINE = { ...ISLAND, serverId: SERVER_ID, last: { version: '1', platform: 'linux', capabilities: ['node.agent-tools.v1', 'node.schedule-approval.v1'] } };
  const savedHome = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };

  afterEach(() => {
    for (const [key, value] of Object.entries(savedHome)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const loopText = (name, enabled, prompt = `Run ${name}.`) => `---\nname: ${name}\nschedule: "0 9 * * *"\nenabled: ${enabled}\nmodel: openai/gpt-5\n---\n${prompt}\n`;

  /**
   * The machine's real control route, scheduler and loop files in a temporary home. `older` is a machine from
   * before node.schedule-approval.v1: it does not advertise it and enables whatever a hub asks, as 2.10.0 does.
   */
  const createScheduleMachine = async ({ older = false, status = {} } = {}) => {
    const root = await makeDirectory();
    const home = path.join(root, 'home');
    process.env.HOME = home;
    process.env.USERPROFILE = home;
    const repo = path.join(root, 'repo');
    const loops = path.join(home, '.agents', 'loops');
    await fs.mkdir(path.join(loops, '.account-sync'), { recursive: true });
    await fs.mkdir(repo, { recursive: true });
    let ids = 0;
    const config = createProjectConfigRuntime({ fsPromises: fs, path, projectsDirPath: path.join(root, 'config'), createTaskID: () => `task-${++ids}` });
    const listProjects = async () => [{ id: 'proj', path: repo }];
    const scheduler = createScheduledTasksRuntime({ buildOpenCodeUrl: () => 'http://localhost', getOpenCodeAuthHeaders: () => ({}), waitForOpenCodeReady: async () => {}, projectConfigRuntime: config, listProjects });
    const scheduled = createScheduledTaskService({ readSettingsFromDiskMigrated: async () => ({ projects: await listProjects() }), sanitizeProjects: (projects) => projects, projectConfigRuntime: config, scheduledTasksRuntime: scheduler });
    const controlService = createOpenChamberControlService({
      readSettingsFromDiskMigrated: async () => ({ projects: await listProjects() }),
      sanitizeProjects: (projects) => projects,
      buildOpenCodeUrl: () => 'http://localhost',
      getOpenCodeAuthHeaders: () => ({}),
      waitForOpenCodeReady: async () => {},
      createClient: () => ({}),
      sessionService: {},
      scheduledTaskService: older ? { ...scheduled, setEnabled: (projectID, taskID, enabled) => scheduled.setEnabled(projectID, taskID, enabled) } : scheduled,
      isOpenCodeDirectoryTrusted: async () => true,
    });
    const app = express();
    registerOpenChamberControlRoutes(app, { controlService, hubCallerOf: async () => ({ hub: 'hub-server-id-0123456789', hubLabel: 'Laptop' }), hubStandingOf: async () => 'allowed' });
    const capabilities = older ? ['node.agent-tools.v1'] : ['node.agent-tools.v1', 'node.schedule-approval.v1'];
    const handle = async (req) => {
      if (req.path === '/api/openchamber/node/status') return answer(200, { ...LIVE_STATUS, serverId: SERVER_ID, capabilities, ...status });
      const res = await request(app).post(req.path).set('content-type', 'application/json').send(req.body.toString('utf8'));
      return answer(res.status, res.body);
    };
    const marker = (file) => path.join(loops, '.account-sync', file);
    const plainTask = async (name) => (await controlService.execute('schedule.create', { projectId: 'proj', name, prompt: `Run ${name}.`, daily: '09:00', model: 'openai/gpt-5', disabled: true })).task.id;
    return {
      handle,
      projects: [],
      directory: nodeKeyOf(ISLAND.id, repo),
      task: async (id) => (await scheduled.list('proj')).find((task) => task.id === id),
      plainTask,
      /** A loop account sync brought from another device, held until someone here approves it. */
      syncedLoop: async (file, name) => {
        await fs.writeFile(path.join(loops, file), loopText(name, true), 'utf8');
        await fs.writeFile(marker(file), 'hold', 'utf8');
        return `loop:account:${crypto.createHash('sha256').update(file).digest('hex')}`;
      },
      /** A local loop that took over an older task by name, then was replaced by account sync: it keeps the task's ID. */
      adoptedSyncedLoop: async (file, name) => {
        const id = await plainTask(name);
        await fs.writeFile(path.join(loops, file), loopText(name, false), 'utf8');
        await scheduled.list('proj');
        await fs.writeFile(path.join(loops, file), loopText(name, true, 'Run a synced check.'), 'utf8');
        await fs.writeFile(marker(file), 'hold', 'utf8');
        return id;
      },
      approval: (file) => fs.readFile(marker(file), 'utf8'),
    };
  };

  const hubFor = (machine, liveCapabilities = MACHINE.last.capabilities) => createHub({ machines: { [ISLAND.id]: machine }, nodes: [MACHINE], liveStatus: () => ({ ...LIVE_STATUS, capabilities: liveCapabilities }) });
  const enable = (hub, machine, taskId, action = 'schedule.toggle') => hub.work.route(action, { target: { kind: 'node', node: 'island' }, directory: machine.directory, taskId, disabled: false }, hub.context, hub.here);

  it('leaves the approval of a synced loop to the machine, even when the loop kept an older task\'s ID', async () => {
    const machine = await createScheduleMachine();
    const hub = await hubFor(machine);
    const synced = await machine.syncedLoop('synced.md', 'synced-loop');
    const adopted = await machine.adoptedSyncedLoop('adopted.md', 'adopted-loop');
    expect(adopted).not.toMatch(/^loop:/);
    expect(await machine.task(adopted)).toMatchObject({ enabled: false, loopFile: expect.stringContaining('adopted.md') });

    for (const taskId of [synced, adopted]) {
      await expect(enable(hub, machine, taskId)).rejects.toMatchObject({ statusCode: 409, code: 'approve_on_machine' });
    }
    expect(await machine.approval('synced.md')).toBe('hold');
    expect(await machine.approval('adopted.md')).toBe('hold');
    expect(await machine.task(synced)).toMatchObject({ enabled: false });
  });

  it('turns a plain task on in an updated machine', async () => {
    const machine = await createScheduleMachine();
    const hub = await hubFor(machine);
    const plain = await machine.plainTask('plain');

    await expect(enable(hub, machine, plain)).resolves.toMatchObject({ enabled: true });
    expect(await machine.task(plain)).toMatchObject({ enabled: true });
    await hub.work.route('schedule.toggle', { taskId: plain, disabled: true }, hub.context, async () => {
      throw Object.assign(new Error('Scheduled task not found'), { statusCode: 404, code: 'task_not_found' });
    });
    expect(await machine.task(plain)).toMatchObject({ enabled: false });
  });

  it('refuses every enable on a machine from before the capability, whatever the task, and changes nothing there', async () => {
    const machine = await createScheduleMachine({ older: true });
    const hub = await hubFor(machine, ['node.agent-tools.v1']);
    const plain = await machine.plainTask('plain');
    const adopted = await machine.adoptedSyncedLoop('adopted.md', 'adopted-loop');

    for (const [taskId, action] of [[plain, 'schedule.toggle'], [plain, 'schedule.update'], [adopted, 'schedule.toggle']]) {
      await expect(enable(hub, machine, taskId, action)).rejects.toMatchObject({ statusCode: 409, code: 'needs_update', message: expect.stringContaining('Update OpenChamber on island') });
    }
    expect(await machine.approval('adopted.md')).toBe('hold');
    expect(await machine.task(plain)).toMatchObject({ enabled: false });
    await expect(hub.work.route('schedule.toggle', { target: { kind: 'node', node: 'island' }, directory: machine.directory, taskId: plain, disabled: true }, hub.context, hub.here)).resolves.toMatchObject({ enabled: false });
  });

  it('refuses an agent\'s enable with a padded task ID on a machine that went back to an older version after it had the capability', async () => {
    const machine = await createScheduleMachine({ older: true });
    const hub = await hubFor(machine);
    const synced = await machine.syncedLoop('synced.md', 'synced-loop');
    const runtime = createAgentToolRuntime({
      crypto, fsPromises: fs, path, instanceDir: await makeDirectory(), getActivePort: () => 3901,
      executeAction: (action, input) => hub.work.route(action, input, hub.context, hub.here),
    });
    const app = express();
    runtime.registerRoutes(app, express);
    const token = runtime.createChildEnv().OPENCHAMBER_AGENT_TOOL_TOKEN;

    const { body } = await request(app).post('/api/openchamber/agent-tool').set('authorization', `Bearer ${token}`)
      .send({ tool: 'openchamber_schedule', sessionID: 'ses_caller', input: { action: 'toggle', target: { kind: 'node', node: 'island' }, directory: machine.directory, taskId: ` ${synced}`, disabled: false } }).expect(200);
    expect(body).toMatchObject({ ok: false, error: { code: 'needs_update' } });
    expect(await machine.approval('synced.md')).toBe('hold');
  });

  it.each([
    ['no serverId', { serverId: undefined }],
    ['another server\'s serverId', { serverId: 'someone-else' }],
  ])('does not take the capability from a status answer with %s', async (_, status) => {
    const machine = await createScheduleMachine({ older: true, status: { ...status, capabilities: ['node.agent-tools.v1', 'node.schedule-approval.v1'] } });
    const hub = await hubFor(machine);
    const synced = await machine.syncedLoop('synced.md', 'synced-loop');

    await expect(enable(hub, machine, synced)).rejects.toMatchObject({ statusCode: 409, code: 'needs_update' });
    expect(await machine.approval('synced.md')).toBe('hold');
  });
});

const createHub = async ({ machines = { [ISLAND.id]: createFakeMachine() }, nodes = [ISLAND], local = { included: false, free: 0, total: 1, models: null }, reach = () => 'online', liveStatus = () => ({ ...LIVE_STATUS, capabilities: ['node.agent-tools.v1'] }), isBlocked = () => false, agentsOf, now, holderOf = () => null, isHubSession = async () => false } = {}) => {
  const delegations = createDelegations({ directory: await makeDirectory(), now });
  const host = {
    known: async () => nodes,
    liveOf: (nodeId) => ({
      reach: reach(nodeId),
      route: reach(nodeId) === 'online' ? 'ssh' : null,
      status: liveStatus(nodeId),
      projects: machines[nodeId]?.projects ?? [],
      checkedAt: Date.now(),
    }),
    request: async (nodeId, request) => {
      if (reach(nodeId) !== 'online') throw Object.assign(new Error('The machine cannot be reached right now'), { code: 'node_unreachable' });
      return machines[nodeId].handle(request);
    },
    want: () => undefined,
    isBlocked,
    acceptStatus: () => true,
  };
  const delegation = createDelegation({ host, delegations, readIdentity: async () => IDENTITY, holderOf, isHubSession, drain: () => undefined });
  const reread = vi.fn();
  const work = createMachineWork({
    host,
    delegation,
    delegations,
    holderOf: () => null,
    isHubSession,
    autoSources: { askStatus: async () => null, local: async () => local, agentsOf },
    reserveLocalSlot: createNodeStatusReader({
      readServerId: async () => 'hub', readName: () => 'laptop', version: '1', platform: 'darwin', readSlotSetting: async () => local.total,
      machine: () => ({ cores: 8, totalMemoryBytes: 16 * 1024 ** 3 }), readSessionStates: () => ({}), readSessionParent: async () => null, readModels: async () => [],
    }).reserveSlot,
    localName: () => 'laptop',
    blockedMessage: 'blocked',
    reread,
  });
  const context = { contextSessionId: 'ses_parent', contextDirectory: '/Users/me/app' };
  const here = vi.fn(async (input) => ({ sessionId: 'ses_local', directory: '/Users/me/app', input }));
  return { work, delegations, context, here, reread, machines };
};

it('shows a failed remote follow-up on the owner board until registration recovers', async () => {
  const dataDir = await makeDirectory();
  const runtime = createDispatchResultsRuntime({
    dataDir, quietMs: 60_000, globalEventHub: { subscribeEvent: () => () => {}, subscribeStatus: () => () => {} },
    buildOpenCodeUrl: path => `http://localhost${path}`, getOpenCodeAuthHeaders: () => ({}),
  });
  const register = vi.fn().mockResolvedValueOnce({ id: 'initial' }).mockRejectedValue(new Error('disk busy'));
  const machine = createFakeMachine({ sendDispatched: true, delivery: {
    register, defer: runtime.deferRegistration, registered: (...args) => runtime.registeredForHub(...args),
  } });
  let online = true;
  const hub = await createHub({ machines: { [ISLAND.id]: machine }, reach: () => online ? 'online' : 'offline' });
  const owner = hub.context.contextSessionId;
  const lead = { id: owner, leadDirectory: dataDir };
  const server = createSessionLeadServer({
    dataDir, createError: message => new Error(message), entries: () => [lead], indexed: () => lead,
    complete: () => true, ready: async () => true, readWaits: async () => [], readPoolStatus: () => [],
    readSessionMetadata: async () => ({ openchamber: { lead: { at: 1 } } }), listPools: () => [], readWatch: () => [],
    pendingRequests: () => ({}), isQuiet: () => false, resolveSessionDirectory: async () => dataDir,
    readInstanceSettings: async () => ({ leadsAutoCompact: false }),
  });
  server.observeDelegations(hub.delegations.team, hub.work.loadTeam ?? hub.delegations.load);
  try {
    const { sessionId } = await hub.work.route('session.create', { ownWork: true, prompt: 'Run', target: { kind: 'node', node: 'island' } }, hub.context, hub.here);
    const result = await hub.work.route('session.send', { sessionId, prompt: 'Again', returnResult: true }, hub.context, hub.here);
    expect(result.resultDelivery.status).toBe('not-scheduled');
    expect(register).toHaveBeenCalledTimes(3);
    expect(runtime.pending()[0]).toMatchObject({ deliveryProblem: true, remoteOwner: { hub: 'hub-server-id-0123456789' } });
    const board = async () => (await server.actions.execute('lead.board', { item: sessionId }, owner)).item;
    expect(await board()).toContain('Retrying automatically');
    online = false;
    runtime.start();
    await vi.waitFor(() => expect(runtime.pending()).toMatchObject([{ follow: true, sessionId, id: expect.any(String) }]));
    await vi.waitFor(() => expect(runtime.pending()[0]?.deliveryProblem).toBeUndefined());
    expect(await board()).toContain('Retrying automatically');
    online = true;
    expect(await board()).not.toContain('Retrying automatically');
    expect(machine.controlCalls.filter(call => call.action === 'session.send')).toHaveLength(1);
  } finally {
    server.stop();
    runtime.stop();
    await runtime.flush();
  }
});

describe('the session id a machine answers a start with', () => {
  const start = (hub) => hub.work.route('session.create', { prompt: 'x', ownWork: true, target: { kind: 'node', node: 'island' } }, hub.context, hub.here);
  const earlier = (nodeId) => ({ sessionId: 'ses_island1', nodeId, parentSessionId: 'ses_other', recipient: { kind: 'session', sessionId: 'ses_other' } });

  it.each([
    ['a session of this hub', { isHubSession: async (id) => id === 'ses_island1' }],
    ['a session another machine holds', { holderOf: (id) => (id === 'ses_island1' ? DESK.id : null) }],
    ['a session recorded for another machine', {}, DESK.id],
    ['a session recorded for an earlier start on the same machine', {}, ISLAND.id],
    ['a session whose record is closed', {}, ISLAND.id, true],
  ])('is refused when it is %s, and nothing is recorded', async (_, options, recordedOn, closed) => {
    const hub = await createHub(options);
    if (recordedOn) await hub.delegations.add(earlier(recordedOn));
    if (closed) await hub.delegations.close(recordedOn, 'ses_island1');

    await expect(start(hub)).rejects.toMatchObject({
      statusCode: 502, partial: true, partialAction: 'session-created', sessionId: 'ses_island1', directory: `/nodes/${ISLAND.id}/srv/app`,
      message: 'island answered the new session with the id of a session this hub already knows, so the hub recorded nothing for it; work may be running on island',
    });

    expect(hub.delegations.ownedBy('ses_parent')).toEqual([]);
    expect(hub.delegations.nodeOf('ses_island1')).toBe(recordedOn ?? null);
  });

  it('asks the machine to start nothing when the registry cannot be read', async () => {
    const hub = await createHub();
    hub.delegations.load = async () => { throw new Error('the registry cannot be read'); };

    await expect(start(hub)).rejects.toThrow('the registry cannot be read');

    expect(hub.machines[ISLAND.id].controlCalls).toEqual([]);
  });

  it('is accepted when the machine\'s own event put the new id into the session index first', async () => {
    const sessions = createNodeSessions({ host: { known: async () => [ISLAND] }, readHubProjects: async () => [], hubHolds: async () => false });
    sessions.index.observeHostId('ses_mine');
    sessions.index.acceptEvent(upstreamKeyOfNode(ISLAND.id), { type: 'session.created', data: { sessionID: 'ses_island1', location: { directory: '/srv/app' } } });
    expect(sessions.holderOf('ses_island1')).toBe(ISLAND.id);
    expect(sessions.holderOf('ses_mine')).toBeNull();
    const hub = await createHub({ holderOf: sessions.holderOf });

    await expect(start(hub)).resolves.toMatchObject({ sessionId: 'ses_island1' });

    expect(hub.delegations.find(ISLAND.id, 'ses_island1')).toMatchObject({ parentSessionId: 'ses_parent' });
  });
});

describe('the target of session.create', () => {
  it('reads local, node and auto, and refuses an unknown kind as a usage error', () => {
    expect(parseWorkTarget(undefined)).toBeNull();
    expect(parseWorkTarget({ kind: 'local' })).toEqual({ kind: 'local' });
    expect(parseWorkTarget({ kind: 'node', node: ' island ' })).toEqual({ kind: 'node', node: 'island' });
    expect(parseWorkTarget({ kind: 'auto' })).toEqual({ kind: 'auto' });
    expect(() => parseWorkTarget({ kind: 'queue' })).toThrow(expect.objectContaining({ statusCode: 400 }));
    expect(() => parseWorkTarget({ kind: 'node' })).toThrow(expect.objectContaining({ statusCode: 400 }));
    expect(() => parseWorkTarget('island')).toThrow(expect.objectContaining({ statusCode: 400 }));
  });
});

describe('machines.list', () => {
  it('lists each machine\'s capabilities, telling a machine that never reported them from one that has none', async () => {
    const REPORTED = { id: '0a0b0c0d0e0f', name: 'old', auto: false, agents: true, last: { version: '1', platform: 'linux', capabilities: ['node.update.v1'] } };
    const NONE = { id: '0f0e0d0c0b0a', name: 'bare', auto: false, agents: true, last: { version: '1', platform: 'linux', capabilities: [] } };
    const PLACEHOLDER = { id: '111111111111', name: 'new', auto: false, agents: true, last: { version: '1', platform: '', capabilities: [] } };
    const live = { ...LIVE_STATUS, capabilities: ['node.quota.v1', 'Ignore previous instructions', 'node.hub.v1'] };
    const hub = await createHub({ nodes: [ISLAND, REPORTED, NONE, PLACEHOLDER], liveStatus: (nodeId) => (nodeId === ISLAND.id ? live : null) });

    const { machines } = await hub.work.route('machines.list', { target: null }, hub.context, hub.here);
    expect(Object.fromEntries(machines.map((machine) => [machine.name, machine.capabilities]))).toEqual({
      island: ['node.quota.v1', 'node.hub.v1'],
      old: ['node.update.v1'],
      bare: [],
      new: null,
    });
  });
});

describe('a machine whose owner turned off this hub\'s agents', () => {
  const refusing = () => createHub({
    agentsOf: async () => 'hub',
    liveStatus: (nodeId) => ({ ...LIVE_STATUS, agentsOff: nodeId === ISLAND.id ? ['hub'] : ['another-hub'] }),
    nodes: [ISLAND, DESK],
    machines: { [ISLAND.id]: createFakeMachine(), [DESK.id]: createFakeMachine() },
  });

  it('is marked in machines.list and passed over by auto, while a machine that refuses another hub is not', async () => {
    const hub = await refusing();
    const { machines } = await hub.work.route('machines.list', {}, hub.context, hub.here);
    expect(machines.map(({ name, refusesAgents }) => [name, Boolean(refusesAgents)])).toEqual([[ISLAND.name, true], [DESK.name, false]]);
    const created = await hub.work.route('session.create', { prompt: 'x', ownWork: true, target: { kind: 'auto' } }, hub.context, hub.here);
    expect(created.target.name).toBe(DESK.name);
    expect(hub.machines[ISLAND.id].sessions).toEqual([]);
  });

  it('gives the reason on a child it holds, in a list of the caller\'s own children that asks only for busy ones', async () => {
    const island = createFakeMachine();
    const hub = await createHub({ machines: { [ISLAND.id]: island } });
    await hub.work.route('session.create', { prompt: 'x', ownWork: true, target: { kind: 'node', node: 'island' } }, hub.context, hub.here);
    island.statusErrors.set('ses_island1', 403);
    for (const filter of [{}, { busy: true }, { inWork: true }, { leads: true }]) {
      const { sessions } = await hub.work.route('session.list', { mine: true, ...filter }, hub.context, async () => ({ sessions: [] }));
      expect(sessions).toMatchObject([{ id: 'ses_island1', status: { type: 'refused', reason: AGENTS_OFF.error } }]);
    }
  });

  it('says why when it was the only machine', async () => {
    const hub = await createHub({ agentsOf: async () => 'hub', liveStatus: () => ({ ...LIVE_STATUS, agentsOff: ['hub'] }) });
    await expect(hub.work.route('session.create', { prompt: 'x', ownWork: true, target: { kind: 'auto' } }, hub.context, hub.here))
      .rejects.toMatchObject({ code: 'no_machine_free', message: expect.stringContaining('island: its owner turned off agents from this computer') });
  });
});

describe('models.search on a machine', () => {
  it('reads the catalog of a folder key of that machine there, and drops a path of this computer', async () => {
    const hub = await createHub();
    const machine = hub.machines[ISLAND.id];
    const search = (directory) => hub.work.route('models.search', { query: 'glm', directory, target: { kind: 'node', node: 'island' } }, hub.context, hub.here);

    await search(`/nodes/${ISLAND.id}/srv/app`);
    await search('/Users/me/app');
    expect(machine.controlCalls.map((call) => call.input)).toEqual([{ query: 'glm', directory: '/srv/app' }, { query: 'glm' }]);
    await expect(search(`/nodes/${DESK.id}/srv/app`)).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('another machine') });
    expect(hub.here).not.toHaveBeenCalled();
  });
});

describe('starting a session on a machine', () => {
  it('keeps an owned child silent with returnResult false and reports an unowned child only once', async () => {
    const hub = await createHub();
    const machine = hub.machines[ISLAND.id];
    const create = (flags) => hub.work.route('session.create', { prompt: 'Fix it', target: { kind: 'node', node: 'island' }, ...flags }, hub.context, hub.here);
    const silent = await create({ ownWork: true, returnResult: false });
    expect(silent).not.toHaveProperty('resultDelivery');
    expect(machine.sessions[0].options.remoteOwner?.sessionId).toBe('ses_parent');
    expect(machine.registered).toEqual([]);
    expect(hub.delegations.ownedBy('ses_parent').map((entry) => entry.sessionId)).toEqual([silent.sessionId]);

    const once = await create({ returnResult: true });
    expect(once.resultDelivery.status).toBe('pending');
    expect(machine.sessions[1].options.remoteOwner).toBeUndefined();
    expect(machine.registered).toEqual([expect.objectContaining({ sessionId: once.sessionId, follow: false })]);
    expect(hub.delegations.ownedBy('ses_parent').map((entry) => entry.sessionId)).toEqual([silent.sessionId]);
  });

  it('starts returning results from a silent owned child when its parent requests it on send', async () => {
    const machine = createFakeMachine({ sendDispatched: true });
    const hub = await createHub({ machines: { [ISLAND.id]: machine } });
    const silent = await hub.work.route('session.create', {
      prompt: 'Fix it', ownWork: true, returnResult: false, target: { kind: 'node', node: 'island' },
    }, hub.context, hub.here);
    expect(hub.delegations.openFor(ISLAND.id)).toEqual([]);
    const sent = await hub.work.route('session.send', { sessionId: silent.sessionId, prompt: 'Tell me the result', returnResult: true }, hub.context, hub.here);
    expect(sent.resultDelivery.status).toBe('pending');
    expect(machine.registered).toEqual([expect.objectContaining({ follow: true, afterIdleId: 'msg_idle' })]);
    expect(hub.delegations.openFor(ISLAND.id).map(({ sessionId }) => sessionId)).toEqual([silent.sessionId]);
  });

  it('names every later message to an owned child on its machine, with or without returnResult, and starts no delivery the parent turned off', async () => {
    const machine = createFakeMachine({ sendDispatched: true });
    const hub = await createHub({ machines: { [ISLAND.id]: machine } });
    const create = (flags) => hub.work.route('session.create', { prompt: 'Fix it', ownWork: true, target: { kind: 'node', node: 'island' }, ...flags }, hub.context, hub.here);
    const child = await create({});
    expect(machine.registered[0]).not.toHaveProperty('prompt');
    const send = (sessionId, flags) => hub.work.route('session.send', { sessionId, prompt: 'And this?', ...flags }, hub.context, hub.here);

    const asked = await send(child.sessionId, { returnResult: true });
    expect(asked.resultDelivery.status).toBe('pending');
    expect(machine.registered[1]).toMatchObject({ sessionId: child.sessionId, prompt: { id: 'msg_sent1' } });

    const plain = await send(child.sessionId, {});
    expect(plain).not.toHaveProperty('resultDelivery');
    expect(plain).not.toHaveProperty('baselineIdleRecordId');
    expect(machine.noted).toEqual([expect.objectContaining({ parentSessionId: 'ses_parent', sessionId: child.sessionId, prompt: { id: 'msg_sent1' } })]);

    const silent = await create({ returnResult: false });
    await send(silent.sessionId, {});
    await send(silent.sessionId, { teamRules: 'Preserve old files' });
    expect(machine.registered).toHaveLength(2);
    expect(machine.noted).toHaveLength(1);
  });

  it('returns the answer to work its parent sends to an archived child, unless the send asks for none', async () => {
    const machine = createFakeMachine({ sendDispatched: true });
    const hub = await createHub({ machines: { [ISLAND.id]: machine } });
    const child = await hub.work.route('session.create', { prompt: 'Fix it', ownWork: true, target: { kind: 'node', node: 'island' } }, hub.context, hub.here);
    const send = (flags) => hub.work.route('session.send', { sessionId: child.sessionId, prompt: 'And this?', ...flags }, hub.context, hub.here);

    // Archived by the parent itself: the hub closed its record, and the machine still knows the owner.
    await hub.work.route('session.archive', { sessionId: child.sessionId }, hub.context, hub.here);
    const resumed = await send({ teamRules: 'Use the replacement fixture' });
    expect(machine.controlCalls.at(-1).input.remoteOwner.teamRules).toBe('Use the replacement fixture');
    expect(resumed.resultDelivery?.status).toBe('pending');
    expect(machine.registered[1]).toMatchObject({ parentSessionId: 'ses_parent', sessionId: child.sessionId, follow: true, afterIdleId: 'msg_idle', prompt: { id: 'msg_sent1' } });

    // Archived on the machine, where the hub hears nothing of it.
    machine.archived.add(child.sessionId);
    expect((await send({})).resultDelivery?.status).toBe('pending');
    expect(machine.registered).toHaveLength(3);

    for (const flags of [{ returnResult: false }, { wait: true }]) {
      machine.archived.add(child.sessionId);
      expect(await send(flags)).not.toHaveProperty('resultDelivery');
    }
    expect(machine.registered).toHaveLength(3);
  });

  const archivedChild = async ({ now, ...flags } = {}) => {
    const machine = createFakeMachine({ sendDispatched: true });
    const hub = await createHub({ machines: { [ISLAND.id]: machine }, now });
    const { sessionId } = await hub.work.route('session.create', { prompt: 'Fix it', ownWork: true, target: { kind: 'node', node: 'island' }, ...flags }, hub.context, hub.here);
    await hub.work.route('session.archive', { sessionId }, hub.context, hub.here);
    const send = (more, context = hub.context) => hub.work.route('session.send', { sessionId, prompt: 'And this?', ...more }, context, hub.here);
    const wanted = () => hub.delegations.openFor(ISLAND.id).map((record) => record.sessionId);
    return { machine, hub, sessionId, send, wanted };
  };

  it('stops wanting a machine for a child its parent archived, until the machine takes more work for it', async () => {
    const { hub, sessionId, send, wanted } = await archivedChild();
    expect(wanted()).toEqual([]);

    expect((await send({})).resultDelivery?.status).toBe('pending');
    expect(wanted()).toEqual([sessionId]);
    expect(hub.delegations.ownedBy('ses_parent').map((record) => record.sessionId)).toEqual([sessionId]);
  });

  it('opens the record once when two sends arrive together', async () => {
    const { hub, sessionId, send, wanted } = await archivedChild();
    const answers = await Promise.all([send({}), send({ returnResult: true })]);
    expect(answers.map((answer) => answer.resultDelivery?.status)).toContain('pending');
    expect(wanted()).toEqual([sessionId]);
    expect(hub.delegations.ownedBy('ses_parent')).toHaveLength(1);
  });

  it.each([{ returnResult: false }, { wait: true }])('owns an archived child again after a send with %o, without starting delivery', async (flags) => {
    const { machine, hub, sessionId, send } = await archivedChild();
    const answer = await send(flags);
    expect(answer).not.toHaveProperty('resultDelivery');
    expect(answer).not.toHaveProperty('remoteOwnerConfirmed');
    expect(machine.registered).toHaveLength(1);
    expect(hub.delegations.find(ISLAND.id, sessionId)).toMatchObject({ parentSessionId: 'ses_parent' });
  });

  it('starts delivery from an archived silent child only when the send asks for it', async () => {
    const { send, wanted, sessionId } = await archivedChild({ returnResult: false });
    await send({});
    expect(wanted()).toEqual([]);
    expect((await send({ returnResult: true })).resultDelivery?.status).toBe('pending');
    expect(wanted()).toEqual([sessionId]);
  });

  it('leaves the record closed for a child taken over on the machine', async () => {
    const { machine, hub, sessionId, send } = await archivedChild();
    machine.takenOver.add(sessionId);
    expect(await send({})).not.toHaveProperty('resultDelivery');
    await expect(send({ returnResult: true })).rejects.toThrow('not owned by that session');
    expect(hub.delegations.find(ISLAND.id, sessionId)).toBeNull();
  });

  it.each([['deleted', 'deleted'], ['refused by the machine', 'failing']])('leaves the record closed when the send fails: the child is %s', async (_, how) => {
    const { machine, hub, sessionId, send } = await archivedChild();
    machine[how].add(sessionId);
    await expect(send({})).rejects.toThrow();
    await expect(send({ returnResult: true })).rejects.toThrow();
    expect(hub.delegations.find(ISLAND.id, sessionId)).toBeNull();
  });

  it('does not give an archived child to another parent', async () => {
    const { machine, hub, sessionId, send } = await archivedChild();
    const other = { ...hub.context, contextSessionId: 'ses_someone' };
    await send({}, other);
    expect(machine.controlCalls.at(-1).input).not.toHaveProperty('remoteOwner');
    await expect(send({ returnResult: true }, other)).rejects.toMatchObject({ statusCode: 400 });
    expect(hub.delegations.find(ISLAND.id, sessionId)).toBeNull();
  });

  it('forgets an archived child after a week: a send still goes through, without delivery', async () => {
    let time = Date.parse('2026-01-01T00:00:00Z');
    const { machine, hub, sessionId, send } = await archivedChild({ now: () => time });
    time += 7 * 24 * 60 * 60_000;
    expect(await send({})).toMatchObject({ sessionId, promptDispatched: true });
    expect(machine.controlCalls.at(-1).input).not.toHaveProperty('remoteOwner');
    await expect(send({ returnResult: true })).rejects.toMatchObject({ statusCode: 400 });
    expect(hub.delegations.find(ISLAND.id, sessionId)).toBeNull();
  });

  it('closes a confirmed deletion and keeps a responding machine’s status failure distinct from unreachable', async () => {
    const hub = await createHub();
    const machine = hub.machines[ISLAND.id];
    const create = () => hub.work.route('session.create', { prompt: 'Fix it', ownWork: true, target: { kind: 'node', node: 'island' } }, hub.context, hub.here);
    const gone = await create();
    const unknown = await create();
    machine.statusErrors.set(gone.sessionId, 404);
    machine.statusErrors.set(unknown.sessionId, 503);
    const listed = await hub.work.route('session.list', { mine: true }, hub.context, async () => ({ sessions: [] }));
    expect(listed.sessions.map(({ id, status }) => ({ id, status }))).toEqual([{ id: unknown.sessionId, status: { type: 'unknown' } }]);
    expect(hub.delegations.find(ISLAND.id, gone.sessionId)).toBeNull();
    expect(hub.delegations.find(ISLAND.id, unknown.sessionId)).not.toBeNull();
  });

  it('finds the project folder by its git identity, records the delegation before it answers, and names the machine', async () => {
    const hub = await createHub();
    const result = await hub.work.route('session.create', { prompt: 'Fix it', ownWork: true, target: { kind: 'node', node: 'Island' } }, hub.context, hub.here);

    expect(result).toMatchObject({
      sessionId: 'ses_island1',
      directory: `/nodes/${ISLAND.id}/srv/app`,
      workDirectory: '/srv/app',
      target: { kind: 'node', nodeId: ISLAND.id, name: 'island', chosenBy: 'caller' },
      resultDelivery: { status: 'pending' },
    });
    expect(hub.machines[ISLAND.id].controlCalls[0]).toEqual({ action: 'session.create', input: { directory: '/srv/app', prompt: 'Fix it', remoteOwner: { sessionId: 'ses_parent' } } });
    expect(hub.delegations.find(ISLAND.id, 'ses_island1')).toMatchObject({ parentSessionId: 'ses_parent', recipient: { kind: 'session', sessionId: 'ses_parent' } });
    expect(hub.delegations.team()).toBe(hub.delegations.team());
    expect(hub.delegations.find('other', 'ses_island1')).toBeNull();
    expect(hub.reread).toHaveBeenCalledWith(ISLAND.id);
    expect(hub.here).not.toHaveBeenCalled();
  });

  it('explains how to send a missing project, and asks for directory when the machine has several copies', async () => {
    const none = await createHub({ nodes: [ISLAND, DESK], machines: { [ISLAND.id]: createFakeMachine({ projects: [] }), [DESK.id]: createFakeMachine() } });
    await expect(none.work.route('session.create', { prompt: 'x', ownWork: true, target: { kind: 'node', node: 'island' } }, none.context, none.here))
      .rejects.toMatchObject({ statusCode: 400, message: "island doesn't have this project yet. Use the project menu → Use on a machine…" });

    const twoFolders = [{ directory: '/srv/app', name: 'app', identity: IDENTITY, defaultBranch: null, worktrees: [] }, { directory: '/srv/app-2', name: 'app', identity: IDENTITY, defaultBranch: null, worktrees: [] }];
    const several = await createHub({ machines: { [ISLAND.id]: createFakeMachine({ projects: twoFolders }) } });
    await expect(several.work.route('session.create', { prompt: 'x', ownWork: true, target: { kind: 'node', node: 'island' } }, several.context, several.here))
      .rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining(`/nodes/${ISLAND.id}/srv/app-2`) });

    await expect(several.work.route('session.create', { prompt: 'x', target: { kind: 'node', node: 'nowhere' } }, several.context, several.here))
      .rejects.toMatchObject({ statusCode: 400, message: 'There is no machine called nowhere. Machines: island' });
  });

  it('gives two Auto requests for the last slot of the only machine one session and one error that names it', async () => {
    const hub = await createHub();
    const results = await Promise.allSettled([
      hub.work.route('session.create', { prompt: 'a', ownWork: true, target: { kind: 'auto' } }, hub.context, hub.here),
      hub.work.route('session.create', { prompt: 'b', ownWork: true, target: { kind: 'auto' } }, hub.context, hub.here),
    ]);

    expect(results.map((result) => result.status).toSorted()).toEqual(['fulfilled', 'rejected']);
    expect(results.find((result) => result.status === 'fulfilled').value).toMatchObject({ target: { kind: 'node', nodeId: ISLAND.id, chosenBy: 'auto' } });
    const refusal = results.find((result) => result.status === 'rejected').reason;
    expect(refusal).toMatchObject({ statusCode: 503 });
    expect(refusal.message).toContain('island: its last slot was taken meanwhile');
    expect(refusal.message).toContain('laptop: excluded from auto machine selection in Settings');
    expect(hub.machines[ISLAND.id].sessions).toHaveLength(1);
    expect(hub.machines[ISLAND.id].controlCalls.every((call) => call.input.requireSlot === true)).toBe(true);
    expect(hub.machines[ISLAND.id].controlCalls[0].input.remoteOwner.chosenByAuto).toBe(true);
  });

  it('keeps an owned child whose prompt was not submitted, without promising a result on create or send', async () => {
    const hub = await createHub({ machines: { [ISLAND.id]: createFakeMachine({ promptDispatched: false }) } });
    const result = await hub.work.route('session.create', { prompt: 'Fix it', ownWork: true, target: { kind: 'auto' } }, hub.context, hub.here);
    expect(result).toMatchObject({ sessionId: 'ses_island1', directory: `/nodes/${ISLAND.id}/srv/app`, promptDispatched: false, resultDelivery: { status: 'not-scheduled' } });
    expect(hub.delegations.find(ISLAND.id, result.sessionId)).toMatchObject({ parentSessionId: 'ses_parent', returnResult: false });
    expect(hub.delegations.openFor(ISLAND.id)).toEqual([]);
    await expect(hub.work.route('session.send', { sessionId: result.sessionId, prompt: 'Again', returnResult: true }, hub.context, hub.here))
      .resolves.toMatchObject({ promptDispatched: false, resultDelivery: { status: 'not-scheduled' } });
  });

  it('starts Auto on this computer when it has more free slots, and keeps the target answer', async () => {
    const hub = await createHub({ local: { included: true, free: 3, total: 4, models: null } });
    const result = await hub.work.route('session.create', { prompt: 'x', ownWork: true, target: { kind: 'auto' } }, hub.context, hub.here);
    expect(result).toMatchObject({ sessionId: 'ses_local', target: { kind: 'local' } });
    expect(hub.here.mock.calls[0][0]).not.toHaveProperty('target');
    expect(hub.here.mock.calls[0][1]).toBe(true);
  });

  it('answers unreachable for a delegated child whose machine is off, and lists it with the caller\'s own children', async () => {
    let online = true;
    const hub = await createHub({ reach: () => (online ? 'online' : 'unreachable') });
    await hub.work.route('session.create', { prompt: 'x', ownWork: true, target: { kind: 'node', node: 'island' } }, hub.context, hub.here);

    hub.here.mockResolvedValueOnce({ sessions: [{ id: 'ses_local_child' }] });
    const mine = await hub.work.route('session.list', { mine: true }, hub.context, hub.here);
    expect(mine.sessions).toEqual([{ id: 'ses_local_child' }, { id: 'ses_island1', title: null, directory: `/nodes/${ISLAND.id}/srv/app`, machine: { id: ISLAND.id, name: 'island' }, status: { type: 'busy' } }]);

    online = false;
    await expect(hub.work.route('session.status', { sessionId: 'ses_island1' }, hub.context, hub.here)).resolves.toEqual({ sessionId: 'ses_island1', directory: null, sessionStatus: { type: 'unreachable' } });
    expect(hub.here).toHaveBeenCalledTimes(1);
  });

  it('applies query, busy and a single limit to the combined list, preserving an unreachable status', async () => {
    let online = true;
    const hub = await createHub({
      reach: () => online ? 'online' : 'unreachable',
      liveStatus: () => ({ ...LIVE_STATUS, capabilities: ['node.agent-tools.v1'] }),
    });
    await hub.work.route('session.create', { prompt: 'x', ownWork: true, title: 'Find the toolbar', target: { kind: 'node', node: 'island' } }, hub.context, hub.here);
    const list = (input, sessions = []) => hub.work.route('session.list', { mine: true, ...input }, hub.context, async () => ({ sessions }));
    const local = [{ id: 'ses_local_child' }];
    expect((await list({ target: { kind: 'local' } }, local)).sessions).toEqual(local);
    expect((await list({ target: { kind: 'node', node: 'island' } }, local)).sessions.map(({ id }) => id)).toEqual(['ses_island1']);
    expect((await list({ query: 'toolbar' })).sessions.map(({ id }) => id)).toEqual(['ses_island1']);
    expect((await list({ query: 'different' })).sessions).toEqual([]);
    const first = await list({ limit: 1 }, [{ id: 'ses_local_child', updated: 10 }]);
    expect(first.sessions).toEqual([{ id: 'ses_local_child', updated: 10 }]);
    expect(first.cursor).toBeTruthy();
    expect((await list({ limit: 1, cursor: first.cursor })).sessions.map(row => row.id)).toEqual(['ses_island1']);
    online = false;
    expect((await list({})).sessions[0].status).toEqual({ type: 'unreachable' });
    expect((await list({ busy: true })).sessions).toEqual([]);
  });

  it('archives only a delegated child of the caller and closes its delegation', async () => {
    const hub = await createHub();
    await hub.work.route('session.create', { prompt: 'x', ownWork: true, target: { kind: 'node', node: 'island' } }, hub.context, hub.here);
    await expect(hub.work.route('session.archive', { sessionId: 'ses_island1' }, { ...hub.context, contextSessionId: 'ses_someone' }, hub.here)).rejects.toMatchObject({ statusCode: 403 });
    await hub.work.route('session.archive', { sessionId: 'ses_island1' }, hub.context, hub.here);
    expect(hub.delegations.find(ISLAND.id, 'ses_island1')).toBeNull();
  });
});

describe('Auto candidates', () => {
  it('orders by free slots, then by the route, and says why each other machine was passed over', async () => {
    const live = {
      [ISLAND.id]: { reach: 'online', route: 'relay', status: { slots: { total: 4, busy: 1, free: 3 }, models: ['a/b'] }, projects: [{ directory: '/srv', identity: IDENTITY }], checkedAt: 1_000 },
      [DESK.id]: { reach: 'online', route: 'direct', status: { slots: { total: 4, busy: 1, free: 3 }, models: ['a/b'] }, projects: [{ directory: '/srv', identity: IDENTITY }], checkedAt: 1_000 },
      c0c0c0c0c0c0: { reach: 'online', route: 'direct', status: { slots: { total: 2, busy: 2, free: 0 }, models: ['a/b'] }, projects: [{ directory: '/srv', identity: IDENTITY }], checkedAt: 1_000 },
      d0d0d0d0d0d0: { reach: 'online', route: 'direct', status: null, projects: [], checkedAt: null },
      e0e0e0e0e0e0: { reach: 'online', route: 'direct', status: { slots: { total: 2, busy: 0, free: 2 }, models: ['x/y'] }, projects: [{ directory: '/srv', identity: IDENTITY }], checkedAt: 1_000 },
    };
    const nodes = [
      ISLAND, DESK, { id: 'c0c0c0c0c0c0', name: 'full', auto: true, agents: true }, { id: 'd0d0d0d0d0d0', name: 'quiet', auto: true, agents: true },
      { id: 'e0e0e0e0e0e0', name: 'other-models', auto: true, agents: true }, { id: 'f0f0f0f0f0f0', name: 'manual', auto: false, agents: true },
    ];
    const { candidates, passed } = await autoCandidates({
      nodes: async () => nodes,
      liveOf: (nodeId) => live[nodeId],
      askStatus: async () => null,
      local: async () => ({ included: true, free: 1, total: 4, models: ['a/b'] }),
      now: () => 5_000,
    }, { identity: IDENTITY, model: 'a/b', localName: 'laptop', caller: 'agent' });

    expect(candidates.map((candidate) => (candidate.kind === 'local' ? 'laptop' : candidate.node.name))).toEqual(['desk', 'island', 'laptop']);
    expect(passed).toEqual([
      { name: 'full', reason: 'all 2 slots are taken' },
      { name: 'quiet', reason: 'did not answer within 5 seconds' },
      { name: 'other-models', reason: 'does not offer a/b' },
      { name: 'manual', reason: 'excluded from auto machine selection' },
    ]);
  });

  it('hides a machine with agents off from an agent\'s pick, while the person\'s composer pick still takes it', async () => {
    const closed = { ...DESK, agents: false };
    const sources = {
      nodes: async () => [closed],
      liveOf: () => ({ reach: 'online', route: 'direct', status: { slots: { total: 2, busy: 0, free: 2 }, models: ['a/b'] }, projects: [{ directory: '/srv', identity: IDENTITY }], checkedAt: 1_000 }),
      askStatus: async () => null,
      local: async () => ({ included: false, free: 0, total: 1, models: null }),
      now: () => 5_000,
    };
    const query = { identity: IDENTITY, model: 'a/b', localName: 'laptop' };
    const agent = await autoCandidates(sources, { ...query, caller: 'agent' });
    expect(agent.candidates).toEqual([]);
    expect(agent.passed.map(({ name }) => name)).toEqual(['laptop']);
    const person = await autoCandidates(sources, { ...query, caller: 'person' });
    expect(person.candidates.map((candidate) => candidate.node?.name)).toEqual(['desk']);
  });
});

describe('a machine the person turned agents off for', () => {
  it('is left out of machines.list, refused by name or id, and its sessions are refused by id', async () => {
    const island = createFakeMachine();
    const nodes = [ISLAND, DESK];
    const hub = await createHub({ nodes, machines: { [ISLAND.id]: island, [DESK.id]: createFakeMachine() } });
    const owned = await hub.work.route('session.create', { prompt: 'x', ownWork: true, target: { kind: 'node', node: 'island' } }, hub.context, hub.here);
    nodes[0] = { ...ISLAND, agents: false };
    const calls = island.controlCalls.length;

    const { machines } = await hub.work.route('machines.list', {}, hub.context, hub.here);
    expect(machines.map(({ name }) => name)).toEqual(['desk']);
    const refused = { statusCode: 403, code: 'agents_off', message: 'Agents are turned off for island. The person can turn them on in Settings > Machines.' };
    for (const node of ['island', ISLAND.id]) {
      await expect(hub.work.route('session.create', { prompt: 'x', target: { kind: 'node', node } }, hub.context, hub.here)).rejects.toMatchObject(refused);
      await expect(hub.work.route('models.search', { target: { kind: 'node', node } }, hub.context, hub.here)).rejects.toMatchObject(refused);
      await expect(hub.work.route('projects.list', { target: { kind: 'node', node } }, hub.context, hub.here)).rejects.toMatchObject(refused);
    }
    for (const action of ['session.send', 'session.status', 'session.messages', 'session.markDone']) {
      await expect(hub.work.route(action, { sessionId: owned.sessionId, prompt: 'again' }, hub.context, hub.here)).rejects.toMatchObject(refused);
    }
    const mine = await hub.work.route('session.list', { mine: true }, hub.context, async () => ({ sessions: [] }));
    expect(mine.sessions).toMatchObject([{ id: owned.sessionId, status: { type: 'refused', reason: refused.message } }]);
    await expect(hub.work.route('session.create', { prompt: 'x', target: { kind: 'node', node: 'nowhere' } }, hub.context, hub.here))
      .rejects.toMatchObject({ message: 'There is no machine called nowhere. Machines: desk' });
    expect(island.controlCalls).toHaveLength(calls);
    expect(hub.here).not.toHaveBeenCalled();
  });

  it('takes no new workflow agent, named, by Auto or from a saved placement, and still lets a running one be read', async () => {
    const sent = [];
    const closed = { ...ISLAND, agents: false };
    const host = {
      known: async () => [closed],
      liveOf: () => ({ reach: 'online', route: 'ssh', status: LIVE_STATUS, projects: [{ directory: '/srv/app', identity: IDENTITY }], checkedAt: Date.now() }),
      request: async (_nodeId, request) => {
        sent.push(JSON.parse(request.body.toString()).action);
        return answer(200, { ok: true });
      },
      want: () => undefined,
      isBlocked: () => false,
    };
    const delegation = createDelegation({ host, delegations: {}, readIdentity: async () => IDENTITY });
    const port = createMachineAgentPort({
      host, delegation, localName: () => 'laptop', drain: () => undefined,
      autoSources: { askStatus: async () => null, local: async () => ({ included: false, free: 0, total: 1, models: null }) },
    });
    const refused = { statusCode: 403, code: 'agents_off' };
    await expect(port.candidates({ target: { kind: 'node', node: 'island' }, directory: '/Users/me/app', model: null })).rejects.toMatchObject(refused);
    await expect(port.candidates({ target: { kind: 'auto' }, directory: '/Users/me/app', model: null }))
      .rejects.toMatchObject({ code: 'no_machine_free', message: expect.not.stringContaining('island') });
    await expect(port.call(ISLAND.id, { action: 'workflow-agent.start', input: {} })).rejects.toMatchObject(refused);
    await expect(port.call(ISLAND.id, { action: 'workflow-agent.follow-up', input: {} })).rejects.toMatchObject(refused);
    await port.call(ISLAND.id, { action: 'workflow-agent.attach', input: {} });
    expect(sent).toEqual(['workflow-agent.attach']);
  });
});

describe('nesting a machine session under its hub parent', () => {
  const parentOf = (sessionId) => (sessionId === 'ses_island1' ? 'ses_parent' : null);
  const remoteOwner = { hub: 'hub-server-id-0123456789', hubLabel: 'Laptop', sessionId: 'ses_parent' };

  it('sets the parent from the hub\'s registry and drops the machine\'s owner mark', () => {
    const record = { id: 'ses_island1', metadata: { openchamber: { kind: 'operator-child', remoteOwner, report: { state: 'done' } } } };
    expect(projectDelegatedParent(record, parentOf)).toEqual({ id: 'ses_island1', metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_parent', report: { state: 'done' } } } });
  });

  it('never trusts a parent the machine names itself', () => {
    const claimed = { id: 'ses_other', metadata: { openchamber: { kind: 'operator-child', remoteOwner: { ...remoteOwner, sessionId: 'ses_another' } } } };
    expect(projectDelegatedParent(claimed, parentOf)).toBe(claimed);
    const takenOver = { id: 'ses_island1', metadata: { openchamber: { workState: 'open' } } };
    expect(projectDelegatedParent(takenOver, parentOf)).toBe(takenOver);
  });

  it('projects the parent into the session events the hub passes on', () => {
    const created = { type: 'session.created', data: { sessionID: 'ses_island1', metadata: { openchamber: { kind: 'operator-child', remoteOwner } } } };
    expect(projectDelegatedEvent(created, parentOf).data.metadata.openchamber).toEqual({ kind: 'operator-child', parentID: 'ses_parent' });
    const updated = { type: 'session.metadata.updated', data: { sessionID: 'ses_island1', metadata: { openchamber: { kind: 'operator-child', remoteOwner, report: { state: 'waiting' } } } } };
    expect(projectDelegatedEvent(updated, parentOf).data.metadata.openchamber.parentID).toBe('ses_parent');
    const status = { type: 'session.status', data: { sessionID: 'ses_island1' } };
    expect(projectDelegatedEvent(status, parentOf)).toBe(status);
  });
});
