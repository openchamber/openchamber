import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import compression from 'compression';
import express from 'express';
import request from 'supertest';
import { JsonSchema, Schema, SchemaRepresentation } from 'effect';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildAgentToolEntries, createAgentToolRuntime, managedPermissionRules } from './runtime.js';
import { createOpenChamberControlService } from '../openchamber-control/service.js';
import { createPoolServer } from '../pools/server.js';
import { report as strictV1Report } from '../pools/contracts.js';
import { isActionDenied } from '../opencode/permission-rules.js';
import { createWorkflowAgentSessions } from '../workflows/agent-session.js';
import { createFakeOpenCode } from '../workflows/agent-session.test-support.js';
import { attachMachineAgentPort } from '../nodes/workflow-agents.js';
import { createNodeWorkflowAgents } from '../node-self/workflow-agents.js';
import { createDispatchOutboxStore } from '../node-self/outbox.js';
import { machineAgentRequestSchema } from '../workflows/machine-agents.js';
import { createProjectContextRuntime } from '../project-context/runtime.js';
import { createProjectIdFromPath } from '../projects/project-id.js';
import { AGENT_TOOL_ACTION_TITLES, OPENCHAMBER_AGENT_TOOL_ACTION_DEFINITIONS, OPENCHAMBER_CONTROL_ACTION_DEFINITIONS } from '../openchamber-control/actions.js';

const temporaryDirectories = [];

const decodeInput = (tool, input) => {
  const draft = JsonSchema.fromSchemaDraft2020_12(tool.input);
  return Schema.decodeUnknownSync(Schema.make(SchemaRepresentation.fromJsonSchemaDocument(draft).ast))(input);
};

it('decodes legacy control and terminal calls before the plugin executes', async () => {
  const { runtime, dataDir } = await createRuntime();
  await prepareManagedEnv(runtime, { includeControl: true, includeTerminal: true });
  const tools = await loadTools(dataDir, 'old-input');
  for (const [action, parameters] of [
    ['status', { sessionId: 'ses_child' }], ['send', { answerNow: true, sessionId: 'ses_child', prompt: 'Next' }],
    ['session.messages', { last: 3 }], ['session.messages', { lastAssistant: true }], ['session.list', { own: true }],
    ['terminal.read', { sessionId: 'term_1' }],
  ]) {
    const tool = action === 'terminal.read' ? tools.openchamber_terminal : tools.openchamber;
    for (const input of [{ action, parameters }, { action, ...parameters }]) expect(decodeInput(tool, input)).toEqual(input);
  }
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(temporaryDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const createRuntime = async (overrides = {}) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-agent-tool-'));
  temporaryDirectories.push(dataDir);
  const executeAction = vi.fn(async () => ({ projects: [] }));
  const runtime = createAgentToolRuntime({
    crypto,
    fsPromises: fs,
    path,
    instanceDir: dataDir,
    getActivePort: () => 3901,
    executeAction,
    ...overrides,
  });
  return { runtime, dataDir, executeAction };
};

const pluginDirectoryFor = (dataDir) => path.join(dataDir, 'agent-tool', 'openchamber-agent-tool');

const createPageWaitSignals = () => {
  const calls = new Map();
  const forCall = (id) => {
    if (!calls.has(id)) calls.set(id, Promise.withResolvers());
    return calls.get(id);
  };
  return {
    onPageWaitChange: (change) => { if (change.type === 'waiting') forCall(change.callId).resolve(); },
    ready: (id) => forCall(id).promise,
  };
};

/** What a managed OpenCode child start does: write the plugin, mint a token. */
const prepareManagedEnv = async (runtime, options) => {
  const pluginDirectory = await runtime.materializePlugin(options);
  return { pluginDirectory, ...runtime.createChildEnv() };
};

/** Loads the generated plugin and returns the tools it registers, by name. */
// `hooks` collects the session hooks the plugin registers, by name, and
// `removed` the ids of OpenCode's own tools it takes away, `namespaces` the
// namespaces it registers.
// `context` adds plugin context domains a test needs, such as `permission`.
const loadTools = async (dataDir, tag, hooks = {}, removed = [], namespaces = [], context = {}) => {
  const entrypoint = path.join(pluginDirectoryFor(dataDir), 'index.js');
  const pluginModule = await import(`${pathToFileURL(entrypoint).href}?${tag}=${Date.now()}`);
  const registered = {};
  await pluginModule.default.setup({
    ...context,
    tool: {
      ...context.tool,
      transform: (edit) => {
        edit({
          add: (tool) => { registered[tool.name] = tool; },
          remove: (id) => { removed.push(id); },
          namespace: (namespace) => { namespaces.push(namespace); },
        });
      },
    },
    session: {
      ...context.session,
      hook: async (name, callback) => {
        const earlier = hooks[name];
        hooks[name] = earlier ? async (draft) => { await earlier(draft); await callback(draft); } : callback;
      },
    },
  });
  return registered;
};

describe('agent tool action allowlist', () => {
  it('defines a short title and agent description for every action', () => {
    expect(OPENCHAMBER_CONTROL_ACTION_DEFINITIONS.every(({ action, title, description }) => action && title && description)).toBe(true);
  });

  it('asks for the task name in the language of the user', () => {
    const workName = OPENCHAMBER_CONTROL_ACTION_DEFINITIONS.find(({ action }) => action === 'work.name');
    expect(workName.description).toContain("in the user's latest language");
  });

  // The schema is the same whether or not leads ask about models, so it may
  // not tell a lead that a model needs approval.
  it('demands no model approval in the model parameter every lead gets', () => {
    const options = Object.fromEntries(['Control', 'Schedule', 'Web', 'Memory', 'Knowledge', 'Notify', 'Render', 'Share', 'Image', 'Secret', 'Usage', 'Terminal', 'Actions', 'Workflow'].map((name) => [`include${name}`, name === 'Control']));
    const model = buildAgentToolEntries(options).control.match(/provider\/model\. Leads:[^"]*/)?.[0];
    expect(model).toContain('keep to the models the user named and any limits they set');
    expect(model).not.toMatch(/approv/i);
  });

  it('refuses a misspelled field before dispatch for every agent action', async () => {
    const { runtime, executeAction } = await createRuntime();
    const takesSquadInput = (action) => /^squad\.(?!list|status|pause|resume|stop|close)/.test(action);
    for (const action of Object.keys(AGENT_TOOL_ACTION_TITLES).filter((name) => !takesSquadInput(name))) {
      await expect(runtime.execute({ input: { action, typo: true } })).resolves.toMatchObject({
        action, ok: false, error: {
          kind: 'usage',
          message: expect.stringContaining(action === 'lead.brief' ? 'lead.brief takes no parameters' : 'typo'),
        },
      });
    }
    expect(executeAction).not.toHaveBeenCalled();
  });

  it.each([
    ['projects.list', {}],
    ['models.list', {}],
    ['session.list', { projectId: 'project-1' }],
    ['session.create', { projectId: 'project-1' }],
    ['session.send', { sessionId: 'ses_1', prompt: 'Next step' }],
    ['session.fork', { sessionId: 'ses_1', messageId: 'msg_1' }],
    ['session.status', { sessionId: 'ses_1' }],
    ['session.messages', { sessionId: 'ses_1', limit: 1 }],
    ['session.markDone', { sessionId: 'ses_1' }],
    ['session.track', { sessionId: 'ses_1' }],
    ['schedule.list', { projectId: 'project-1' }],
    ['schedule.create', { daily: '09:00' }],
    ['schedule.run', { taskId: 'task-1' }],
    ['schedule.delete', { taskId: 'task-1' }],
    ['schedule.toggle', { taskId: 'task-1', disabled: true }],
    ['file.open', { path: 'test.txt' }],
    ['folder.list', { projectId: 'project-1' }],
    ['folder.create', { name: 'Current' }],
    ['folder.move', { folder: null }],
    ['machines.list', {}],
    ['session.create', { prompt: 'Fix it', ownWork: true, target: { kind: 'node', node: 'island' } }],
    ['session.create', { prompt: 'Fix it', target: { kind: 'local' } }],
    ['models.search', { query: 'glm', directory: '/nodes/a1b2c3d4e5f6/srv/app', target: { kind: 'node', node: 'island' } }],
  ])('delegates %s to the shared control service', async (action, parameters) => {
    const { runtime, executeAction } = await createRuntime();
    const input = { action, ...parameters };
    await runtime.execute({ input, contextDirectory: '/work/project' });
    expect(executeAction).toHaveBeenCalledWith(action, input, '/work/project', {});
  });

  it('passes the exact Markdown and calling step to lead.publish', async () => {
    const { runtime, executeAction } = await createRuntime();
    const input = { action: 'lead.publish', text: '  **Published**  \n\n    code\n' };
    await runtime.execute({ input, sessionID: 'ses_1', messageID: 'msg_1' });
    expect(executeAction).toHaveBeenCalledWith('lead.publish', input, undefined, { contextSessionId: 'ses_1', contextMessageId: 'msg_1' });
  });

  it('passes waitingOn of report.send through', async () => {
    const { runtime, executeAction } = await createRuntime();
    const input = { action: 'report.send', state: 'waiting', summary: 'Build runs', waitingFor: 'the build', minutes: 5, waitingOn: ['sh_build'] };
    const result = await runtime.execute({ tool: 'openchamber_report', input, sessionID: 'ses_1' });
    expect(result.ok).toBe(true);
    expect(executeAction).toHaveBeenCalledWith('report.send', input, undefined, { contextSessionId: 'ses_1' });
  });

  it.each(['session.create', 'session.fork', 'models.search'])('refuses an old automatic target for %s before dispatch', async action => {
    const { runtime, executeAction } = await createRuntime();
    const result = await runtime.execute({ input: { action, target: { kind: 'auto' } } });
    expect(result).toMatchObject({ ok: false, error: { kind: 'usage', message: expect.stringContaining('Automatic machine choice is not available to agents') } });
    expect(executeAction).not.toHaveBeenCalled();
  });

  it('refuses a misspelled field inside target before dispatch', async () => {
    const { runtime, executeAction } = await createRuntime();
    const result = await runtime.execute({ input: { action: 'session.create', prompt: 'x', target: { kind: 'node', machine: 'island' } } });
    expect(result).toMatchObject({ ok: false, error: { kind: 'usage', message: expect.stringContaining('target has no field "machine"') } });
    expect(executeAction).not.toHaveBeenCalled();
  });

  it.each([
    'session.delete',
    'schedule.status',
  ])('rejects %s outside the agent allowlist without invoking the service', async (action) => {
    const { runtime, executeAction } = await createRuntime();
    await expect(runtime.execute({ input: { action } })).resolves.toEqual(expect.objectContaining({
      ok: false,
      action,
      error: expect.objectContaining({ kind: 'usage' }),
    }));
    expect(executeAction).not.toHaveBeenCalled();
  });
});

describe('managed agent tool runtime', () => {
  it('rejects a stale note replacement from a second session without a write or event', async () => {
    const owner = createProjectIdFromPath('/repo');
    const onChanged = vi.fn();
    const { runtime, dataDir } = await createRuntime({
      resolveSessionDirectory: async (id) => ['ses_A', 'ses_B'].includes(id) ? '/repo' : null,
      executeAction: (...args) => service.execute(...args),
    });
    const projectContextRuntime = createProjectContextRuntime({
      fsPromises: fs, path, projectsDirPath: path.join(dataDir, 'projects'),
      createId: () => 'note-1', onChanged,
    });
    const service = createOpenChamberControlService({
      projectContextRuntime,
      resolveProjectContextId: async (directory) => directory === '/repo' ? owner : '',
      sessionService: { resolveDirectory: async () => '/repo' },
    });
    const call = (sessionID, action, parameters = {}) => runtime.execute({
      tool: 'openchamber_knowledge', sessionID, input: { action, ...parameters },
    });
    await call('ses_A', 'save', { kind: 'note', body: 'v1' });
    const a = (await call('ses_A', 'list')).data.notes[0];
    const b = (await call('ses_B', 'list')).data.notes[0];
    expect(a.body).toBe('v1');
    expect(b.body).toBe('v1');
    expect(await call('ses_A', 'save', { kind: 'note', id: a.id, body: 'v2', expected: a.body }))
      .toMatchObject({ ok: true, action: 'knowledge.save', data: { projectId: owner, note: { body: 'v2' } } });
    const committed = await fs.readFile(projectContextRuntime.contextPathFor(owner), 'utf8');
    const events = onChanged.mock.calls.length;
    expect(await call('ses_B', 'save', { kind: 'note', id: b.id, body: 'v3', expected: b.body }))
      .toEqual({ schemaVersion: 1, ok: false, action: 'knowledge.save', error: {
        kind: 'usage', message: 'Project note changed; reload before saving',
      } });
    expect(await fs.readFile(projectContextRuntime.contextPathFor(owner), 'utf8')).toBe(committed);
    expect(onChanged).toHaveBeenCalledTimes(events);
    const reread = (await call('ses_B', 'list')).data.notes[0];
    expect(reread).toMatchObject({ body: 'v2', origin: { sessionId: 'ses_A' } });
    expect(await call('ses_B', 'save', { kind: 'note', id: b.id, body: 'v3', expected: reread.body }))
      .toMatchObject({ ok: true, data: { note: { body: 'v3', origin: { sessionId: 'ses_A' } } } });
  });

  it('runs generated knowledge calls through authenticated HTTP and persistent storage', async () => {
    const directory = '/repo';
    const owner = createProjectIdFromPath(directory);
    const onChanged = vi.fn();
    const showPlan = vi.fn(() => 1);
    const { runtime, dataDir } = await createRuntime({
      resolveSessionDirectory: async (id) => id === 'ses_caller' ? directory : null,
      executeAction: (...args) => service.execute(...args),
    });
    const projectContextRuntime = createProjectContextRuntime({
      fsPromises: fs, path, projectsDirPath: path.join(dataDir, 'projects'),
      createId: () => crypto.randomUUID(), onChanged,
      resolveSharedPlansDir: async () => path.join(dataDir, 'shared-plans'),
    });
    const service = createOpenChamberControlService({
      projectContextRuntime,
      resolveProjectContextId: async (resolved) => resolved === directory ? owner : '',
      sessionService: { resolveDirectory: async () => directory },
      showPlan,
    });
    const prepared = await prepareManagedEnv(runtime, { includeControl: false, includeWeb: false, includeMemory: false, includeKnowledge: true });
    const tools = await loadTools(dataDir, 'persistent-knowledge');
    const app = express();
    runtime.registerRoutes(app, express);
    const server = await new Promise((resolve) => {
      const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', `http://127.0.0.1:${server.address().port}/api/openchamber/agent-tool`);
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', prepared.OPENCHAMBER_AGENT_TOOL_TOKEN);
    const call = async (action, parameters = {}) => JSON.parse((await tools.openchamber_knowledge.execute(
      { action, parameters }, { sessionID: 'ses_caller', progress: async () => {} },
    )).content);
    try {
      expect(await call('save', { kind: 'note', body: 'Agent note', origin: { sessionId: 'spoof' } }))
        .toMatchObject({ ok: false, error: { kind: 'usage', message: expect.stringContaining('"origin"') } });
      expect(onChanged).not.toHaveBeenCalled();
      const created = await call('save', { kind: 'note', body: 'Agent note' });
      expect(created).toMatchObject({ ok: true, schemaVersion: 1, data: { projectId: owner, note: { body: 'Agent note', source: 'agent', origin: { sessionId: 'ses_caller' } } } });
      const noteId = created.data.note.id;
      const note = (await call('list')).data.notes.find((entry) => entry.id === noteId);
      expect((await call('save', { kind: 'note', id: noteId, body: 'Edited note', expected: note.body })).ok).toBe(true);
      const beforeNoteConflict = onChanged.mock.calls.length;
      const beforeNoteWrite = await fs.readFile(projectContextRuntime.contextPathFor(owner), 'utf8');
      expect(await call('save', { kind: 'note', id: noteId, body: 'Stale note', expected: note.body })).toMatchObject({
        ok: false, error: { kind: 'usage', message: expect.stringContaining('reload before saving') },
      });
      expect(onChanged).toHaveBeenCalledTimes(beforeNoteConflict);
      expect(await fs.readFile(projectContextRuntime.contextPathFor(owner), 'utf8')).toBe(beforeNoteWrite);

      const todoId = (await call('save', { kind: 'todo', body: 'First' })).data.todo.id;
      await projectContextRuntime.createTodo(owner, { text: 'UI item' });
      expect((await call('save', { kind: 'todo', id: todoId, completed: true })).data.todo).toMatchObject({ id: todoId, completed: true });

      const createdPlan = (await call('save', { kind: 'plan', body: '# Agent plan\n\n- [ ] Original' })).data.plan;
      const planId = createdPlan.id;
      // The agent reads and ticks the plan through its file, by the path save gave.
      const original = await fs.readFile(createdPlan.path, 'utf8');
      expect(original).toBe('# Agent plan\n\n- [ ] Original');
      await fs.writeFile(createdPlan.path, original.replace('- [ ]', '- [x]'));
      const raw = '# Agent plan\r\n\r\n- [x] Original, rewritten';
      expect((await call('save', { kind: 'plan', id: planId, body: raw, expected: '# Agent plan\n\n- [x] Original' })).data.plan.path).toBe(createdPlan.path);
      const beforeConflict = onChanged.mock.calls.length;
      expect(await call('save', { kind: 'plan', id: planId, body: '# Stale', expected: original })).toMatchObject({ ok: false, error: { kind: 'usage' } });
      expect(onChanged).toHaveBeenCalledTimes(beforeConflict);
      expect((await call('show', { kind: 'plan', id: planId })).data).toEqual({ projectId: owner, planId, shown: true });
      expect(showPlan).toHaveBeenCalledWith({ projectId: owner, planId, title: 'Agent plan', directory, sessionId: 'ses_caller' });

      const listed = (await call('list')).data;
      expect(listed.notes[0]).toMatchObject({ id: noteId, body: 'Edited note', source: 'agent' });
      expect(listed.todos.map((todo) => todo.text)).toEqual(['UI item', 'First']);
      expect(listed.plans).toEqual([expect.objectContaining({ id: planId, title: 'Agent plan', path: createdPlan.path })]);
      expect(await fs.readFile(listed.plans[0].path, 'utf8')).toBe(raw);

      // Plan work: links, dependencies, filters and the plan session through the
      // generated tool; null and [] reach storage as clears, never as omissions.
      const one = (await call('save', { kind: 'todo', body: 'Step one', planId })).data.todo;
      const two = (await call('save', { kind: 'todo', body: 'Step two', planId, dependsOn: [one.id] })).data.todo;
      // A model can send dependsOn as a JSON string, nested or beside the
      // action as a recorded GLM call did. It is parsed once and kept only as an
      // array; every other value reaches the strict server check unchanged.
      expect((await call('save', { kind: 'todo', id: two.id, dependsOn: '[]' })).data.todo).not.toHaveProperty('dependsOn');
      const flat = await tools.openchamber_knowledge.execute(
        { action: 'knowledge.save', kind: 'todo', id: two.id, dependsOn: JSON.stringify([one.id]) },
        { sessionID: 'ses_caller', progress: async () => {} },
      );
      expect(JSON.parse(flat.content).data.todo).toMatchObject({ dependsOn: [one.id] });
      for (const dependsOn of ['[not json', JSON.stringify({ id: one.id }), one.id, '[1]']) {
        expect(await call('save', { kind: 'todo', id: two.id, dependsOn }))
          .toMatchObject({ ok: false, error: { message: 'dependsOn must be an array of todo ids' } });
      }
      expect((await call('save', { kind: 'note', id: noteId, planId })).data.note)
        .toMatchObject({ body: 'Edited note', planId, origin: { sessionId: 'ses_caller' } });
      const readyInPlan = async () => (await call('list', { planId, ready: true })).data.todos.map((todo) => todo.text);
      expect(await readyInPlan()).toEqual(['Step one']);
      expect((await call('save', { kind: 'todo', id: one.id, completed: true })).ok).toBe(true);
      expect(await readyInPlan()).toEqual(['Step two']);
      expect((await call('list', { planId })).data).toMatchObject({
        notes: [{ id: noteId }], todos: [{ id: two.id }, { id: one.id }], plans: [{ id: planId, path: createdPlan.path }],
      });

      expect((await call('save', { kind: 'plan', id: planId, sessionId: 'ses_worker' })).data.plan)
        .toMatchObject({ id: planId, path: createdPlan.path, session: { sessionId: 'ses_worker' } });
      const beforeMixed = await fs.readFile(projectContextRuntime.contextPathFor(owner), 'utf8');
      expect(await call('save', { kind: 'plan', id: planId, sessionId: 'ses_other', body: '# Mixed' })).toMatchObject({ ok: false, error: { kind: 'usage' } });
      expect(await fs.readFile(projectContextRuntime.contextPathFor(owner), 'utf8')).toBe(beforeMixed);
      expect(await fs.readFile(createdPlan.path, 'utf8')).toBe(raw);
      expect((await call('save', { kind: 'plan', id: planId, sessionId: null })).data.plan).not.toHaveProperty('session');

      expect((await call('save', { kind: 'note', id: noteId, planId: null })).data.note).not.toHaveProperty('planId');
      // Deleting the first step drops it from the second's dependencies.
      expect((await call('delete', { kind: 'todo', id: one.id })).ok).toBe(true);
      expect((await call('list', { planId })).data.todos).toEqual([expect.not.objectContaining({ dependsOn: expect.anything() })]);
      expect((await call('delete', { kind: 'todo', id: two.id })).ok).toBe(true);

      await fs.mkdir(path.join(dataDir, 'shared-plans'));
      await fs.writeFile(path.join(dataDir, 'shared-plans', 'team.md'), '# Team\n');
      const sharedId = 'shared:team.md';
      expect((await call('save', { kind: 'plan', id: sharedId, body: '# Team edited\n', expected: '# Team\n' })).ok).toBe(true);
      expect(await fs.readFile(path.join(dataDir, 'shared-plans', 'team.md'), 'utf8')).toBe('# Team edited\n');
      for (const [kind, id] of [['plan', sharedId], ['note', noteId], ['todo', todoId], ['plan', planId]]) {
        expect((await call('delete', { kind, id })).ok).toBe(true);
      }
      expect((await call('show', { kind: 'plan', id: planId })).ok).toBe(false);
      expect(await projectContextRuntime.readContext(owner)).toMatchObject({ notes: [], plans: [], todos: [{ text: 'UI item' }] });
      expect(onChanged.mock.calls.every(([projectId]) => projectId === owner)).toBe(true);
      vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', 'wrong-token');
      expect(await call('list')).toMatchObject({
        ok: false, error: { status: 401, message: expect.stringContaining("did not accept this tool's credentials") },
      });
    } finally {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  it('exposes project knowledge as its own tool carrying only its own inputs', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeKnowledge: true });
    const tools = await loadTools(dataDir, 'knowledge-schema');
    const knowledge = tools.openchamber_knowledge;
    expect(knowledge.description).toContain('Project knowledge panel');
    const actions = knowledge.input.properties.action.enum;
    expect(actions).toEqual(['knowledge.list', 'knowledge.save', 'knowledge.delete', 'knowledge.show', 'list', 'save', 'delete', 'show']);
    const parameters = knowledge.input.properties.parameters.properties;
    expect(Object.keys(parameters).sort()).toEqual(['body', 'completed', 'dependsOn', 'directory', 'expected', 'id', 'kind', 'planId', 'projectId', 'ready', 'sessionId']);
    expect(parameters.kind.enum).toEqual(['note', 'todo', 'plan']);
    expect(parameters.completed.type).toBe('boolean');
    expect(parameters.ready.type).toBe('boolean');
    expect(parameters.planId.type).toEqual(['string', 'null']);
    expect(parameters.sessionId.type).toEqual(['string', 'null']);
    expect(parameters.dependsOn).toMatchObject({ type: 'array', items: { type: 'string' } });
    expect(tools.openchamber.input.properties.action.description).not.toContain('knowledge.list:');
    // The control tool keeps its own session id, a plain string.
    expect(tools.openchamber.input.properties.parameters.properties.sessionId).toEqual({ type: 'string' });
    for (const tool of ['openchamber', 'openchamber_web', 'openchamber_memory']) {
      for (const field of ['kind', 'expected', 'completed', 'planId', 'dependsOn', 'ready']) {
        expect(tools[tool].input.properties.parameters.properties).not.toHaveProperty(field);
      }
    }
    await runtime.materializePlugin({ includeKnowledge: false });
    expect(await loadTools(dataDir, 'knowledge-disabled')).not.toHaveProperty('openchamber_knowledge');
  });

  it('tells an agent how to recover from a knowledge save conflict', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeKnowledge: true });
    const tools = await loadTools(dataDir, 'knowledge-recovery');
    const knowledge = tools.openchamber_knowledge;

    // The loaded tool the model reads carries the recovery path.
    const expected = knowledge.input.properties.parameters.properties.expected;
    expect(expected.description).toContain('knowledge.list');
    expect(expected.description).toContain('same id');
    expect(knowledge.description).toContain('retry the save with the same id');
  });

  it('tells an agent where to save a plan before it picks a tool, only while the knowledge tool is on', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeKnowledge: true });
    const namespaces = [];
    const hooks = {};
    const { openchamber_knowledge: knowledge } = await loadTools(dataDir, 'knowledge-plan-store', hooks, [], namespaces);

    // The catalog line is all an agent sees while it chooses; without Code Mode
    // it sees the description. Both answer OpenCode's Plan mode reminder, which
    // names ~/.opencode/plan, and leave that folder to a request for a file.
    const line = namespaces.find(({ name }) => name === 'openchamber_knowledge').description;
    expect(line).toContain('knowledge.save with kind plan');
    for (const text of [line, knowledge.description]) {
      expect(text).toContain('in Plan mode too');
      expect(text).toContain('~/.opencode/plan');
      expect(text).toContain('when the user asks for a file');
    }
    expect(knowledge.description.length).toBeLessThanOrEqual(2048);

    const user = (text) => ({ role: 'user', content: [{ type: 'text', text }] });
    const reminder = user('<system-update>\nYou are in Plan mode. Write plan files only in:\n/home/u/.opencode/plan\n</system-update>');
    const prompt = user('Save this plan');
    for (const hook of ['context', 'compaction', 'generate']) {
      const draft = { agent: 'plan', messages: [reminder, prompt] };
      await hooks[hook](draft);
      expect(draft.messages).toEqual([reminder, user(expect.stringContaining('knowledge.save with kind plan')), prompt]);
    }
    const ordinary = { agent: 'build', messages: [prompt] };
    await hooks.context(ordinary);
    expect(ordinary.messages).toEqual([prompt]);

    await runtime.materializePlugin({ includeKnowledge: false });
    const withoutKnowledge = [];
    const hooksOff = {};
    await loadTools(dataDir, 'knowledge-plan-store-off', hooksOff, [], withoutKnowledge);
    for (const hook of ['context', 'compaction', 'generate']) {
      const draft = { agent: 'plan', messages: [reminder, prompt] };
      await hooksOff[hook]?.(draft);
      expect(draft.messages).toEqual([reminder, prompt]);
    }
    expect(withoutKnowledge.length).toBeGreaterThan(0);
    expect(withoutKnowledge.some(({ description }) => description.includes('~/.opencode/plan'))).toBe(false);
  });

  it('uses the callback session for knowledge scope and provenance', async () => {
    const { runtime, executeAction } = await createRuntime({ resolveSessionDirectory: async (id) => id === 'ses_real' ? '/real' : null });
    const input = { action: 'knowledge.save', kind: 'note', body: 'Note' };
    await runtime.execute({ tool: 'openchamber_knowledge', input, sessionID: 'ses_real', contextDirectory: '/spoof', contextSessionId: 'spoof' });
    expect(executeAction).toHaveBeenCalledWith('knowledge.save', input, '/real', { contextSessionId: 'ses_real' });
    await runtime.execute({ tool: 'openchamber_knowledge', input, sessionID: 'missing', contextDirectory: '/spoof' });
    expect(executeAction).toHaveBeenLastCalledWith('knowledge.save', input, undefined, { contextSessionId: 'missing' });
    const rejected = await runtime.execute({ tool: 'openchamber_memory', input });
    expect(rejected.ok).toBe(false);
    expect(executeAction).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['secret.list', { action: 'secret.list' }],
    ['secret.run', { action: 'secret.run', program: 'true', reason: 'check', inputs: [{ env: 'API_TOKEN', label: 'API token' }] }],
  ])('looks up %s in the calling session\'s directory, never one the callback names', async (action, input) => {
    const { runtime, executeAction } = await createRuntime({ resolveSessionDirectory: async (id) => id === 'ses_real' ? '/real' : null });
    await runtime.execute({ tool: 'openchamber_secret', input, sessionID: 'ses_real', callID: 'call_1', contextDirectory: '/victim' });
    expect(executeAction).toHaveBeenLastCalledWith(action, input, '/real', expect.anything());
    await runtime.execute({ tool: 'openchamber_secret', input, contextDirectory: '/victim' });
    expect(executeAction).toHaveBeenLastCalledWith(action, input, undefined, expect.anything());
  });


  it('introduces the worktree move and leaves the choice to the user', async () => {
    const { runtime, dataDir } = await createRuntime();

    await runtime.materializePlugin({});
    const tool = await loadTools(dataDir, 'worktree-intro');

    expect(tool.openchamber.description).toContain('when requested or to prevent independent edits overwriting each other');
    // OpenCode's own worktree_create makes a detached copy of the current commit.
    expect(tool.openchamber.description).toContain('this session and carry files to a new branch from the default branch');
    expect(tool.openchamber.description).not.toContain('without asking');
    expect(tool.openchamber.input.properties.action.description).toContain('session.moveToWorktree:');
    expect(tool.openchamber.input.properties.parameters.properties.carry).toEqual(expect.objectContaining({ type: 'array' }));
  });

  it('materializes the plugin and mints a per-child callback token', async () => {
    const { runtime, dataDir } = await createRuntime();

    const preparedEnv = await prepareManagedEnv(runtime);
    const manifest = JSON.parse(await fs.readFile(path.join(pluginDirectoryFor(dataDir), 'package.json'), 'utf8'));

    // The managed config layer names this directory; the runtime only writes it.
    expect(preparedEnv.pluginDirectory).toBe(pluginDirectoryFor(dataDir));
    expect(manifest.exports).toEqual({ '.': './index.js' });
    expect(preparedEnv.OPENCHAMBER_AGENT_TOOL_URL).toBe('http://127.0.0.1:3901/api/openchamber/agent-tool');
    expect(preparedEnv.OPENCHAMBER_AGENT_TOOL_TOKEN).toMatch(/^[A-Za-z0-9_-]+$/);
    const tool = await loadTools(dataDir, 'schema');
    expect(tool.openchamber).not.toHaveProperty('title');
    const controlActions = OPENCHAMBER_AGENT_TOOL_ACTION_DEFINITIONS.map(({ action }) => action);
    const actionSchema = tool.openchamber.input.properties.action;
    expect(actionSchema.enum).toBeUndefined();
    for (const action of controlActions) expect(actionSchema.description).toContain(`${action}:`);
    const fields = tool.openchamber.input.properties.parameters.properties;
    expect(fields.text.type).toBe('string');
    for (const key of ['last', 'lastAssistant', 'answerNow']) expect(fields).not.toHaveProperty(key);
    expect(fields.questions.items.properties.options.items.properties.recommended.type).toBe('boolean');
    expect(actionSchema.description).not.toContain('; send:');
    expect(actionSchema.description).not.toContain('schedule.status:');
    expect(tool.openchamber.description).toContain('A dispatch returns at once');
    expect(tool.openchamber.description).toContain('returnResult');
    expect(tool.openchamber.description).toContain('wake once per assignment unless wakeOnDone:false');
    expect(tool.openchamber.description).toContain('outcome and authority');
    expect(tool.openchamber.description).toContain('go to the subagent tool');
    expect(tool.openchamber.input.properties.parameters.properties.ownWork).toMatchObject({ type: 'boolean' });
    expect(actionSchema.description).toContain('session.messages:');
    // An agent never blocks on a session: no wait or timeout in its schema.
    const controlParameters = tool.openchamber.input.properties.parameters.properties;
    expect(controlParameters).not.toHaveProperty('wait');
    expect(controlParameters).not.toHaveProperty('timeout');
    expect(controlParameters.returnResult.type).toBe('boolean');
    expect(tool.openchamber.input.properties.parameters.properties.sessionId).toEqual({ type: 'string' });
  });

  it('emits both tools, each carrying only its own actions and inputs', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime);
    const tool = await loadTools(dataDir, 'both');

    const controlActions = tool.openchamber.input.properties.action.description;
    const webActions = tool.openchamber_web.input.properties.action.enum;
    expect(webActions).toContain('browser.open');
    expect(webActions).toContain('browser.close');
    expect(webActions).toContain('browser.select');
    expect(controlActions).not.toContain('browser.open');
    expect(webActions).not.toContain('session.create');

    // Turning one tool off has to remove its inputs too, not just its actions.
    expect(Object.keys(tool.openchamber_web.input.properties.parameters.properties)).toContain('url');
    expect(Object.keys(tool.openchamber_web.input.properties.parameters.properties)).toContain('label');
    expect(Object.keys(tool.openchamber_web.input.properties.parameters.properties)).toContain('value');
    expect(Object.keys(tool.openchamber.input.properties.parameters.properties)).not.toContain('selector');
    // The control tool's own `url` names the link session.unlink removes, not a page.
    expect(tool.openchamber.input.properties.parameters.properties.url.description).toContain('session.unlink');
    // A pull request is waited on through wait.start; pr.watch stays off the agent's list.
    expect(controlActions).toContain('wait.start');
    expect(controlActions).not.toContain('pr.watch:');
    const waitDescription = tool.openchamber.input.properties.action.description.split('; ').find((entry) => entry.startsWith('wait.start:'));
    expect(waitDescription).toContain('pending work without its own wake');
    expect(waitDescription).toContain('args:{when:');
    expect(waitDescription).toContain('first match');
    expect(waitDescription).toContain('wait.list');
    expect(waitDescription).not.toContain('call wait.start again to keep waiting');
    expect(Object.keys(tool.openchamber.input.properties.parameters.properties)).toContain('sessionId');
    expect(Object.keys(tool.openchamber.input.properties.parameters.properties)).toContain('path');
    expect(Object.keys(tool.openchamber_web.input.properties.parameters.properties)).not.toContain('path');
  });

  it('keeps control actions open to legacy names without oneOf', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime);
    const tool = await loadTools(dataDir, 'validator');

    expect(tool.openchamber.input.properties.action.enum).toBeUndefined();
    for (const entry of Object.values(tool)) expect(entry.input.properties.action).not.toHaveProperty('oneOf');
  });

  it('declares inputs only inside parameters and lets flattened ones through', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: true, includeWeb: true, includeMemory: true, includeKnowledge: true, includeNotify: true, includeRender: true });
    const tools = await loadTools(dataDir, 'root-shape');

    for (const tool of Object.values(tools)) {
      expect(Object.keys(tool.input.properties).sort()).toEqual(['action', 'parameters']);
      expect(tool.input.additionalProperties).toBe(true);
    }
  });

  it('accepts inputs passed beside the action, not only inside parameters', async () => {
    const { runtime, dataDir } = await createRuntime();
    const prepared = await prepareManagedEnv(runtime);
    const tool = await loadTools(dataDir, 'flat');

    const sent = [];
    const originalFetch = globalThis.fetch;
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', prepared.OPENCHAMBER_AGENT_TOOL_URL);
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', prepared.OPENCHAMBER_AGENT_TOOL_TOKEN);
    globalThis.fetch = async (_endpoint, init) => {
      sent.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ schemaVersion: 1, ok: true, action: 'browser.open', data: {} }));
    };
    const context = { sessionID: 'ses_1', agent: 'build', messageID: 'msg_1', id: 'call_1', progress: async () => {} };

    try {
      // The shape a model actually produced: url and viewport next to action.
      await tool.openchamber_web.execute(
        { action: 'browser.open', url: 'https://example.test', viewport: 'mobile' },
        context,
      );
      // The documented shape must keep working, and win when both are present.
      await tool.openchamber_web.execute(
        { action: 'browser.open', url: 'https://ignored.test', parameters: { url: 'https://example.test/nested' } },
        context,
      );
      // Both tools come from one template, so session control accepts it too.
      await tool.openchamber.execute(
        { action: 'session.messages', sessionId: 'ses_1', limit: 3 },
        context,
      );
    } finally {
      globalThis.fetch = originalFetch;
    }

    expect(sent[0].input).toEqual({ action: 'browser.open', url: 'https://example.test', viewport: 'mobile' });
    expect(sent[1].input.url).toBe('https://example.test/nested');
    expect(sent[2].input).toEqual({ action: 'session.messages', sessionId: 'ses_1', limit: 3 });
    // v2 tools get no directory; the session id is what OpenChamber resolves from.
    expect(sent[2].sessionID).toBe('ses_1');
    expect(sent[2].contextDirectory).toBeUndefined();
  });

  it('declares the workflow tool only when asked, with the scripting guide on script', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: true, includeWorkflow: true });
    const tools = await loadTools(dataDir, 'workflow-tool');

    expect(tools.openchamber_workflow.input.properties.action.enum).toEqual([
      'workflow.check', 'workflow.run', 'workflow.advance', 'workflow.status', 'workflow.result', 'workflow.stop', 'workflow.resume', 'workflow.save', 'workflow.list',
      'check', 'run', 'advance', 'status', 'result', 'stop', 'resume', 'save', 'list',
    ]);
    const parameters = tools.openchamber_workflow.input.properties.parameters.properties;
    expect(parameters.script.description).toContain('agent(prompt, { id, forkFrom, label, phase, agent, model, schema, target })');
    expect(Object.keys(parameters)).toEqual(['script', 'name', 'args', 'runId', 'roundPlan', 'agent', 'overwrite']);
    // The answer tool comes along, direct; the managed config denies it outside workflow agents.
    expect(tools.openchamber_workflow_answer.options).toEqual({ codemode: false });
    expect(Object.keys(tools.openchamber_workflow_answer.input.properties.parameters.properties)).toEqual(['answer']);

    await prepareManagedEnv(runtime, { includeControl: true });
    const off = await loadTools(dataDir, 'workflow-tool-off');
    expect(off.openchamber_workflow).toBeUndefined();
    expect(off.openchamber_workflow_answer).toBeUndefined();
  });

  it.each(['existing', 'toggle'])('limits direct creation only while the session is a lead: %s', async mode => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: true });
    const lead = { openchamber: { lead: { at: 1 } } };
    const session = { metadata: mode === 'existing' ? lead : {}, permissions: [{ action: '*', resource: '*', effect: 'allow' }] };
    const hooks = {};
    const evaluations = [];
    await loadTools(dataDir, 'lead-policy', hooks, [], [], {
      session: { get: async ({ sessionID }) => ({ data: sessionID === 'ses_other' ? {} : session }) },
      permission: { hook: (name, fn) => { if (name === 'evaluate') evaluations.push(fn); } },
    });
    const check = async (action, resource) => {
      const event = { sessionID: 'ses_lead', action, resources: [resource], effect: 'allow' };
      for (const fn of evaluations) await fn(event);
      return event;
    };
    const creation = [['opencode_session_create', '/repo'], ['opencode_session_fork', 'ses_other'],
      ['opencode_api', 'POST /api/session'], ['opencode_api', 'POST /api/session/ses_other/fork']];
    const ordinary = async () => {
      for (const [action, resource] of creation) expect((await check(action, resource)).effect).toBe('allow');
    };
    if (mode === 'toggle') {
      await ordinary();
      session.metadata = lead;
    }
    for (const [action, resource] of creation) expect(await check(action, resource)).toMatchObject({
      effect: 'deny', message: expect.stringContaining('A lead starts work through openchamber'),
    });
    for (const resource of ['GET /api/session', 'POST /api/session/ses_other/prompt', 'GET /api/model']) {
      expect((await check('opencode_api', resource)).effect).toBe('allow');
    }
    for (const action of ['subagent', 'openchamber', 'opencode_session_move', 'opencode_worktree_list', 'opencode_worktree_remove', 'automation_create']) {
      expect((await check(action, '*')).effect).toBe('allow');
    }
    const draft = { sessionID: 'ses_lead', tools: { opencode_session_create: {}, opencode_session_move: {} }, system: [] };
    await hooks.context(draft);
    expect(draft.tools).toEqual({ opencode_session_move: {} });
    expect(session.permissions).toEqual([{ action: '*', resource: '*', effect: 'allow' }]);
    session.parentID = 'ses_parent';
    await ordinary();
    const tools = { opencode_session_create: {} };
    await hooks.context({ ...draft, tools });
    expect(tools.opencode_session_create).toBeDefined();
    delete session.parentID;
    for (const metadata of [{}, { openchamber: { kind: 'operator-child' } }, { openchamber: { kind: 'workflow-agent', poolId: 'pool_a' } }]) {
      session.metadata = metadata;
      await ordinary();
    }
  });

  it('protects the target session metadata for script calls from ordinary sessions', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: true });
    const evaluations = [];
    const link = { kind: 'operator-child', parentID: 'ses_parent' };
    await loadTools(dataDir, 'script-metadata', {}, [], [], {
      session: { get: async ({ sessionID }) => ({ metadata: sessionID === 'ses_owned' ? { openchamber: link } : {} }) },
      permission: { hook: (name, fn) => { if (name === 'evaluate') evaluations.push(fn); } },
    });
    const check = async (resource, body) => {
      const event = { sessionID: 'ses_plain', action: 'opencode_api', effect: 'allow', resources: [resource],
        metadata: { input: { body } } };
      for (const evaluate of evaluations) await evaluate(event);
      return event;
    };
    for (const [resource, body] of [
      ['PATCH /api/session/ses_owned', { metadata: {} }],
      ['PATCH /api/session/ses_owned', { metadata: { openchamber: { ...link, parentID: 'ses_plain' } } }],
      ['PATCH /api/session/ses_plain', { metadata: { openchamber: null } }],
      ['POST /api/session', { metadata: { openchamber: link } }],
      ['POST /api/session', { parentID: 'ses_owned' }],
      ['POST /api/session/ses_owned/fork', {}],
    ]) expect(await check(resource, JSON.stringify(body))).toMatchObject({ effect: 'deny',
      message: 'Session metadata under "openchamber" is managed by OpenChamber and cannot be changed from a script.' });
    for (const preview of ['<120 bytes>', '{"title":"…']) {
      expect((await check('PATCH /api/session/ses_owned', preview)).effect).toBe('deny');
    }
    for (const [resource, body] of [
      ['PATCH /api/session/ses_owned', { title: 'Updated' }],
      ['PATCH /api/session/ses_owned', { metadata: { openchamber: { parentID: link.parentID, kind: link.kind }, custom: 1 } }],
      ['PATCH /api/session/ses_plain', { metadata: { custom: 1 } }],
      ['POST /api/session', { metadata: { custom: 1 } }],
      ['POST /api/session/ses_plain/fork', {}],
    ]) expect((await check(resource, JSON.stringify(body))).effect).toBe('allow');
  });

  it('declares the report tool with the control tool, direct, and the managed config denies it outside sessions another agent runs', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: true });
    const { openchamber_report: report } = await loadTools(dataDir, 'report-tool');
    expect(report.options).toEqual({ codemode: false });
    const parameters = report.input.properties.parameters.properties;
    expect(Object.keys(parameters)).toEqual(['state', 'summary', 'waitingFor', 'waitingOn', 'minutes', 'question', 'waitOver']);
    expect(parameters.state.enum).toContain('progress');
    expect(managedPermissionRules({ includeControl: true, includeWorkflow: true })).toEqual([
      { action: 'openchamber_workflow_answer', resource: '*', effect: 'deny' },
      { action: 'openchamber_report', resource: '*', effect: 'deny' },
    ]);
    expect(managedPermissionRules({ includeWorkflow: true })).toEqual([{ action: 'openchamber_workflow_answer', resource: '*', effect: 'deny' }]);

    // A subagent inherits the allow rule from its parent but reports to that
    // parent, so the plugin takes the tool out of its requests.
    const allow = [{ action: 'openchamber_report', resource: '*', effect: 'allow' }];
    const sessions = {
      ses_child: { permissions: allow }, ses_sub: { data: { parentID: 'ses_child', permissions: allow } },
      ses_worker: { permissions: allow, metadata: { openchamber: { kind: 'workflow-agent', poolId: 'pool_a', poolFence: 'claim1' } } },
    };
    const hooks = {};
    const before = [];
    await loadTools(dataDir, 'report-tool-gate', hooks, [], [], {
      session: { get: async ({ sessionID }) => sessions[sessionID] },
      tool: { hook: async (name, callback) => { if (name === 'execute.before') before.push(callback); } },
    });
    for (const sessionID of ['ses_child', 'ses_worker']) {
      const event = { sessionID, tool: 'opencode_worktree_remove', input: { directory: '/fixture', force: true } };
      for (const check of before) await check(event);
      expect(event.input).toEqual(sessionID === 'ses_worker' ? {} : { directory: '/fixture', force: true });
    }
    const sees = async (hook, sessionID) => {
      const draft = { sessionID, agent: 'build', messages: [], tools: { openchamber: {}, openchamber_report: {} } };
      await hooks[hook](draft);
      return Object.hasOwn(draft.tools, 'openchamber_report');
    };
    for (const hook of ['context', 'compaction', 'generate']) {
      expect([await sees(hook, 'ses_child'), await sees(hook, 'ses_sub')]).toEqual([true, false]);
      const schema = async (sessionID) => {
        const draft = { sessionID, messages: [], tools: { openchamber_report: report } };
        await hooks[hook](draft);
        return draft.tools.openchamber_report.input.properties.parameters.properties;
      };
      const worker = await schema('ses_worker');
      expect(worker.state.enum).toContain('progress');
      expect(worker.help.required).toEqual(['task', 'reason']);
      expect(await schema('ses_child')).not.toHaveProperty('help');
      expect(worker.tasks.items.properties.followUp.properties.findingId.type).toBe('string');
      expect(worker.tasks.items.properties.title.type).toBe('string');
      expect(worker.tasks.items.properties).not.toHaveProperty('resources');
      expect(worker.artifacts.items.properties.kind.enum).toContain('screenshot');
      expect((await schema('ses_child')).state.enum).toEqual(['done', 'waiting', 'needs-decision', 'failed']);
    }

    await prepareManagedEnv(runtime, { includeControl: false, includeWeb: true });
    expect((await loadTools(dataDir, 'report-tool-off')).openchamber_report).toBeUndefined();
  });

  it.each([false, true])('delivers squad reports once and reuses the worker across tasks, remote=%s', async (remote) => {
    const opencode = createFakeOpenCode();
    const prompts = [];
    const local = createWorkflowAgentSessions({ ...opencode.options, pollMs: 5, fetchImpl(url, init) {
      if (new URL(String(url)).pathname.endsWith('/prompt')) prompts.push(JSON.parse(init.body).text);
      return opencode.options.fetchImpl(url, init);
    } });
    const session = { get: async ({ sessionID }) => ({
      id: sessionID, location: { directory: '/repo' }, metadata: sessionID === 'ses_worker' ? opencode.state.metadata : {},
      permissions: sessionID === 'ses_worker' ? opencode.state.permissions : [],
    }) };
    const client = () => ({ session });
    const { runtime, dataDir } = await createRuntime({ executeAction: (...args) => control.execute(...args) });
    const makeServer = (dir) => createPoolServer(dir, local, { shutdown() {} }, client, async () => ({}), () => {});
    const hub = makeServer(dataDir);
    const node = makeServer(path.join(dataDir, 'node'));
    const control = createOpenChamberControlService({
      poolRuntime: remote ? node : hub, createClient: client, ...opencode.options,
    });
    const machine = { id: 'abcdabcdabcd', agents: true, name: 'test' };
    const caller = { hub: 'hub', hubLabel: 'owner' };
    let delivered = Promise.resolve();
    const deliver = async () => {
      for (const entry of await outbox.list(caller.hub)) {
        await hub.receive(entry, machine);
        await outbox.ack(caller.hub, [entry.id]);
      }
    };
    const outbox = createDispatchOutboxStore({ dataDir, onWrite: () => { delivered = delivered.then(deliver); } });
    const agents = createNodeWorkflowAgents({
      dataDir, sessions: local, poolMailbox: node.mailbox, outbox: () => outbox,
      trackStart: async () => ({ bind() {}, release() {} }),
    });
    if (remote) attachMachineAgentPort({
      candidates: async () => [{ nodeId: machine.id, name: machine.name, directory: `/nodes/${machine.id}/repo` }],
      call: async (_, request) => agents.execute(machineAgentRequestSchema.parse(request), caller),
      drain() {},
    });
    const env = await prepareManagedEnv(runtime, { includeControl: true });
    const hooks = {};
    const tools = await loadTools(dataDir, 'squad-worker', hooks, [], [], { session });
    const app = express();
    runtime.registerRoutes(app, express);
    const listener = await new Promise(resolve => {
      const server = app.listen(0, '127.0.0.1', () => resolve(server));
    });
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', `http://127.0.0.1:${listener.address().port}/api/openchamber/agent-tool`);
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', env.OPENCHAMBER_AGENT_TOOL_TOKEN);
    const send = async (id, parameters) => JSON.parse((await tools.openchamber_report.execute({ parameters }, {
      id, messageID: 'msg_worker', sessionID: 'ses_worker', progress: async () => {},
    })).content);
    const verifyWorker = async squadId => {
      const call = async (action, parameters) => JSON.parse((await tools.openchamber.execute({ action, parameters }, {
        id: action, messageID: 'msg_worker', sessionID: 'ses_worker', progress: async () => {},
      })).content);
      for (const action of ['session.create', 'session.send', 'session.fork', 'lead.team', 'squad.create', 'squad.enqueue', 'squad.answer']) {
        expect((await call(action, {})).error.message).toContain('Squad worker');
      }
      expect(await call('squad.status', { squadId })).toMatchObject({ ok: true });
      for (const action of ['session.create', 'workflow.run', 'render.page', 'schedule.create', 'secret.request']) {
        await expect(control.execute(action, {}, undefined, { contextSessionId: 'ses_worker' })).rejects.toMatchObject({ statusCode: 403 });
      }
      const spoof = await runtime.execute({ tool: 'openchamber', sessionID: 'ses_worker', contextSessionId: 'ses_owner', input: { action: 'session.create' } });
      expect(spoof.error.message).toContain('Squad worker');
      for (const action of ['question', 'subagent', 'opencode_session_create', 'opencode_session_prompt', 'opencode_session_interrupt', 'opencode_session_move', 'opencode_worktree_create']) {
        expect(isActionDenied(opencode.state.permissions, action), action).toBe(true);
      }
      for (const action of ['execute', 'shell', 'edit', 'read', 'webfetch', 'websearch', 'skill', 'linear_search', 'openchamber_web', 'openchamber_actions']) {
        expect(isActionDenied(opencode.state.permissions, action), action).toBe(false);
      }
      for (const action of ['browser.snapshot', 'actions.run', 'knowledge.list', 'terminal.read']) {
        await control.assertWorkerAction(action, { contextSessionId: 'ses_worker' });
      }
      await expect(control.assertWorkerAction('knowledge.show', { contextSessionId: 'ses_worker' })).rejects.toMatchObject({ statusCode: 403 });
      await control.assertWorkerAction('session.create', { contextSessionId: 'ses_owner' });
      const draft = { sessionID: 'ses_worker', messages: [], tools: Object.fromEntries(Object.entries(tools)
        .filter(([name]) => !isActionDenied(opencode.state.permissions, name))) };
      draft.tools.opencode_worktree_remove = {};
      await hooks.context(draft);
      expect(draft.tools).not.toHaveProperty('opencode_worktree_remove');
      expect(draft.tools.openchamber.input.properties.action.enum).toEqual(['squad.status', 'squad.result', 'squad.knowledge', 'squad.message', 'squad.messages']);
      expect(draft.tools.openchamber_report.description).toContain('minutes');
      expect(draft.tools.openchamber_report.input.properties.parameters.properties.minutes.maximum).toBe(1440);
      expect(tools.openchamber.input.properties.action.description).toContain('session.create:');
    };
    try {
      const model = 'fixture/model';
      const { squadId } = await hub.executeAction('squad.create', { squad: {
        goal: 'Check the fix', approvedModels: [model], roles: [{ name: 'execute', model, worker: 'tester',
          target: remote ? { kind: 'node', node: machine.id } : { kind: 'local' } }],
        tasks: [{ key: 'one', brief: 'Test' }],
      } }, 'ses_owner');
      const result = () => hub.executeAction('squad.result', { squadId }, 'ses_owner');
      await vi.waitFor(() => expect(opencode.state.prompts).toBe(1));
      const first = opencode.state.metadata.openchamber.poolFence;
      await verifyWorker(squadId);
      for (const extra of [{ tasks: [{ key: 'lost', brief: 'Lost' }] }, { question: 'Why?' }]) {
        expect(await send('invalid', { state: 'progress', summary: 'Running', ...extra })).toMatchObject({ ok: false });
      }
      expect(await send('a', { state: 'progress', summary: 'Running', knowledge: ['fact'] })).toMatchObject({ ok: true });
      expect((await result()).tasks[0].progress.summary).toBe('Running');
      const done = { state: 'done', summary: 'Passed', evidence: ['12 tests'], knowledge: ['No failures'],
        tasks: [{ key: 'two', brief: 'Review' }], outcome: 'pass' };
      for (let i = 0; i < 2; i++) expect(await send('b', done)).toMatchObject({ ok: true });
      expect((await result()).tasks).toHaveLength(1);
      opencode.reportTurn('The tests passed.');
      await vi.waitFor(() => expect(opencode.state.prompts).toBe(2));
      expect(opencode.state.metadata.openchamber.poolFence).not.toBe(first);
      await verifyWorker(squadId);
      expect(await runtime.execute({ tool: 'openchamber_report', poolFence: first, sessionID: 'ses_worker',
        input: { action: 'report.send', ...done } })).toMatchObject({ ok: false });
      expect(await send('c', { state: 'needs-decision', summary: 'Blocked', question: 'Which branch?' })).toMatchObject({ ok: true });
      opencode.reportTurn('Which branch?', 'needs-decision');
      await vi.waitFor(async () => expect((await result()).tasks).toMatchObject([
        { key: 'one', state: 'done', summary: 'Passed', evidence: ['12 tests'] },
        { key: 'two', state: 'blocked', question: 'Which branch?' },
      ]));
      await hub.executeAction('squad.answer', { squadId, squad: { key: 'two', answer: 'Main' } }, 'ses_owner');
      await vi.waitFor(() => expect(opencode.state.prompts).toBe(3));
      const help = { task: 'Inspect main', reason: 'Need a second opinion' };
      for (let i = 0; i < 2; i++) {
        expect(await send('d', { state: 'needs-decision', summary: 'Found a conflict', help })).toMatchObject({ ok: true });
      }
      opencode.reportTurn('Need help', 'needs-decision');
      await vi.waitFor(async () => expect((await result()).questions).toEqual([
        { key: 'two', question: expect.stringContaining(help.reason) },
      ]));
      if (remote) {
        const answer = (attempt, reason) => hub.executeAction('squad.answer', { squadId,
          squad: { key: 'two', attempt, decision: 'decline', reason } }, 'ses_owner');
        await answer(2, 'Use the existing review');
        await vi.waitFor(() => expect(prompts).toHaveLength(4));
        expect(prompts[3]).toContain('Use the existing review');
        const old = { state: 'needs-decision', summary: 'The review lacks a Windows log' };
        expect(strictV1Report.safeParse({ ...old, help }).success).toBe(false);
        const legacy = strictV1Report.parse({ ...old, question: '[squad-help] Check Windows' });
        for (const extra of [{ question: '[squad-help] ' }, { target: 'verify' }, { tasks: done.tasks }]) {
          expect(await send('invalid-help', strictV1Report.parse({ ...legacy, ...extra }))).toMatchObject({ ok: false });
        }
        expect(await send('legacy', legacy)).toMatchObject({ ok: true });
        opencode.reportTurn('Check Windows', 'needs-decision');
        await vi.waitFor(async () => expect((await result()).questions).toEqual([
          { key: 'two', question: `Help requested for attempt 3: Check Windows\nWhy: ${old.summary}` },
        ]));
        expect(prompts[3]).toContain('[squad-help]');
        await answer(3, 'Read the attached log');
        await vi.waitFor(() => expect(prompts).toHaveLength(5));
        expect(prompts[4]).toContain('Help declined: Read the attached log');
        expect(await send('finish', strictV1Report.parse({ state: 'done', summary: 'Checked', evidence: ['Log'] }))).toMatchObject({ ok: true });
        opencode.reportTurn();
        await vi.waitFor(async () => expect((await result()).state).toBe('done'));
      }
    } finally {
      vi.unstubAllEnvs();
      listener.close();
      attachMachineAgentPort(null);
      agents.close();
      node.shutdown();
      hub.shutdown();
      local.stop();
      for (let last; last !== delivered;) {
        last = delivered;
        await last;
      }
    }
  });

  it('keeps sending a report until the server takes it, as when OpenCode wakes a session before the server listens', async () => {
    const { runtime, dataDir } = await createRuntime();
    const prepared = await prepareManagedEnv(runtime, { includeControl: true });
    const tools = await loadTools(dataDir, 'report-retry');
    const originalFetch = globalThis.fetch;
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', prepared.OPENCHAMBER_AGENT_TOOL_URL);
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', prepared.OPENCHAMBER_AGENT_TOOL_TOKEN);
    let refused = 2;
    const attempts = [];
    globalThis.fetch = async (_endpoint, init) => {
      attempts.push(JSON.parse(init.body).tool);
      if (refused > 0) {
        refused -= 1;
        throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } });
      }
      return new Response(JSON.stringify({ schemaVersion: 1, ok: true, action: 'report.send', data: { accepted: true } }));
    };
    const context = { sessionID: 'ses_1', agent: 'build', messageID: 'msg_1', id: 'call_1', signal: new AbortController().signal, progress: async () => {} };
    try {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const reporting = tools.openchamber_report.execute({ action: 'report.send', parameters: { state: 'done', summary: 'Built' } }, context);
      await vi.advanceTimersByTimeAsync(1_000);
      const reported = await reporting;
      vi.useRealTimers();
      expect(reported.metadata.openchamber.ok).toBe(true);
      expect(attempts).toEqual(['openchamber_report', 'openchamber_report', 'openchamber_report']);
      // Other tools are not repeated: an action that may have run must not run twice.
      refused = 1;
      const listed = await tools.openchamber.execute({ action: 'session.list', parameters: {} }, context);
      expect(JSON.parse(listed.content)).toMatchObject({ ok: false, error: { message: 'fetch failed' } });
    } finally {
      vi.useRealTimers();
      globalThis.fetch = originalFetch;
    }
  });

  it('defaults legacy render calls to render.page and sends explicit list and withdraw actions', async () => {
    const { runtime, dataDir } = await createRuntime();
    const prepared = await prepareManagedEnv(runtime, { includeControl: true, includeRender: true });
    const tools = await loadTools(dataDir, 'single-action');

    // Keep accepting render calls that omit the action or put the page fields in it.
    expect(tools.openchamber_render.input.properties.action).toEqual({ type: 'string', description: expect.stringContaining('render.page: ') });
    expect(tools.openchamber_render.input.required).toEqual([]);
    expect(tools.openchamber.input.properties.action.type).toBe('string');
    expect(tools.openchamber.input.required).toEqual(['action']);

    const sent = [];
    const originalFetch = globalThis.fetch;
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', prepared.OPENCHAMBER_AGENT_TOOL_URL);
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', prepared.OPENCHAMBER_AGENT_TOOL_TOKEN);
    globalThis.fetch = async (_endpoint, init) => {
      sent.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ schemaVersion: 1, ok: true, action: sent.at(-1).input.action, data: {} }));
    };
    const context = { sessionID: 'ses_1', agent: 'build', messageID: 'msg_1', id: 'call_1', signal: new AbortController().signal, progress: async () => {} };

    try {
      // The shape a model produced: title inside a JSON action, html beside it.
      await tools.openchamber_render.execute({ action: '{"action": "render.page", "title": "Commits"}', html: '<p>a</p>' }, context);
      // A revived field never replaces one the call carried itself.
      await tools.openchamber_render.execute({ action: '{"parameters": {"title": "Stuffed"}}', parameters: { html: '<p>b</p>', title: 'Real' } }, context);
      // No action at all still shows a page.
      await tools.openchamber_render.execute({ parameters: { html: '<p>c</p>', title: 'Bare' } }, context);
      const nestedAction = await tools.openchamber_render.execute({ parameters: { action: 'render.page', html: '<p>d</p>' } }, context);
      expect(JSON.parse(nestedAction.content)).toMatchObject({ ok: true, action: 'render.page' });
      await tools.openchamber_render.execute({ action: 'render.list' }, context);
      const withdrawn = await tools.openchamber_render.execute({
        action: 'withdraw', parameters: { pageId: 'earlier_call', reason: 'Settled in chat' },
      }, context);
      expect(JSON.parse(withdrawn.content)).toMatchObject({ ok: true, action: 'render.withdraw' });
      // The action named inside a JSON action counts, bare or in full.
      await tools.openchamber_render.execute({ action: '{"action": "render.withdraw", "pageId": "a", "reason": "Done"}' }, context);
      await tools.openchamber_render.execute({ action: '{"parameters": {"action": "list"}}' }, context);
      // An unknown name still shows a page.
      await tools.openchamber_render.execute({ action: 'show', html: '<p>e</p>' }, context);
    } finally {
      globalThis.fetch = originalFetch;
    }

    expect(sent[0].input).toEqual({ action: 'render.page', html: '<p>a</p>', title: 'Commits' });
    expect(sent[1].input).toEqual({ action: 'render.page', html: '<p>b</p>', title: 'Real' });
    expect(sent[2].input).toEqual({ action: 'render.page', html: '<p>c</p>', title: 'Bare' });
    expect(sent[3].input).toEqual({ action: 'render.page', html: '<p>d</p>' });
    expect(sent[4].input).toEqual({ action: 'render.list' });
    expect(sent[5].input).toEqual({ action: 'render.withdraw', pageId: 'earlier_call', reason: 'Settled in chat' });
    expect(sent[6].input).toEqual({ action: 'render.withdraw', pageId: 'a', reason: 'Done' });
    expect(sent[7].input).toEqual({ action: 'render.list' });
    expect(sent[8].input).toEqual({ action: 'render.page', html: '<p>e</p>' });
  });

  it('normalizes the two string boolean spellings a model sends, and nothing else', async () => {
    const { runtime, dataDir } = await createRuntime();
    const prepared = await prepareManagedEnv(runtime, { includeKnowledge: true });
    const tools = await loadTools(dataDir, 'boolean-strings');

    const sent = [];
    const originalFetch = globalThis.fetch;
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', prepared.OPENCHAMBER_AGENT_TOOL_URL);
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', prepared.OPENCHAMBER_AGENT_TOOL_TOKEN);
    globalThis.fetch = async (_endpoint, init) => {
      sent.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ schemaVersion: 1, ok: true, action: 'session.list', data: {} }));
    };
    const context = { sessionID: 'ses_1', agent: 'build', messageID: 'msg_1', id: 'call_1', progress: async () => {} };

    try {
      const call = (tool, input) => tools[tool].execute(input, context);
      // Real booleans travel unchanged in both shapes.
      await call('openchamber', { action: 'session.list', parameters: { withStatus: true } });
      await call('openchamber', { action: 'session.list', parameters: { withStatus: false } });
      await call('openchamber', { action: 'session.list', withStatus: true });
      await call('openchamber', { action: 'session.list', withStatus: false });
      // Exactly the stringified "true"/"false" spellings are normalized.
      await call('openchamber', { action: 'session.list', parameters: { withStatus: 'true' } });
      await call('openchamber', { action: 'session.list', parameters: { withStatus: 'false' } });
      await call('openchamber', { action: 'session.list', withStatus: 'true' });
      await call('openchamber', { action: 'session.list', withStatus: 'false' });
      // The field names come from the calling tool's own schema, so other
      // tools' booleans normalize there too, not only `completed`.
      await call('openchamber_web', { action: 'browser.type', parameters: { selector: '#q', value: 'x', submit: 'true' } });
      await call('openchamber_knowledge', { action: 'knowledge.save', parameters: { kind: 'todo', id: 't1', completed: 'false' } });
      // Every other spelling or value keeps its identity for the strict check.
      for (const value of ['TRUE', 'False', 'yes', '1', 1, 0, null]) {
        await call('openchamber', { action: 'session.list', parameters: { withStatus: value } });
      }
      // A boolean another tool declares is not a field of this tool, so it is
      // left alone here.
      await call('openchamber_web', { action: 'browser.type', parameters: { selector: '#q', value: 'x', withStatus: 'true' } });
    } finally {
      globalThis.fetch = originalFetch;
    }

    expect(sent.slice(0, 8).map(({ input }) => input.withStatus)).toEqual([true, false, true, false, true, false, true, false]);
    expect(sent[8].input.submit).toBe(true);
    expect(sent[9].input.completed).toBe(false);
    expect(sent.slice(10, 17).map(({ input }) => input.withStatus)).toEqual(['TRUE', 'False', 'yes', '1', 1, 0, null]);
    expect(sent[17].input.withStatus).toBe('true');
  });

  it('omits a tool the user turned off', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: false, includeWeb: true, includeMemory: false });
    const tool = await loadTools(dataDir, 'web');

    expect(Object.keys(tool)).toEqual(['openchamber_web']);
  });

  it('exposes memory as its own tool carrying only its own inputs', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: true, includeWeb: false, includeMemory: true });
    const tool = await loadTools(dataDir, 'memory');

    expect(Object.keys(tool)).toEqual(['openchamber', 'openchamber_report', 'openchamber_memory']);
    expect(Object.keys(tool.openchamber_memory.input.properties.parameters.properties).sort())
      .toEqual(['body', 'memoryId', 'scope', 'title', 'type']);
    // Memory inputs must not leak into the control tool's schema, which the
    // model pays for on every unrelated call.
    expect(Object.keys(tool.openchamber.input.properties.parameters.properties)).not.toContain('memoryId');
  });

  it('omits memory entirely when the user turns it off', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: true, includeWeb: false, includeMemory: false });
    const tool = await loadTools(dataDir, 'nomemory');

    expect(Object.keys(tool)).toEqual(['openchamber', 'openchamber_report']);
  });

  it('injects the plugin when memory is the only tool left on', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: false, includeWeb: false, includeMemory: true });
    const tool = await loadTools(dataDir, 'onlymemory');

    expect(Object.keys(tool)).toEqual(['openchamber_memory']);
  });

  it('exposes notify as its own tool only when switched on', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: true, includeWeb: false, includeMemory: false, includeNotify: true });
    const tool = await loadTools(dataDir, 'notify');

    expect(Object.keys(tool)).toEqual(['openchamber', 'openchamber_report', 'openchamber_notify']);
    expect(Object.keys(tool.openchamber_notify.input.properties.parameters.properties).sort())
      .toEqual(['body', 'showWhenFocused', 'title']);
    expect(Object.keys(tool.openchamber.input.properties.parameters.properties)).not.toContain('showWhenFocused');

    const { runtime: plain, dataDir: plainDir } = await createRuntime();
    await prepareManagedEnv(plain, { includeControl: true, includeWeb: false, includeMemory: false });
    expect(Object.keys(await loadTools(plainDir, 'nonotify'))).toEqual(['openchamber', 'openchamber_report']);
  });

  it('exposes image generation directly on a host without nested cards', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: true, includeWeb: false, includeMemory: false, includeImage: true });
    const tool = await loadTools(dataDir, 'image');

    expect(Object.keys(tool)).toEqual(['openchamber', 'openchamber_report', 'openchamber_image']);
    expect(Object.keys(tool.openchamber_image.input.properties.parameters.properties).sort())
      .toEqual(['aspect', 'count', 'images', 'path', 'prompt', 'resolution']);
    expect(tool.openchamber_image.options).toEqual({ codemode: false });
    expect(tool.openchamber_image.description.length).toBeLessThanOrEqual(2048);
  });

  it('exposes usage as its own tool behind Code Mode, only when switched on', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: false, includeWeb: false, includeMemory: false, includeUsage: true });
    const namespaces = [];
    const tool = await loadTools(dataDir, 'usage', {}, [], namespaces);

    expect(Object.keys(tool)).toEqual(['openchamber_usage']);
    expect(Object.keys(tool.openchamber_usage.input.properties.parameters.properties).sort()).toEqual(['providerId', 'target']);
    expect(tool.openchamber_usage.options).toEqual({ codemode: true });
    // Its catalog line names when to read it, so agents do not check limits before every task.
    expect(namespaces).toEqual([expect.objectContaining({ name: 'openchamber_usage', description: expect.stringContaining('when the user asks about limits') })]);
    expect(tool.openchamber_usage.description.length).toBeLessThanOrEqual(2048);

    await runtime.materializePlugin({ includeControl: true, includeWeb: false, includeMemory: false });
    expect(await loadTools(dataDir, 'usage-off')).not.toHaveProperty('openchamber_usage');
  });

  it('runs usage.read from the usage tool, bare read included', async () => {
    const { runtime, executeAction } = await createRuntime();
    const result = await runtime.execute({ tool: 'openchamber_usage', input: { action: 'read', providerId: 'claude' }, sessionID: 'ses_a' });

    expect(result).toMatchObject({ ok: true, action: 'usage.read' });
    expect(executeAction).toHaveBeenCalledWith('usage.read', expect.objectContaining({ providerId: 'claude' }), undefined, expect.anything());
    expect((await runtime.execute({ tool: 'openchamber', input: { action: 'usage.read' }, sessionID: 'ses_a' })).ok).toBe(false);
  });

  it('exposes the terminal panel as its own read-only tool only when switched on', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: false, includeWeb: false, includeMemory: false, includeTerminal: true });
    const namespaces = [];
    const tool = await loadTools(dataDir, 'terminal', {}, [], namespaces);

    expect(Object.keys(tool)).toEqual(['openchamber_terminal']);
    expect(Object.keys(tool.openchamber_terminal.input.properties.parameters.properties).sort())
      .toEqual(['directory', 'maxBytes', 'terminalId']);
    expect(tool.openchamber_terminal.options).toEqual({ codemode: true });
    // Its catalog line names when to read it, so agents do not read a panel on every task.
    expect(namespaces).toEqual([expect.objectContaining({ name: 'openchamber_terminal', description: expect.stringContaining('the answer is in a terminal') })]);
    expect(tool.openchamber_terminal.description.length).toBeLessThanOrEqual(2048);

    await runtime.materializePlugin({ includeControl: true, includeWeb: false, includeMemory: false });
    expect(await loadTools(dataDir, 'terminal-off')).not.toHaveProperty('openchamber_terminal');
  });

  it('runs terminal.list from the terminal tool, bare list included, and not from the control tool', async () => {
    const { runtime, executeAction } = await createRuntime();
    const result = await runtime.execute({ tool: 'openchamber_terminal', input: { action: 'list' }, sessionID: 'ses_a' });

    expect(result).toMatchObject({ ok: true, action: 'terminal.list' });
    expect(executeAction).toHaveBeenCalledWith('terminal.list', expect.anything(), undefined, expect.anything());
    expect((await runtime.execute({ tool: 'openchamber', input: { action: 'terminal.list' }, sessionID: 'ses_a' })).ok).toBe(false);
  });

  it('exposes project actions as their own tool only when switched on, owned by the session OpenCode reported', async () => {
    const created = [];
    const closed = [];
    const terminals = {
      listTerminals: () => created.map((sessionId) => ({ sessionId, cwd: '/repo', status: 'running', createdAt: 1, mode: 'command', purpose: { type: 'project-action', actionId: 'dev', executionId: sessionId, agentSessionId: 'ses_real' } })),
      readTerminal: () => null,
      createSession: async ({ sessionId }, agentSessionId) => { created.push(sessionId); expect(agentSessionId).toBe('ses_real'); return sessionId; },
      closeTerminal: async (sessionId) => { closed.push(sessionId); return true; },
    };
    const releaseAnswerWaits = vi.fn();
    const { runtime, dataDir, executeAction } = await createRuntime({
      releaseAnswerWaits,
      projectActions: {
        readSettings: async () => ({ agentActionsToolEnabled: true, projects: [{ id: 'proj', path: '/repo' }] }),
        getTerminalRuntime: () => terminals,
        projectPathFor: async () => '/repo',
        readProjectSetup: async () => ({ projectActions: [{ id: 'dev', name: 'Dev', command: 'bun run dev', icon: null }], trust: { trusted: true } }),
      },
    });
    await prepareManagedEnv(runtime, { includeControl: false, includeWeb: false, includeMemory: false, includeActions: true });
    const namespaces = [];
    const tool = await loadTools(dataDir, 'actions', {}, [], namespaces);

    expect(Object.keys(tool)).toEqual(['openchamber_actions']);
    expect(Object.keys(tool.openchamber_actions.input.properties.parameters.properties).sort()).toEqual(['maxBytes', 'name']);
    expect(tool.openchamber_actions.options).toEqual({ codemode: true });
    expect(namespaces).toEqual([expect.objectContaining({ name: 'openchamber_actions' })]);
    expect(tool.openchamber_actions.description.length).toBeLessThanOrEqual(2048);

    // A run belongs to the session OpenCode named, never to one the payload claims.
    const result = await runtime.execute({ tool: 'openchamber_actions', input: { action: 'run', name: 'dev' }, sessionID: 'ses_real', contextSessionId: 'ses_spoof', contextDirectory: '/repo' });
    expect(result).toMatchObject({ ok: true, action: 'actions.run', data: { started: true } });
    expect(executeAction).not.toHaveBeenCalled();
    expect(await runtime.hasProjectActions('/repo')).toBe(true);

    // The session's end stops its runs; idle and errors release waits as before.
    runtime.processSessionEvent({ type: 'session.archived', properties: { sessionID: 'ses_real' } });
    await vi.waitFor(() => expect(closed).toEqual(created));
    runtime.processSessionEvent({ type: 'session.error', properties: { sessionID: 'ses_real' } });
    expect(releaseAnswerWaits).toHaveBeenCalledWith('ses_real');

    await runtime.materializePlugin({ includeControl: true, includeWeb: false, includeMemory: false });
    expect(await loadTools(dataDir, 'actions-off')).not.toHaveProperty('openchamber_actions');
  });

  it('declares share on render only while sharing is available', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: false, includeWeb: false, includeMemory: false, includeRender: true, includeShare: true });
    const shared = await loadTools(dataDir, 'render-share');
    const parameters = shared.openchamber_render.input.properties.parameters.properties;
    expect(Object.keys(parameters).sort()).toEqual(['answerLater', 'awaitAnswer', 'html', 'pageId', 'reason', 'share', 'title', 'ui']);
    expect(parameters.share.required).toEqual(['recipients']);
    expect(shared.openchamber_render.description).toContain("report each recipient's status");
    expect(shared.openchamber_render.description.length).toBeLessThanOrEqual(2048);

    await prepareManagedEnv(runtime, { includeControl: false, includeWeb: false, includeMemory: false, includeRender: true, includeShare: false });
    const plain = await loadTools(dataDir, 'render-no-share');
    expect(Object.keys(plain.openchamber_render.input.properties.parameters.properties)).not.toContain('share');
    expect(JSON.stringify(plain.openchamber_render)).not.toMatch(/\bshar(e|ing)\b/i);
  });

  it('gathers share fields written beside the page into share', async () => {
    const { runtime, dataDir } = await createRuntime();
    const prepared = await prepareManagedEnv(runtime, { includeControl: false, includeWeb: false, includeMemory: false, includeRender: true, includeShare: true });
    const tool = await loadTools(dataDir, 'render-share-flat');
    expect(tool.openchamber_render.input.properties.parameters.additionalProperties).toBe(true);

    const sent = [];
    const originalFetch = globalThis.fetch;
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', prepared.OPENCHAMBER_AGENT_TOOL_URL);
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', prepared.OPENCHAMBER_AGENT_TOOL_TOKEN);
    globalThis.fetch = async (_endpoint, init) => {
      sent.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ schemaVersion: 1, ok: true, action: 'render.page', data: {} }));
    };
    const context = { sessionID: 'ses_1', agent: 'build', messageID: 'msg_1', id: 'call_1', progress: async () => {} };
    try {
      // The shape a model produced in a live run: action "share", recipients beside ui.
      await tool.openchamber_render.execute({ action: 'share', parameters: { recipients: ['bee@example.com'], expectAnswer: true, ui: 'root = Text("Day?")' } }, context);
      await tool.openchamber_render.execute({ action: 'render.page', parameters: { ui: 'root = Text("x")', share: { recipients: ['a@example.com'] } } }, context);
    } finally {
      globalThis.fetch = originalFetch;
    }
    expect(sent[0].input).toEqual({ action: 'render.page', ui: 'root = Text("Day?")', share: { recipients: ['bee@example.com'], expectAnswer: true } });
    expect(sent[1].input.share).toEqual({ recipients: ['a@example.com'] });
  });

  it('exposes render as its own tool with page and withdrawal parameters', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: true, includeWeb: false, includeMemory: false, includeRender: true });
    const tool = await loadTools(dataDir, 'render');

    expect(Object.keys(tool)).toEqual(['openchamber', 'openchamber_report', 'openchamber_render']);
    expect(Object.keys(tool.openchamber_render.input.properties.parameters.properties).sort()).toEqual(['answerLater', 'awaitAnswer', 'html', 'pageId', 'reason', 'title', 'ui']);
    expect(tool.openchamber_render.input.properties.parameters.properties.answerLater.type).toBe('boolean');
    // It names the clients that cannot answer such a page, and where the question must be.
    const later = tool.openchamber_render.input.properties.parameters.properties.answerLater.description;
    expect(later).not.toContain('every device');
    expect(later).toContain('VS Code');
    expect(later).toContain('isolated space');
    // Ask in text there: awaitAnswer is not shown to work in either place.
    expect(later).toContain('there, ask in text.');
    expect(later).not.toContain('use awaitAnswer');
    expect(later).toContain('not with a script');
    const awaitDescription = tool.openchamber_render.input.properties.parameters.properties.awaitAnswer.description;
    expect(awaitDescription).toContain('In an ownWork session, awaitAnswer and answerLater are refused.');
    expect(awaitDescription).toContain('Ask your parent agent in plain text in a needs-decision report');
    expect(awaitDescription).toContain('With result delivery active, the report can wake the parent');
    expect(awaitDescription).not.toMatch(/nobody answers/i);
    expect(Object.keys(tool.openchamber.input.properties.parameters.properties)).not.toContain('html');
    // How to write the page rides on its input, which no client cuts short.
    expect(tool.openchamber_render.input.properties.parameters.properties.html.description).toContain('--chart-1');
    expect(tool.openchamber_render.input.properties.parameters.properties.html.description)
      .toContain('do not build paths from directory and filename fragments');
    expect(tool.openchamber_render.input.properties.parameters.properties.html.description)
      .toContain("image.src = images[key]");
    expect(tool.openchamber_render.description).toContain('add no outer card, border or banner title');
  });

  it('exposes secret directly on a host without nested cards', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: false, includeWeb: false, includeMemory: false, includeSecret: true });
    const hooks = {};
    const tools = await loadTools(dataDir, 'secret', hooks);

    expect(Object.keys(tools)).toEqual(['openchamber_secret']);
    expect(Object.keys(tools.openchamber_secret.input.properties.parameters.properties).sort())
      .toEqual(['args', 'inputs', 'label', 'placeholder', 'program', 'reason', 'saved', 'timeoutMs']);
    expect(tools.openchamber_secret.options).toEqual({ codemode: false });
    expect(tools.openchamber_secret.description.length).toBeLessThanOrEqual(2048);
    // A chat message ends the wait, like a page's.
    expect(hooks.prompt).toBeInstanceOf(Function);
  });

  it('asks the shell permission for a secret.run command line before the call reaches OpenChamber', async () => {
    const { runtime, dataDir } = await createRuntime();
    const prepared = await prepareManagedEnv(runtime, { includeControl: false, includeWeb: false, includeMemory: false, includeSecret: true });
    const asserted = [];
    let refuse = false;
    const permission = { assert: async (input) => { asserted.push(input); if (refuse) throw new Error('The user rejected permission'); } };
    const tools = await loadTools(dataDir, 'secret-run', {}, [], [], { permission });
    const sent = [];
    const originalFetch = globalThis.fetch;
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', prepared.OPENCHAMBER_AGENT_TOOL_URL);
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', prepared.OPENCHAMBER_AGENT_TOOL_TOKEN);
    const result = { schemaVersion: 1, ok: true, action: 'secret.run', data: { answer: { status: 'ran', outcome: 'exited', exitCode: 0 } } };
    globalThis.fetch = async (_endpoint, init) => {
      sent.push(JSON.parse(init.body));
      return new Response(JSON.stringify(result));
    };
    const context = { sessionID: 'ses_1', agent: 'build', messageID: 'msg_1', id: 'call_1', progress: async () => {} };
    const input = { action: 'run', program: 'wrangler', args: ['deploy', 'my worker'], reason: 'Deploy', inputs: [{ env: 'TOKEN', label: 'Token' }] };

    try {
      const answer = await tools.openchamber_secret.execute({ ...input, label: '' }, context);
      expect(asserted).toEqual([expect.objectContaining({
        sessionID: 'ses_1', agent: 'build', action: 'shell', resources: ["wrangler deploy 'my worker'"], save: ['wrangler *'],
        source: { type: 'tool', messageID: 'msg_1', id: 'call_1' },
      })]);
      expect(sent).toEqual([expect.objectContaining({ tool: 'openchamber_secret', input: expect.objectContaining({ action: 'secret.run' }) })]);
      expect(JSON.parse(answer.content)).toEqual(result);
      expect(answer.metadata.openchamber.answer).toEqual({ status: 'ran', outcome: 'exited', exitCode: 0 });

      // A refused command never reaches OpenChamber, and the refusal propagates.
      refuse = true;
      await expect(tools.openchamber_secret.execute(input, context)).rejects.toThrow('rejected');
      expect(sent).toHaveLength(1);

      // A malformed call asks nothing.
      const malformed = await tools.openchamber_secret.execute({ ...input, args: 'deploy' }, context);
      expect(JSON.parse(malformed.content)).toMatchObject({ ok: false, error: { kind: 'usage' } });
      const misspelled = await tools.openchamber_secret.execute({ ...input, inputs: [{ ...input.inputs[0], placehoder: 'typo' }] }, context);
      expect(JSON.parse(misspelled.content)).toMatchObject({
        ok: false, error: { kind: 'usage', message: 'inputs[0] has no field "placehoder". Expected fields: env, label, placeholder?.' },
      });
      expect(asserted).toHaveLength(2);
      expect(sent).toHaveLength(1);

      // A padded action is the same action, so it asks the same permission before it reaches OpenChamber.
      refuse = false;
      await tools.openchamber_secret.execute({ ...input, action: ' run ' }, context);
      expect(asserted).toHaveLength(3);
      expect(sent).toHaveLength(2);
      expect(sent[1].input.action).toBe('secret.run');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('offers secret.list and answers it without a card, so a message in the chat does not cut it short', async () => {
    const { runtime, dataDir } = await createRuntime();
    const prepared = await prepareManagedEnv(runtime, { includeControl: false, includeWeb: false, includeMemory: false, includeSecret: true });
    const hooks = {};
    const tools = await loadTools(dataDir, 'secret-list', hooks, [], [], { permission: { assert: async () => {} } });
    const saved = { fetch: globalThis.fetch, url: process.env.OPENCHAMBER_AGENT_TOOL_URL, token: process.env.OPENCHAMBER_AGENT_TOOL_TOKEN };
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', prepared.OPENCHAMBER_AGENT_TOOL_URL);
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', prepared.OPENCHAMBER_AGENT_TOOL_TOKEN);
    const result = { schemaVersion: 1, ok: true, action: 'secret.list', data: { project: ['DEPLOY_TOKEN'], global: [] } };
    // The user writes in the chat while the call is out; a call that waits on a card would end with reason "chat".
    globalThis.fetch = (_endpoint, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
      void Promise.resolve(hooks.prompt({ sessionID: 'ses_1', messageID: 'msg_now', delivery: 'steer' })).then(() => resolve(new Response(JSON.stringify(result))));
    });
    try {
      expect(tools.openchamber_secret.input.properties.action.enum).toContain('secret.list');
      for (const action of ['list', ' secret.list ']) {
        const answer = await tools.openchamber_secret.execute({ action }, { sessionID: 'ses_1', agent: 'build', messageID: 'msg_1', id: 'call_1', signal: new AbortController().signal, progress: async () => {} });
        expect(JSON.parse(answer.content)).toEqual(result);
      }
    } finally {
      globalThis.fetch = saved.fetch;
      if (saved.url === undefined) delete process.env.OPENCHAMBER_AGENT_TOOL_URL;
      else process.env.OPENCHAMBER_AGENT_TOOL_URL = saved.url;
      if (saved.token === undefined) delete process.env.OPENCHAMBER_AGENT_TOOL_TOKEN;
      else process.env.OPENCHAMBER_AGENT_TOOL_TOKEN = saved.token;
    }
  });

  it('lets a script list saved secret names while every use of one still needs a card', async () => {
    const { runtime, dataDir } = await createRuntime();
    const env = await prepareManagedEnv(runtime, { includeControl: false, includeWeb: false, includeMemory: false, includeSecret: true });
    const { openchamber_secret: secret } = await loadTools(dataDir, 'secret-script', {}, [], [], { permission: { assert: async () => {} } });
    const context = { codemode: true, sessionID: 'ses_owner', signal: new AbortController().signal, progress: async () => {} };
    const listed = { schemaVersion: 1, ok: true, action: 'secret.list', data: { project: ['DEPLOY_TOKEN'], global: [] } };
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', env.OPENCHAMBER_AGENT_TOOL_URL);
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', env.OPENCHAMBER_AGENT_TOOL_TOKEN);
    vi.stubGlobal('fetch', async () => Response.json(listed));
    try {
      for (const action of ['secret.list', 'list']) {
        expect(JSON.parse((await secret.execute({ action }, context)).content)).toEqual(listed);
      }
      for (const action of ['secret.run', 'secret.request', 'secret.forget']) {
        await expect(secret.execute({ action }, context)).rejects.toThrow('visible chat card');
      }
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it('throws a refused lead.brief or lead.digest inside a script, and answers a direct call and other actions as before', async () => {
    const { runtime, dataDir } = await createRuntime();
    const prepared = await prepareManagedEnv(runtime, { includeWeb: false, includeMemory: false });
    const tools = await loadTools(dataDir, 'lead-refusal');
    const saved = { fetch: globalThis.fetch, url: process.env.OPENCHAMBER_AGENT_TOOL_URL, token: process.env.OPENCHAMBER_AGENT_TOOL_TOKEN };
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', prepared.OPENCHAMBER_AGENT_TOOL_URL);
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', prepared.OPENCHAMBER_AGENT_TOOL_TOKEN);
    let answer;
    globalThis.fetch = async () => {
      if (answer instanceof Error) throw answer;
      return new Response(JSON.stringify(answer));
    };
    const call = (action, codemode) => tools.openchamber.execute({ action }, { sessionID: 'ses_1', agent: 'build', messageID: 'msg_1', id: 'call_1', codemode, progress: async () => {} });
    const refused = (action) => ({ schemaVersion: 1, ok: false, action, error: { message: 'Nothing was saved.', kind: 'usage' } });
    try {
      for (const action of ['lead.brief', 'lead.digest']) {
        answer = refused(action);
        await expect(call(action, true)).rejects.toThrow(`${action} was refused: Nothing was saved.`);
        expect(JSON.parse((await call(action, undefined)).content)).toEqual(answer);
        answer = { schemaVersion: 1, ok: true, action, data: { saved: true } };
        expect(JSON.parse((await call(action, true)).content)).toEqual(answer);
        answer = new Error('connection refused');
        await expect(call(action, true)).rejects.toThrow('connection refused');
      }
      answer = refused('session.link');
      await expect(call('session.link', true)).rejects.toThrow('Nothing was saved');
    } finally {
      globalThis.fetch = saved.fetch;
      if (saved.url === undefined) delete process.env.OPENCHAMBER_AGENT_TOOL_URL;
      else process.env.OPENCHAMBER_AGENT_TOOL_URL = saved.url;
      if (saved.token === undefined) delete process.env.OPENCHAMBER_AGENT_TOOL_TOKEN;
      else process.env.OPENCHAMBER_AGENT_TOOL_TOKEN = saved.token;
    }
  });

  it.each([
    ['secret.request', { action: 'request', label: 'Token', reason: 'Deploy' }],
    ['secret.run', { action: 'run', program: 'wrangler', args: ['deploy'], reason: 'Deploy', inputs: [{ env: 'TOKEN', label: 'Token' }] }],
    ['secret.forget', { action: 'forget', saved: 'true' }],
  ])('keeps a %s card waiting through an agent or queued prompt, and ends it for the user', async (action, input) => {
    const { runtime, dataDir } = await createRuntime();
    const prepared = await prepareManagedEnv(runtime, { includeControl: false, includeWeb: false, includeMemory: false, includeSecret: true });
    // OpenCode's event stream, fed by the test.
    const pushed = [];
    let wake = () => {};
    const emit = (type, data) => new Promise((resolve) => {
      pushed.push({ event: { type, data: { sessionID: 'ses_1', ...data } }, resolve });
      wake();
    });
    const event = {
      subscribe: async function* ({ types }) {
        for (;;) {
          while (pushed.length > 0) {
            const next = pushed.shift();
            if (types.includes(next.event.type)) yield next.event;
            // The consumer asks for the next event after handling this one.
            next.resolve();
          }
          await new Promise((resolve) => { wake = resolve; });
        }
      },
    };
    const hooks = {};
    const tools = await loadTools(dataDir, `secret-wait-${action}`, hooks, [], [], { permission: { assert: async () => {} }, event });
    const releases = [];
    const requests = new Map();
    const originalFetch = globalThis.fetch;
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', prepared.OPENCHAMBER_AGENT_TOOL_URL);
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', prepared.OPENCHAMBER_AGENT_TOOL_TOKEN);
    // The card waits until the test answers it or the call's signal ends the wait.
    globalThis.fetch = (_endpoint, init) => new Promise((resolve, reject) => {
      releases.push(() => resolve(new Response(JSON.stringify({ schemaVersion: 1, ok: true, action, data: { answer: { answered: true } } }))));
      init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
      const request = requests.get(JSON.parse(init.body).callID);
      request.signal = init.signal;
      request.resolve();
    });
    // A call's answer once it returns; `pending` while it waits.
    const pending = Symbol('pending');
    const call = (id, sessionID = 'ses_1') => {
      const box = { answer: pending };
      const request = Promise.withResolvers();
      requests.set(id, request);
      box.ready = request.promise;
      box.request = request;
      box.result = tools.openchamber_secret.execute(input, { sessionID, agent: 'build', messageID: 'msg_1', id, signal: new AbortController().signal, progress: async () => {} })
        .then((result) => { box.answer = JSON.parse(result.content).data.answer; return box.answer; });
      return box;
    };
    const agent = { openchamber: { promptedBy: { sessionID: 'ses_helper' } } };

    try {
      const answered = call('call_1');
      await answered.ready;
      await hooks.prompt({ sessionID: 'ses_1', messageID: 'msg_a', delivery: 'steer', metadata: agent });
      await hooks.prompt({ sessionID: 'ses_1', messageID: 'msg_s', delivery: 'steer', metadata: { schedule: { id: 'sch_1' } } });
      await hooks.prompt({ sessionID: 'ses_1', messageID: 'msg_q', delivery: 'queue' });
      expect(answered.request.signal.aborted).toBe(false);
      expect(answered.answer).toBe(pending);
      releases[0]();
      expect(await answered.result).toEqual({ answered: true });

      // Moving a queued prompt to steer runs no prompt hook: the inbox event ends the wait, for the user's prompt only.
      const promoted = call('call_2');
      await promoted.ready;
      await hooks.prompt({ sessionID: 'ses_1', messageID: 'msg_user', delivery: 'queue' });
      await hooks.prompt({ sessionID: 'ses_1', messageID: 'msg_agent', delivery: 'queue', metadata: agent });
      await emit('session.inbox.delivery.changed', { inboxID: 'msg_agent', delivery: 'steer' });
      await emit('session.inbox.delivery.changed', { inboxID: 'msg_user', delivery: 'queue' });
      expect(promoted.request.signal.aborted).toBe(false);
      expect(promoted.answer).toBe(pending);
      await emit('session.inbox.delivery.changed', { inboxID: 'msg_user', delivery: 'steer' });
      expect(await promoted.result).toEqual({ answered: false, reason: 'chat' });

      const closed = call('call_3');
      await closed.ready;
      await hooks.prompt({ sessionID: 'ses_1', messageID: 'msg_now', delivery: 'steer' });
      expect(await closed.result).toEqual({ answered: false, reason: 'chat' });

      // A steer the user sent before the card, moved to the queue and back once it waits, ends it too.
      await hooks.prompt({ sessionID: 'ses_1', messageID: 'msg_early', delivery: 'steer' });
      await emit('session.inbox.delivery.changed', { inboxID: 'msg_early', delivery: 'queue' });
      const late = call('call_4');
      await late.ready;
      await emit('session.inbox.delivery.changed', { inboxID: 'msg_early', delivery: 'steer' });
      expect(await late.result).toEqual({ answered: false, reason: 'chat' });

      // A delivered prompt is forgotten, so a later event for its id ends nothing.
      await hooks.prompt({ sessionID: 'ses_1', messageID: 'msg_done', delivery: 'queue' });
      await emit('session.inbox.delivered', { inboxID: 'msg_done' });
      const delivered = call('call_5');
      await delivered.ready;
      await emit('session.inbox.delivery.changed', { inboxID: 'msg_done', delivery: 'steer' });
      expect(delivered.request.signal.aborted).toBe(false);
      expect(delivered.answer).toBe(pending);
      releases.at(-1)();
      expect(await delivered.result).toEqual({ answered: true });

      // A deleted session's prompts are forgotten, another session's are kept.
      await hooks.prompt({ sessionID: 'ses_1', messageID: 'msg_gone', delivery: 'queue' });
      await hooks.prompt({ sessionID: 'ses_2', messageID: 'msg_kept', delivery: 'queue' });
      await emit('session.deleted', { sessionID: 'ses_1' });
      const forgotten = call('call_6');
      const kept = call('call_7', 'ses_2');
      await Promise.all([forgotten.ready, kept.ready]);
      await emit('session.inbox.delivery.changed', { inboxID: 'msg_gone', delivery: 'steer' });
      await emit('session.inbox.delivery.changed', { sessionID: 'ses_2', inboxID: 'msg_kept', delivery: 'steer' });
      expect(await kept.result).toEqual({ answered: false, reason: 'chat' });
      expect(forgotten.request.signal.aborted).toBe(false);
      expect(forgotten.answer).toBe(pending);
      releases.at(-2)();
      expect(await forgotten.result).toEqual({ answered: true });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('lets only the secret tool start a secret.run, and in the session OpenCode reported', async () => {
    const { runtime, executeAction } = await createRuntime();
    await runtime.execute({ tool: 'openchamber_secret', input: { action: 'run' }, sessionID: 'ses_a', contextSessionId: 'ses_other', callID: 'call_1' });
    expect(executeAction).toHaveBeenLastCalledWith('secret.run', expect.anything(), undefined, expect.objectContaining({ secretRunAuthorized: true, contextSessionId: 'ses_a' }));
    await runtime.execute({ input: { action: 'secret.run' }, sessionID: 'ses_a' });
    expect(executeAction.mock.lastCall[3].secretRunAuthorized).toBeUndefined();
  });

  it('takes away the OpenCode tools the control tool replaces, and only while it is on', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: true, includeWeb: false, includeMemory: false });
    const removed = [];
    await loadTools(dataDir, 'replaced', {}, removed);
    expect(removed).toEqual(['opencode_worktree_create', 'opencode_models']);

    await runtime.materializePlugin({ includeControl: false, includeWeb: true });
    const kept = [];
    await loadTools(dataDir, 'replaced-off', {}, kept);
    expect(kept).toEqual([]);
  });

  it('exposes scheduled tasks as their own tool, out of the control tool', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: true, includeSchedule: true, includeWeb: false, includeMemory: false });
    const tools = await loadTools(dataDir, 'schedule');

    expect(Object.keys(tools)).toEqual(['openchamber', 'openchamber_report', 'openchamber_schedule']);
    const scheduleActions = tools.openchamber_schedule.input.properties.action.enum;
    expect(scheduleActions).toEqual(['schedule.list', 'schedule.create', 'schedule.update', 'schedule.run', 'schedule.delete', 'schedule.toggle', 'list', 'create', 'update', 'run', 'delete', 'toggle']);
    expect(tools.openchamber.input.properties.action.description).not.toMatch(/; schedule\.\w+:/);
    const scheduleParameters = tools.openchamber_schedule.input.properties.parameters.properties;
    expect(Object.keys(scheduleParameters)).toEqual(expect.arrayContaining(['taskId', 'daily', 'cron', 'prompt', 'model', 'projectId']));
    for (const field of ['taskId', 'daily', 'cron', 'disabled', 'targetSessionId', 'permissionAutoAccept']) {
      expect(tools.openchamber.input.properties.parameters.properties).not.toHaveProperty(field);
    }
    expect(scheduleParameters.disabled.type).toBe('boolean');
    expect(scheduleParameters.permissionAutoAccept.type).toBe('boolean');
    for (const field of ['runInWorktree', 'baseBranch', 'cleanupWorktree']) {
      expect(scheduleParameters).toHaveProperty(field);
      expect(tools.openchamber.input.properties.parameters.properties).not.toHaveProperty(field);
    }
    expect(scheduleParameters.runInWorktree.type).toBe('boolean');
    expect(scheduleParameters.cleanupWorktree.type).toBe('boolean');
    expect(scheduleParameters.baseBranch.type).toBe('string');
    // A new session without an agent takes the configured default, which can be
    // plan, so a dispatched or scheduled worker that edits files is told to pass build.
    for (const parameters of [tools.openchamber.input.properties.parameters.properties, scheduleParameters]) {
      expect(parameters.agent.description).toContain('which can be plan; pass build for a task that edits files');
      expect(parameters.agent.description).not.toContain('Default: build');
    }

    await runtime.materializePlugin({ includeControl: true, includeSchedule: false });
    expect(await loadTools(dataDir, 'schedule-disabled')).not.toHaveProperty('openchamber_schedule');
  });

  it('runs a schedule action from the schedule tool and no longer from the control tool', async () => {
    const { runtime, executeAction } = await createRuntime();
    const listed = await runtime.execute({ tool: 'openchamber_schedule', input: { action: 'list' }, sessionID: 'ses_a' });
    expect(listed.ok).toBe(true);
    expect(executeAction).toHaveBeenCalledWith('schedule.list', expect.anything(), undefined, expect.anything());
    const refused = await runtime.execute({ tool: 'openchamber', input: { action: 'schedule.list' }, sessionID: 'ses_a' });
    expect(refused.ok).toBe(false);
  });

  it('keeps every tool description within the length Claude Code passes on whole', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, {
      includeSchedule: true,
      includeKnowledge: true,
      includeNotify: true,
      includeRender: true,
      includeWorkflow: true,
      includeImage: true,
      includeUsage: true,
    });
    const tools = await loadTools(dataDir, 'description-length');

    expect(Object.keys(tools).sort()).toEqual([
      'openchamber',
      'openchamber_image',
      'openchamber_knowledge',
      'openchamber_memory',
      'openchamber_notify',
      'openchamber_render',
      'openchamber_report',
      'openchamber_schedule',
      'openchamber_usage',
      'openchamber_web',
      'openchamber_workflow',
      'openchamber_workflow_answer',
    ]);
    for (const tool of Object.values(tools)) {
      // Claude Code before 2.1.296 cuts an MCP tool description at 2048
      // characters, and OpenCode's Claude Agent provider cuts at 2048 itself.
      expect(tool.description.length).toBeLessThanOrEqual(2048);
    }
  });

  it('returns the answer a page waited for, or ends the wait when the user writes in the chat', async () => {
    const pageWaits = createPageWaitSignals();
    const service = createOpenChamberControlService({ sessionService: { resolveDirectory: async () => '/repo' }, onPageWaitChange: pageWaits.onPageWaitChange });
    const { runtime, dataDir } = await createRuntime({
      resolveSessionDirectory: async () => '/repo',
      executeAction: (...args) => service.execute(...args),
    });
    const prepared = await prepareManagedEnv(runtime, { includeControl: false, includeWeb: false, includeMemory: false, includeRender: true });
    const hooks = {};
    const tools = await loadTools(dataDir, 'render-answer', hooks);
    const app = express();
    runtime.registerRoutes(app, express);
    const server = await new Promise((resolve) => {
      const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', `http://127.0.0.1:${server.address().port}/api/openchamber/agent-tool`);
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', prepared.OPENCHAMBER_AGENT_TOOL_TOKEN);
    const ask = (id, awaitAnswer = true, signal = new AbortController().signal) => tools.openchamber_render.execute(
      { action: 'render.page', parameters: { html: '<p>Pick</p>', title: 'Pick a layout', awaitAnswer } },
      { sessionID: 'ses_caller', id, signal, progress: async () => {} },
    );
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      const answered = ask('call_1');
      await vi.waitFor(() => service.answerPage({ sessionId: 'ses_caller', callId: 'call_1', summary: 'Layout B', data: { layout: 'b' } }));
      const result = await answered;
      expect(JSON.parse(result.content)).toMatchObject({ ok: true, data: { answer: { answered: true, summary: 'Layout B', data: { layout: 'b' } } } });
      expect(result.metadata.openchamber).toMatchObject({ ok: true, answer: { answered: true, summary: 'Layout B', data: { layout: 'b' } } });
      // Bun would otherwise end the waiting request after about six minutes;
      // a page that only shows keeps the default.
      expect(fetchSpy.mock.lastCall?.[1]).toMatchObject({ timeout: false });
      await ask('call_shown', false);
      expect(fetchSpy.mock.lastCall?.[1]).not.toHaveProperty('timeout');

      const closed = ask('call_2');
      await pageWaits.ready('call_2');
      await hooks.prompt({ sessionID: 'ses_other' });
      await hooks.prompt({ sessionID: 'ses_caller' });
      const closedResult = await closed;
      expect(JSON.parse(closedResult.content)).toMatchObject({ ok: true, data: { answer: { answered: false, reason: 'chat' } } });
      expect(closedResult.metadata.openchamber).toMatchObject({ ok: true, answer: { answered: false, reason: 'chat' } });
      // The server let go of the page too, so a late answer finds nothing.
      await vi.waitFor(() => expect(() => service.answerPage({ sessionId: 'ses_caller', callId: 'call_2', summary: 'B' }))
        .toThrow(expect.objectContaining({ statusCode: 404 })));

      // The user's Stop (OpenCode 2.3.0 aborts the signal the tool read) ends
      // the call as stopped; an ok:false envelope would read as a finished
      // call, and the chat would drop the page.
      const stop = new AbortController();
      const stopped = ask('call_3', true, stop.signal);
      await pageWaits.ready('call_3');
      stop.abort();
      await expect(stopped).rejects.toThrow();
    } finally {
      fetchSpy.mockRestore();
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  it('answers a waiting call before its result is there, and tells the agent to stop when the connection is lost', async () => {
    const service = createOpenChamberControlService({ sessionService: { resolveDirectory: async () => '/repo' } });
    const { runtime, dataDir } = await createRuntime({
      keepAliveMs: 100,
      resolveSessionDirectory: async () => '/repo',
      executeAction: (...args) => service.execute(...args),
    });
    const prepared = await prepareManagedEnv(runtime, { includeControl: false, includeWeb: false, includeMemory: false, includeRender: true });
    const tools = await loadTools(dataDir, 'render-keep-alive');
    const app = express();
    app.use(compression({ threshold: 1024 }));
    runtime.registerRoutes(app, express);
    const server = await new Promise((resolve) => {
      const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', `http://127.0.0.1:${server.address().port}/api/openchamber/agent-tool`);
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', prepared.OPENCHAMBER_AGENT_TOOL_TOKEN);
    const ask = (id) => tools.openchamber_render.execute(
      { action: 'render.page', parameters: { html: '<p>Pick</p>', title: 'Pick a layout', awaitAnswer: true } },
      { sessionID: 'ses_caller', id, signal: new AbortController().signal, progress: async () => {} },
    );
    // The plugin reads the body itself, so a copy of each response shows what reached it while it waits.
    const realFetch = globalThis.fetch;
    const bodies = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (...args) => {
      const response = await realFetch(...args);
      const body = { encoding: response.headers.get('content-encoding'), text: '' };
      bodies.push(body);
      void (async () => {
        const decoder = new TextDecoder();
        for await (const chunk of response.clone().body) body.text += decoder.decode(chunk);
      })().catch(() => {});
      return response;
    });
    try {
      const answered = ask('call_1');
      // Node's fetch ends a request after five minutes without headers, or without a body chunk after them.
      await vi.waitFor(() => expect(bodies[0]?.text.length).toBeGreaterThan(1), { timeout: 4000 });
      expect(bodies[0]).toMatchObject({ encoding: null, text: expect.stringMatching(/^ +$/) });
      service.answerPage({ sessionId: 'ses_caller', callId: 'call_1', summary: 'Layout B' });
      const result = await answered;
      expect(result.content.startsWith('{')).toBe(true);
      expect(JSON.parse(result.content)).toMatchObject({ ok: true, data: { answer: { answered: true, summary: 'Layout B' } } });

      const lost = ask('call_2');
      await vi.waitFor(() => expect(bodies[1]?.text).toMatch(/^ +$/), { timeout: 4000 });
      server.closeAllConnections();
      const lostResult = JSON.parse((await lost).content);
      expect(lostResult).toMatchObject({ ok: false, error: { kind: 'runtime' } });
      expect(lostResult.error.message).toContain('end your turn');
    } finally {
      fetchSpy.mockRestore();
      vi.unstubAllEnvs();
      server.closeAllConnections();
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  it('keeps a page waiting through a prompt an agent sent or one queued for after the turn', async () => {
    const pageWaits = createPageWaitSignals();
    const service = createOpenChamberControlService({ sessionService: { resolveDirectory: async () => '/repo' }, onPageWaitChange: pageWaits.onPageWaitChange });
    const { runtime, dataDir } = await createRuntime({
      resolveSessionDirectory: async () => '/repo',
      executeAction: (...args) => service.execute(...args),
    });
    const prepared = await prepareManagedEnv(runtime, { includeControl: false, includeWeb: false, includeMemory: false, includeRender: true });
    const hooks = {};
    const tools = await loadTools(dataDir, 'render-agent-prompt', hooks);
    const app = express();
    runtime.registerRoutes(app, express);
    const server = await new Promise((resolve) => {
      const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', `http://127.0.0.1:${server.address().port}/api/openchamber/agent-tool`);
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', prepared.OPENCHAMBER_AGENT_TOOL_TOKEN);
    const ask = (id) => tools.openchamber_render.execute(
      { action: 'render.page', parameters: { html: '<p>Pick</p>', title: 'Pick a layout', awaitAnswer: true } },
      { sessionID: 'ses_caller', id, signal: new AbortController().signal, progress: async () => {} },
    );
    try {
      const waiting = ask('call_1');
      await pageWaits.ready('call_1');
      // session.send records the sending session; its id may be any non-empty handle.
      await hooks.prompt({ sessionID: 'ses_caller', delivery: 'steer', metadata: { openchamber: { promptedBy: { sessionID: 'ses_helper', title: 'Build helper' } } } });
      await hooks.prompt({ sessionID: 'ses_caller', delivery: 'steer', metadata: { openchamber: { promptedBy: { sessionID: 'remote-host/opencode/session:ses_x' } } } });
      // OpenCode's own scheduler (experimental.schedules) steers its runs in with this marker.
      await hooks.prompt({ sessionID: 'ses_caller', delivery: 'steer', metadata: { schedule: { id: 'sch_1', run: 1, dueAt: 1, late: false } } });
      // The user's queued prompt is delivered after the turn, so it cannot follow the result.
      await hooks.prompt({ sessionID: 'ses_caller', messageID: 'msg_queued', delivery: 'queue' });
      service.answerPage({ sessionId: 'ses_caller', callId: 'call_1', summary: 'Layout B' });
      expect(JSON.parse((await waiting).content)).toMatchObject({ data: { answer: { answered: true, summary: 'Layout B' } } });

      // An empty sender names nobody, so the prompt counts as the user's.
      const closed = ask('call_2');
      await pageWaits.ready('call_2');
      await hooks.prompt({ sessionID: 'ses_caller', delivery: 'steer', metadata: { openchamber: { promptedBy: { sessionID: ' ' } } } });
      expect(JSON.parse((await closed).content)).toMatchObject({ data: { answer: { answered: false, reason: 'chat' } } });

      // A plain string is not the record session.send writes, so it counts as the user's too.
      const plain = ask('call_3');
      await pageWaits.ready('call_3');
      await hooks.prompt({ sessionID: 'ses_caller', delivery: 'steer', metadata: { openchamber: { promptedBy: 'remote-host/opencode/session:ses_x' } } });
      expect(JSON.parse((await plain).content)).toMatchObject({ data: { answer: { answered: false, reason: 'chat' } } });
    } finally {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  it('only moves the four card tools into Code Mode when the host publishes nested calls', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: true, includeRender: true, includeSecret: true, includeWorkflow: true, includeImage: true });
    const key = Symbol.for('openchamber.codemode.cards');
    const previous = globalThis[key];
    try {
      globalThis[key] = true;
      const namespaces = [];
      const tools = await loadTools(dataDir, 'cards', {}, [], namespaces);
      for (const name of ['openchamber_render', 'openchamber_image', 'openchamber_secret', 'openchamber_workflow']) {
        expect(tools[name].options.codemode).toBe(true);
        expect(namespaces.some((item) => item.name === name)).toBe(true);
        await expect(tools[name].execute({ openchamberChatCard: true }, { codemode: true })).rejects.toThrow('visible chat card');
      }
      expect(tools.openchamber_workflow_answer.options.codemode).toBe(false);
      expect(tools.openchamber_report.options.codemode).toBe(false);
      // A script can list saved names without a card, so the catalog says to look there before asking.
      expect(namespaces.find((item) => item.name === 'openchamber_secret').description).toMatch(/secret\.list.*before/i);
    } finally {
      if (previous === undefined) delete globalThis[key];
      else globalThis[key] = previous;
    }
  });

  it('lets a script wait read workflows as its session while changes still need a card', async () => {
    const { runtime, dataDir } = await createRuntime({
      executeAction: async (action, input, directory, options) => ({ session: options.contextSessionId }),
    });
    const env = await prepareManagedEnv(runtime, { includeWorkflow: true });
    const { openchamber_workflow: workflow } = await loadTools(dataDir, 'workflow-wait');
    const context = { codemode: true, sessionID: 'ses_owner', progress: async () => {} };
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', env.OPENCHAMBER_AGENT_TOOL_URL);
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', env.OPENCHAMBER_AGENT_TOOL_TOKEN);
    vi.stubGlobal('fetch', async (_url, init) => Response.json(await runtime.execute(JSON.parse(init.body))));
    try {
      for (const action of ['workflow.status', 'workflow.result', 'workflow.list', 'workflow.check', 'status']) {
        const result = await workflow.execute({ action }, context);
        expect(JSON.parse(result.content)).toMatchObject({ ok: true, data: { session: 'ses_owner' } });
      }
      for (const action of ['workflow.run', 'run', 'workflow.advance', 'workflow.stop', 'workflow.resume', 'workflow.save']) {
        await expect(workflow.execute({ action }, context)).rejects.toThrow('visible chat card');
      }
      const result = await workflow.execute({ action: 'workflow.run' }, { ...context, openchamberChatCard: true });
      expect(JSON.parse(result.content).ok).toBe(true);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it('keeps render direct on a host without nested cards', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeControl: true, includeSchedule: true, includeWeb: true, includeMemory: true, includeKnowledge: true, includeNotify: true, includeRender: true });
    const namespaces = [];
    const { openchamber_render: render, openchamber_report: report, ...behindExecute } = await loadTools(dataDir, 'codemode', {}, [], namespaces);
    const names = ['openchamber', 'openchamber_knowledge', 'openchamber_memory', 'openchamber_notify', 'openchamber_schedule', 'openchamber_web'];
    expect(Object.keys(behindExecute).sort()).toEqual(names);
    for (const tool of Object.values(behindExecute)) {
      expect(tool.options).toEqual({ codemode: true });
    }
    expect(render.options).toEqual({ codemode: false });
    expect(report.options).toEqual({ codemode: false });
    // Names stay as they are; each tool gets a namespace of its own name, so
    // its catalog row says what it is even when the catalog lists none of it.
    expect(namespaces.map((namespace) => namespace.name).sort()).toEqual(names);
    expect(namespaces.find((namespace) => namespace.name === 'openchamber_web').description).toContain('browser panel');

    // A tool switched off takes its namespace along.
    await prepareManagedEnv(runtime, { includeControl: true, includeWeb: false, includeMemory: false, includeRender: true });
    const fewer = [];
    await loadTools(dataDir, 'fewer', {}, [], fewer);
    expect(fewer.map((namespace) => namespace.name)).toEqual(['openchamber']);
  });

  it('refuses to inject a plugin with no tools in it', async () => {
    const { runtime } = await createRuntime();
    let failed = false;
    try {
      await prepareManagedEnv(runtime, { includeControl: false, includeWeb: false, includeMemory: false });
    } catch {
      failed = true;
    }
    expect(failed).toBe(true);
  });

  it('lists bare action names in the schema and runs them under their full name', async () => {
    const { runtime, dataDir } = await createRuntime();
    await prepareManagedEnv(runtime, { includeMemory: true });
    const { openchamber_memory: memory } = await loadTools(dataDir, 'bare-action');
    expect(memory.input.properties.action.enum).toEqual(expect.arrayContaining(['memory.list', 'list']));

    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', 'http://127.0.0.1:1/agent-tool');
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', 'token');
    const fetch = vi.fn(async () => Response.json({ schemaVersion: 1, ok: true, action: 'memory.list' }));
    vi.stubGlobal('fetch', fetch);
    try {
      const answer = await memory.execute({ action: 'list' }, { sessionID: 'ses_1', messageID: 'msg_1', id: 'call_1', progress: async () => {} });
      expect(JSON.parse(fetch.mock.calls[0][1].body).input).toEqual({ action: 'memory.list' });
      expect(answer.metadata.openchamber).toMatchObject({ action: 'memory.list', ok: true });
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it('accepts the bare action a tool name already qualifies', async () => {
    // Observed: the model called `read` on openchamber_memory, having taken the
    // tool's own name for the namespace.
    const executeAction = vi.fn(async () => ({ memory: {} }));
    const { runtime } = await createRuntime({ executeAction });

    const result = await runtime.execute({
      input: { action: 'read', title: 'Uses bun' },
      contextDirectory: '/work/project',
      sessionID: 'ses_1',
      contextSessionId: 'ses_other',
      tool: 'openchamber_memory',
    });

    expect(result.ok).toBe(true);
    expect(result.action).toBe('memory.read');
    expect(executeAction).toHaveBeenCalledWith(
      'memory.read',
      { action: 'memory.read', title: 'Uses bun' },
      '/work/project',
      { contextSessionId: 'ses_1' },
    );
  });

  it.each([
    ['session.send', { sessionId: 'ses_2', prompt: 'x', wait: true }, 'returnResult'],
    ['session.create', { prompt: 'x', timeout: 30 }, 'returnResult'],
    ['session.fork', { sessionId: 'ses_2', prompt: 'x', lastAssistant: true }, 'returnResult'],
    ['session.messages', { sessionId: 'ses_2', wait: true }, 'does not wait'],
  ])('answers an agent asking %s to wait with what replaced it', async (action, input, hint) => {
    const { runtime, executeAction } = await createRuntime();
    const result = await runtime.execute({ input: { action, ...input }, sessionID: 'ses_1', tool: 'openchamber' });

    expect(result).toEqual(expect.objectContaining({ ok: false, action, error: expect.objectContaining({ kind: 'usage' }) }));
    expect(result.error.message).toContain(hint);
    expect(executeAction).not.toHaveBeenCalled();
  });

  it.each([
    ['session.create', 'openchamber', { prompt: 'x', goal: 'true' }, 'goal'],
    ['session.list', 'openchamber', { withStatus: 'true' }, 'withStatus'],
    ['browser.type', 'openchamber_web', { selector: '#q', value: 'x', submit: 'yes' }, 'submit'],
    ['knowledge.save', 'openchamber_knowledge', { kind: 'todo', id: 't1', completed: 'false' }, 'completed'],
    ['notify.send', 'openchamber_notify', { title: 't', showWhenFocused: 1 }, 'showWhenFocused'],
    ['secret.forget', 'openchamber_secret', { saved: 'yes' }, 'saved'],
  ])('refuses a %s whose boolean %s field is not a boolean', async (action, tool, input, field) => {
    const { runtime, executeAction } = await createRuntime();
    const result = await runtime.execute({ input: { action, ...input }, sessionID: 'ses_1', tool });

    expect(result).toEqual(expect.objectContaining({ ok: false, action, error: { message: `${field} must be a boolean`, kind: 'usage' } }));
    expect(executeAction).not.toHaveBeenCalled();
  });

  it('passes returnResult through with the calling session', async () => {
    const { runtime, executeAction } = await createRuntime();
    await runtime.execute({ input: { action: 'session.create', prompt: 'x', returnResult: true }, sessionID: 'ses_1', tool: 'openchamber' });

    expect(executeAction).toHaveBeenCalledWith(
      'session.create',
      { action: 'session.create', prompt: 'x', returnResult: true },
      undefined,
      { contextSessionId: 'ses_1' },
    );
  });

  it('tells an unresolvable action what the calling tool can do', async () => {
    const { runtime } = await createRuntime();

    const result = await runtime.execute({
      input: { action: 'get' },
      tool: 'openchamber_memory',
    });

    expect(result.ok).toBe(false);
    expect(result.error.message).toContain('memory.read');
    expect(result.error.message).not.toContain('browser.open');
  });

  it('uses the calling session for memory mutations even when another context was supplied', async () => {
    const executeAction = vi.fn(async () => ({}));
    const { runtime } = await createRuntime({ executeAction });
    const input = { action: 'delete', scope: 'global', memoryId: 'mem-1' };
    await runtime.execute({ tool: 'openchamber_memory', input, sessionID: 'ses_dream', contextSessionId: 'ses_other' });
    expect(executeAction).toHaveBeenCalledWith('memory.delete', { ...input, action: 'memory.delete' }, undefined, { contextSessionId: 'ses_dream' });
  });

  it('does not let one tool reach another tool\'s actions', async () => {
    const executeAction = vi.fn(async () => ({}));
    const { runtime } = await createRuntime({ executeAction });

    const result = await runtime.execute({
      input: { action: 'open', url: 'https://example.test' },
      tool: 'openchamber_memory',
    });

    expect(result.ok).toBe(false);
    expect(executeAction).not.toHaveBeenCalled();
  });

  it('executes actions through the shared control service', async () => {
    const executeAction = vi.fn(async () => ({ projects: [] }));
    const { runtime } = await createRuntime({ executeAction });
    const result = await runtime.execute({
      input: { action: 'projects.list' },
      contextDirectory: '/work/project',
    });

    expect(result).toEqual({
      schemaVersion: 1,
      ok: true,
      action: 'projects.list',
      data: { projects: [] },
    });
    expect(executeAction).toHaveBeenCalledWith('projects.list', { action: 'projects.list' }, '/work/project', {});
  });

  it('resolves the directory from the session id the plugin sends', async () => {
    const executeAction = vi.fn(async () => ({}));
    const resolveSessionDirectory = vi.fn(async () => '/work/other-worktree');
    const { runtime } = await createRuntime({ executeAction, resolveSessionDirectory });

    await runtime.execute({ input: { action: 'session.messages', sessionId: 'ses_1' }, sessionID: 'ses_1' });

    expect(resolveSessionDirectory).toHaveBeenCalledWith('ses_1');
    // The calling session also scopes the action (browser pages are per session).
    expect(executeAction).toHaveBeenCalledWith(
      'session.messages',
      { action: 'session.messages', sessionId: 'ses_1' },
      '/work/other-worktree',
      { contextSessionId: 'ses_1' },
    );
  });

  it('runs without a directory when the session cannot be resolved', async () => {
    const executeAction = vi.fn(async () => ({}));
    const { runtime } = await createRuntime({
      executeAction,
      resolveSessionDirectory: vi.fn(async () => { throw new Error('unavailable'); }),
    });

    await runtime.execute({ input: { action: 'projects.list' }, sessionID: 'ses_1' });

    expect(executeAction).toHaveBeenCalledWith('projects.list', { action: 'projects.list' }, undefined, { contextSessionId: 'ses_1' });
  });

  it('keeps service failures as structured tool results', async () => {
    const error = Object.assign(new Error('Task not found'), { statusCode: 404 });
    const { runtime } = await createRuntime({ executeAction: vi.fn(async () => { throw error; }) });

    await expect(runtime.execute({
      input: { action: 'schedule.run', taskId: 'missing' },
      contextDirectory: '/work/project',
    })).resolves.toEqual(expect.objectContaining({
      schemaVersion: 1,
      ok: false,
      action: 'schedule.run',
      error: { message: 'Task not found', kind: 'usage' },
    }));
  });

  it('forwards cancellation to the shared control service', async () => {
    const executeAction = vi.fn(async (_action, _input, _directory, options) => {
      await new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(Object.assign(new Error('OpenChamber action was cancelled'), { statusCode: 499 })), { once: true });
      });
    });
    const { runtime } = await createRuntime({ executeAction });
    const controller = new AbortController();
    const pending = runtime.execute({ input: { action: 'projects.list' } }, { signal: controller.signal });

    controller.abort();

    await expect(pending).resolves.toEqual(expect.objectContaining({
      ok: false,
      action: 'projects.list',
      error: { message: 'OpenChamber action was cancelled', kind: 'runtime' },
    }));
    expect(executeAction).toHaveBeenCalledWith('projects.list', { action: 'projects.list' }, undefined, { signal: controller.signal });
  });

  it('aborts the actions a session still has running when its turn is cancelled', async () => {
    // Safety net beside the plugin's forwarded abort signal: the server also
    // ends the action itself when the event stream reports the cancel.
    const executeAction = vi.fn(async (_action, _input, _directory, options) => {
      await new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(Object.assign(new Error('OpenChamber action was cancelled'), { statusCode: 499 })), { once: true });
      });
    });
    const { runtime } = await createRuntime({ executeAction });
    const env = await prepareManagedEnv(runtime);
    const app = express();
    runtime.registerRoutes(app, express);

    // supertest only sends when awaited; `.then` starts both requests now.
    const pending = request(app)
      .post('/api/openchamber/agent-tool')
      .set('authorization', `Bearer ${env.OPENCHAMBER_AGENT_TOOL_TOKEN}`)
      .send({ input: { action: 'projects.list' }, sessionID: 'ses_cancel' })
      .then((response) => response);
    const other = request(app)
      .post('/api/openchamber/agent-tool')
      .set('authorization', `Bearer ${env.OPENCHAMBER_AGENT_TOOL_TOKEN}`)
      .send({ input: { action: 'projects.list' }, sessionID: 'ses_other' })
      .then((response) => response);
    // Let both requests reach the service before cancelling one session.
    await vi.waitFor(() => expect(executeAction).toHaveBeenCalledTimes(2));

    expect(runtime.abortSession('ses_cancel')).toBe(1);
    const response = await pending;
    expect(response.body).toEqual(expect.objectContaining({ ok: false, error: expect.objectContaining({ message: 'OpenChamber action was cancelled' }) }));

    // The other session's action is untouched until it is told otherwise.
    expect(runtime.abortSession('ses_other')).toBe(1);
    await other;
  });

  it('requires the per-child token on the loopback route', async () => {
    const { runtime } = await createRuntime();
    const env = await prepareManagedEnv(runtime);
    const app = express();
    runtime.registerRoutes(app, express);

    await request(app)
      .post('/api/openchamber/agent-tool')
      .send({ input: { action: 'projects.list' } })
      .expect(401);

    const response = await request(app)
      .post('/api/openchamber/agent-tool')
      .set('authorization', `Bearer ${env.OPENCHAMBER_AGENT_TOOL_TOKEN}`)
      .send({ input: { action: 'projects.list' } })
      .expect(200);
    expect(response.body).toEqual(expect.objectContaining({ ok: true, action: 'projects.list' }));
  });

  it.each([
    ['0.0.0.0', 'http://127.0.0.1:3901/api/openchamber/agent-tool'],
    ['::', 'http://127.0.0.1:3901/api/openchamber/agent-tool'],
    [null, 'http://127.0.0.1:3901/api/openchamber/agent-tool'],
    ['127.0.0.1', 'http://127.0.0.1:3901/api/openchamber/agent-tool'],
    ['100.100.0.3', 'http://100.100.0.3:3901/api/openchamber/agent-tool'],
    ['fd7a:115c::3', 'http://[fd7a:115c::3]:3901/api/openchamber/agent-tool'],
  ])('points the callback at where a listener bound to %s answers', async (boundAddress, expectedUrl) => {
    const { runtime } = await createRuntime({ getActiveHost: () => boundAddress });
    const env = await prepareManagedEnv(runtime);
    expect(env.OPENCHAMBER_AGENT_TOOL_URL).toBe(expectedUrl);
  });

  it.each([
    ['100.100.0.3', '100.100.0.3', 200],
    ['100.100.0.3', '::ffff:100.100.0.3', 200],
    ['100.100.0.3', '100.100.0.7', 401],
    ['fd7a:115c::3', 'fd7a:115c::3', 200],
    ['fd7a:115c::3', 'fd7a:115c::7', 401],
    ['0.0.0.0', '192.168.1.20', 401],
    ['0.0.0.0', '0.0.0.0', 401],
    [null, '192.168.1.20', 401],
  ])('bound to %s, answers a token-bearing caller from %s with %i', async (boundAddress, remoteAddress, status) => {
    const { runtime } = await createRuntime({ getActiveHost: () => boundAddress });
    const env = await prepareManagedEnv(runtime);
    const app = express();
    app.use((req, _res, next) => {
      Object.defineProperty(req.socket, 'remoteAddress', { value: remoteAddress, configurable: true });
      next();
    });
    runtime.registerRoutes(app, express);

    await request(app)
      .post('/api/openchamber/agent-tool')
      .set('authorization', `Bearer ${env.OPENCHAMBER_AGENT_TOOL_TOKEN}`)
      .send({ input: { action: 'projects.list' } })
      .expect(status);
  });

  it.each([
    ['http://100.100.0.3:3901/api/openchamber/agent-tool', 'localhost,127.0.0.1', 'localhost,127.0.0.1,100.100.0.3'],
    ['http://[fd7a:115c::3]:3901/api/openchamber/agent-tool', undefined, 'fd7a:115c::3'],
    ['http://100.100.0.3:3901/api/openchamber/agent-tool', '100.100.0.3', '100.100.0.3'],
    ['not a url', 'localhost', 'localhost'],
  ])('keeps the callback %s away from an environment proxy', async (callbackUrl, existing, expected) => {
    const { runtime, dataDir } = await createRuntime();
    const { OPENCHAMBER_AGENT_TOOL_TOKEN: token } = await prepareManagedEnv(runtime);
    const keys = ['OPENCHAMBER_AGENT_TOOL_URL', 'OPENCHAMBER_AGENT_TOOL_TOKEN', 'NO_PROXY', 'no_proxy'];
    const previous = keys.map((key) => process.env[key]);
    try {
      vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', callbackUrl);
      vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', token);
      for (const key of ['NO_PROXY', 'no_proxy']) {
        if (existing === undefined) delete process.env[key];
        else process.env[key] = existing;
      }
      await loadTools(dataDir, 'proxy');

      expect(process.env.NO_PROXY).toBe(expected);
      expect(process.env.no_proxy).toBe(expected);
    } finally {
      keys.forEach((key, index) => {
        if (previous[index] === undefined) delete process.env[key];
        else process.env[key] = previous[index];
      });
    }
  });

  it('executes through the materialized plugin and authenticated callback', async () => {
    let activePort = null;
    const { runtime, dataDir, executeAction } = await createRuntime({ getActivePort: () => activePort });
    const app = express();
    runtime.registerRoutes(app, express);
    const server = await new Promise((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    activePort = server.address().port;

    const previousUrl = process.env.OPENCHAMBER_AGENT_TOOL_URL;
    const previousToken = process.env.OPENCHAMBER_AGENT_TOOL_TOKEN;
    try {
      const env = await prepareManagedEnv(runtime);
      vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', env.OPENCHAMBER_AGENT_TOOL_URL);
      vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', env.OPENCHAMBER_AGENT_TOOL_TOKEN);
      const tool = await loadTools(dataDir, 'callback');
      const progress = vi.fn(async () => {});

      const result = await tool.openchamber.execute(
        { action: 'projects.list', parameters: {} },
        { sessionID: 'ses_1', agent: 'build', messageID: 'msg_1', id: 'call_1', progress },
      );

      // No output schema is declared, so the envelope has to travel as content.
      expect(result.output).toBeUndefined();
      expect(JSON.parse(result.content)).toEqual({
        schemaVersion: 1,
        ok: true,
        action: 'projects.list',
        data: { projects: [] },
      });
      expect(result.metadata.openchamber.description).toBe('List session destinations');
      expect(progress).toHaveBeenCalledWith(expect.objectContaining({
        openchamber: expect.objectContaining({ description: 'List session destinations' }),
      }));
      const created = await tool.openchamber.execute(
        { action: 'session.create', parameters: { projectId: 'openchamber:chats', prompt: 'Plan the week' } },
        { sessionID: 'ses_1', agent: 'build', messageID: 'msg_1', id: 'call_2', progress },
      );
      expect(JSON.parse(created.content).ok).toBe(true);
      expect(executeAction).toHaveBeenLastCalledWith(
        'session.create',
        expect.objectContaining({ projectId: 'openchamber:chats', prompt: 'Plan the week' }),
        undefined,
        expect.objectContaining({ contextSessionId: 'ses_1' }),
      );
      const call = (input) => tool.openchamber.execute(input, { sessionID: 'ses_1', progress, codemode: true });
      await call(decodeInput(tool.openchamber, { action: 'status', sessionId: 'ses_child' }));
      expect(executeAction).toHaveBeenLastCalledWith('session.status', expect.objectContaining({ sessionId: 'ses_child' }), undefined, expect.anything());
      await call(decodeInput(tool.openchamber, { action: 'send', parameters: { sessionId: 'ses_child', prompt: 'Next', answerNow: true } }));
      expect(executeAction).toHaveBeenLastCalledWith('session.send', expect.objectContaining({ answerNow: true }), undefined, expect.anything());
      const oldDigest = { news: ['A change'], suggestions: ['Check on phones'] };
      const close = { tracks: [{ id: 'release', close: true }], suggestions: ['Check on phones'] };
      const calls = executeAction.mock.calls.length;
      await expect(call(decodeInput(tool.openchamber, { action: 'lead.digest', parameters: close }))).rejects.toThrow(/tracks.*lead.board.*Nothing was saved/);
      expect(executeAction).toHaveBeenCalledTimes(calls);
      await expect(call({ action: 'lead.digest', parameters: oldDigest })).rejects.toThrow(/news.*Overview.*Nothing was saved/);
      const question = { title: 'Format', about: 'The report in Chat can show the build number and color.', question: 'Include the build?', options: [{ label: 'Both', recommended: true }, 'Color'] };
      await call({ action: 'lead.digest', questions: [question] });
      expect(executeAction).toHaveBeenLastCalledWith('lead.digest', expect.objectContaining({ questions: [expect.objectContaining({ recommended: 'Both' })] }), undefined, expect.anything());
      await call({ action: 'session.list', own: true });
      expect(executeAction).toHaveBeenLastCalledWith('session.list', expect.objectContaining({ mine: true }), undefined, expect.anything());
      for (const action of ['session.create', 'session.send', 'session.fork']) {
        const parameters = { prompt: 'Check', ...(action === 'session.create'
          ? { ownWork: true } : { sessionId: 'ses_worker', returnResult: true }) };
        expect(JSON.parse((await call({ action, parameters })).content).ok).toBe(true);
        expect(executeAction).toHaveBeenLastCalledWith(action, expect.objectContaining(parameters), undefined,
          expect.objectContaining({ contextSessionId: 'ses_1' }));
      }
      executeAction.mockClear();
      for (const [input, field, expected] of [
        [{ action: 'session.list', parameters: { limit: 1, notAThing: false } }, 'notAThing', 'limit'],
        [{ action: 'session.list', worktree: 'other-action' }, 'worktree', 'limit'],
        [{ action: 'session.list', parameters: { wait: true } }, 'wait', 'returnResult'],
      ]) {
        await expect(call(input)).rejects.toThrow(new RegExp(`${field}.*${expected}`));
      }
      await expect(call({ action: 'lead.digest', parameters: { questions: [
        { id: 'decision', options: [{ label: 'Show', efect: 'typo' }] },
      ] } })).rejects.toThrow('questions[0].options[0] has no field "efect". Expected fields: label, recommended?, effect?.');
      await expect(call({ action: 'lead.digest', parameters: { strands: [] } }))
        .rejects.toThrow('strands');
      for (const field of ['brief', 'edits', 'strands']) {
        await expect(call({ action: 'lead.brief', parameters: { [field]: 'obsolete' } }))
          .rejects.toThrow(/no parameters|no field|unknown field/i);
      }
      await expect(call({ action: 'session.list', parameters: { action: 'session.create' } })).rejects.toThrow('parameters.action conflicts with action');
      expect(executeAction).not.toHaveBeenCalled();
      const compatible = await call({ action: 'session.list', parameters: {
        action: 'session.list', limit: 1, ownWork: false, worktree: '', link: {}, carry: [], folder: null,
      } });
      expect(JSON.parse(compatible.content)).toMatchObject({ ok: true, action: 'session.list' });
    } finally {
      if (previousUrl === undefined) delete process.env.OPENCHAMBER_AGENT_TOOL_URL;
      else process.env.OPENCHAMBER_AGENT_TOOL_URL = previousUrl;
      if (previousToken === undefined) delete process.env.OPENCHAMBER_AGENT_TOOL_TOKEN;
      else process.env.OPENCHAMBER_AGENT_TOOL_TOKEN = previousToken;
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
});

describe('session.link parameter normalization', () => {
  it('revives a stringified link and leaves every other string alone', async () => {
    const executeAction = vi.fn(async () => ({ linked: true }));
    const { runtime, dataDir } = await createRuntime({ executeAction });
    const prepared = await prepareManagedEnv(runtime, { includeControl: true, includeWeb: false, includeMemory: false });
    const tools = await loadTools(dataDir, 'link-normalization');
    const app = express();
    runtime.registerRoutes(app, express);
    const server = await new Promise((resolve) => {
      const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    const previousUrl = process.env.OPENCHAMBER_AGENT_TOOL_URL;
    const previousToken = process.env.OPENCHAMBER_AGENT_TOOL_TOKEN;
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', `http://127.0.0.1:${server.address().port}/api/openchamber/agent-tool`);
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', prepared.OPENCHAMBER_AGENT_TOOL_TOKEN);
    const call = (action, input = {}) => tools.openchamber.execute(
      { action, ...input },
      { sessionID: 'ses_caller', progress: async () => {} },
    );
    const forwarded = () => executeAction.mock.calls.at(-1)[1];
    const link = { url: 'https://github.com/acme/app/issues/7', title: 'Crash on save', kind: 'issue', identifier: '#7' };
    try {
      // The documented shape, as it arrives from the model: nested objects come
      // through the transport JSON-stringified (issue #4591).
      await call('session.link', { parameters: { link: JSON.stringify(link) } });
      expect(forwarded().link).toEqual(link);

      // A genuine nested object passes through untouched.
      await call('session.link', { parameters: { link: { ...link } } });
      expect(forwarded().link).toEqual(link);

      // The bare-name alias behaves the same.
      await call('link', { parameters: { link: JSON.stringify(link) } });
      expect(forwarded().link).toEqual(link);

      // Flat fields beside the action still reach the service, and an explicit
      // parameters object still wins key conflicts.
      await call('session.link', { url: link.url, title: 'Flat title', kind: 'issue', parameters: { title: 'Nested title' } });
      expect(forwarded()).toMatchObject({ url: link.url, title: 'Nested title', kind: 'issue' });

      // Parse once, accept only plain objects: stringified nulls, arrays,
      // scalars, double-encoded objects and malformed JSON arrive exactly as
      // sent, for the service to reject with its own validation error.
      for (const value of ['null', '[1,2]', '"text"', '"{\\"url\\":\\"x\\"}"', '{not json']) {
        await call('session.link', { parameters: { link: value } });
        expect(forwarded().link).toBe(value);
      }

      // Free-form strings that merely look like JSON stay text.
      await call('session.create', { parameters: { title: '[]', prompt: '{"task":"summarize"}' } });
      expect(forwarded()).toMatchObject({ title: '[]', prompt: '{"task":"summarize"}' });
    } finally {
      if (previousUrl === undefined) delete process.env.OPENCHAMBER_AGENT_TOOL_URL;
      else process.env.OPENCHAMBER_AGENT_TOOL_URL = previousUrl;
      if (previousToken === undefined) delete process.env.OPENCHAMBER_AGENT_TOOL_TOKEN;
      else process.env.OPENCHAMBER_AGENT_TOOL_TOKEN = previousToken;
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
});
