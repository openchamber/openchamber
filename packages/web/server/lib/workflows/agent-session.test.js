import { OpenCode } from '@opencode/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkflowAgentStopped, createWorkflowAgentSessions } from './agent-session.js';
import { POOL_REPORT, createFakeOpenCode } from './agent-session.test-support.js';
import { createSessionDirectoryCanonicalizer } from '../opencode/directory-canonicalization.js';

/** Creates an agent's session and stops before its prompt, to read the request. */
const createSessionRequest = async ({ parent, allowTools, model, getSessionDirectoryCanonicalizer, runId, requestId, approvedRound }) => {
  const created = [];
  const sessions = createWorkflowAgentSessions({
    getSessionDirectoryCanonicalizer,
    buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
    getOpenCodeAuthHeaders: () => ({}),
    globalEventHub: { subscribeEvent: () => () => {} },
    createClient: () => ({
      session: {
        get: async () => parent,
        create: async (request) => {
          created.push(request);
          return { id: 'ses_agent' };
        },
      },
    }),
  });
  const controller = new AbortController();
  await expect(sessions.start({
    directory: '/repo',
    parentSessionId: 'ses_parent',
    runId,
    requestId,
    approvedRound,
    title: 'agent',
    model,
    allowTools,
    text: 'work',
    signal: controller.signal,
    onSession: () => controller.abort(),
  })).rejects.toBeInstanceOf(WorkflowAgentStopped);
  return created[0];
};

describe('workflow agent sessions', () => {
  it('pins the approved round to its original directory and disables model failover', async () => {
    const request = await createSessionRequest({ parent: { id: 'ses_parent', location: { directory: '/moved' } },
      approvedRound: true, runId: 'wf_round', model: 'fixture/reviewer' });
    expect(request.location.directory).toBe('/repo');
    expect(request.metadata.openchamber.roundId).toBe('wf_round');
  });
  it.each([false, true])('awaits the child-id checkpoint before prompting, rejection=%s', async (rejectCheckpoint) => {
    let release;
    let seen;
    const checkpoint = new Promise((resolve, reject) => { release = () => rejectCheckpoint ? reject(new Error('checkpoint failed')) : resolve(); });
    void checkpoint.catch(() => {});
    const created = new Promise((resolve) => { seen = resolve; });
    const prompts = [];
    const sessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (route) => `http://localhost:4096${route}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      createClient: () => ({
        session: {
          get: async () => ({ id: 'ses_parent' }),
          create: async () => ({ id: 'ses_empty_child' }),
          prompt: async ({ text }) => { prompts.push(text); throw new Error('prompt reached'); },
        },
        message: { list: async () => ({ data: [] }) },
      }),
    });
    const starting = sessions.start({
      directory: '/repo', parentSessionId: 'ses_parent', title: 'agent', model: 'test/model',
      text: 'work', signal: new AbortController().signal,
      onSession: (id) => { seen(id); return checkpoint; },
    });
    const ended = starting.then(() => null, (error) => error);
    expect(await created).toBe('ses_empty_child');
    await new Promise((resolve) => setImmediate(resolve));
    const prematurePrompts = [...prompts];
    release();
    expect((await ended)?.message).toBe(rejectCheckpoint ? 'checkpoint failed' : 'prompt reached');
    expect(prematurePrompts).toEqual([]);
    expect(prompts).toEqual(rejectCheckpoint ? [] : ['work']);
    sessions.stop();
  });

  it('keeps the pool checkout when its owner moves to a different worktree', async () => {
    const request = await createSessionRequest({
      parent: { id: 'ses_parent', location: { directory: '/repo/worktree' } }, runId: 'pool_one', requestId: 'claim',
    });
    expect(request.location.directory).toBe('/repo');
    expect(request.metadata.openchamber).toMatchObject({ poolId: 'pool_one', poolFence: 'claim' });
    expect(request.permissions).toContainEqual({ action: 'openchamber_report', resource: '*', effect: 'allow' });
  });

  it('links the agent to its parent by metadata, without an OpenCode parentID that would wake the parent', async () => {
    const request = await createSessionRequest({
      parent: { id: 'ses_parent', location: { directory: '/repo/worktree' } },
      allowTools: [],
      model: 'openai/gpt-6-luna',
    });
    expect(request).not.toHaveProperty('parentID');
    expect(request).toMatchObject({
      metadata: { openchamber: { kind: 'workflow-agent', parentID: 'ses_parent' } },
      location: { directory: '/repo/worktree' },
    });
  });

  it.each([
    [true, '/data/repo/worktree'],
    [false, '/repo/worktree'],
  ])('resolves the parent directory only while OpenCode shares this filesystem (shared=%s)', async (shared, expected) => {
    const getSessionDirectoryCanonicalizer = createSessionDirectoryCanonicalizer({
      sharesFilesystem: () => shared,
      realpath: async (value) => (value === '/repo/worktree' ? '/data/repo/worktree' : value),
    });
    const request = await createSessionRequest({
      parent: { id: 'ses_parent', location: { directory: '/repo/worktree' } },
      allowTools: [],
      getSessionDirectoryCanonicalizer,
    });
    expect(request.location).toEqual({ directory: expected });
  });

  it('makes a session for a run in the folder it is asked for, not in the folder OpenCode was started in', async () => {
    const created = [];
    const sessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      createClient: () => ({ session: { create: async (request) => { created.push(request); return { id: 'ses_home' }; } } }),
    });
    expect(await sessions.createSession({ directory: '/repo', title: 'nightly' })).toBe('ses_home');
    expect(created).toEqual([{ title: 'nightly', location: { directory: '/repo' }, metadata: { openchamber: {} } }]);
  });

  it('starts an agent of a run without a session as a plain session with the folder defaults, the call model winning', async () => {
    const created = [];
    const sessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      createClient: () => ({ session: { create: async (request) => { created.push(request); return { id: `ses_${created.length}` }; } } }),
    });
    const defaults = { model: { providerID: 'zai', id: 'glm' }, agent: 'build' };
    for (const model of [undefined, 'openai/gpt-6-luna']) {
      const controller = new AbortController();
      await expect(sessions.start({
        directory: '/repo', parentSessionId: null, runId: 'wf_run1', defaults, title: 'agent', model, allowTools: [], text: 'work',
        signal: controller.signal, onSession: () => controller.abort(),
      })).rejects.toBeInstanceOf(WorkflowAgentStopped);
    }
    expect(created).toEqual([
      { title: 'agent', metadata: { openchamber: { kind: 'workflow-agent', parentID: 'wf_run1', parentKind: 'run' } }, location: { directory: '/repo' }, agent: 'build', model: { providerID: 'zai', id: 'glm' } },
      { title: 'agent', metadata: { openchamber: { kind: 'workflow-agent', parentID: 'wf_run1', parentKind: 'run' } }, location: { directory: '/repo' }, agent: 'build', model: { providerID: 'openai', id: 'gpt-6-luna' } },
    ]);
  });

  it("runs on the parent's model when the call names none", async () => {
    const model = { providerID: 'openai', id: 'gpt-6-luna', variant: 'high' };
    const request = await createSessionRequest({ parent: { id: 'ses_parent', model }, allowTools: [] });
    expect(request.model).toEqual(model);
  });

  it('passes an explicitly undefined parent variant through to the client', async () => {
    const model = { providerID: 'openai', id: 'test-model', variant: undefined };
    const request = await createSessionRequest({ parent: { id: 'ses_parent', model }, allowTools: [] });
    expect(request.model).toEqual(model);
    expect(Object.hasOwn(request.model, 'variant')).toBe(true);
  });

  it('uses the real client for a parent model without a variant', async () => {
    const requests = [];
    const controller = new AbortController();
    const sessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (route) => `http://localhost:4096${route}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      fetchImpl: async (url, init) => {
        requests.push({ url: String(url), init });
        const data = init.method === 'GET'
          ? { id: 'ses_parent', model: { providerID: 'test', id: 'model' } }
          : { id: 'ses_agent' };
        return Response.json({ data });
      },
    });
    await expect(sessions.start({
      directory: '/repo', parentSessionId: 'ses_parent', title: 'agent',
      text: 'work', signal: controller.signal, onSession: () => controller.abort(),
    })).rejects.toBeInstanceOf(WorkflowAgentStopped);
    expect(requests.map(({ url }) => url)).toEqual([
      'http://localhost:4096/api/session/ses_parent',
      'http://localhost:4096/api/session',
    ]);
    expect(JSON.parse(requests[1].init.body).model).toEqual({ providerID: 'test', id: 'model' });
    sessions.stop();
  });

  it('accepts an explicitly undefined variant at the real SDK serialization boundary', async () => {
    const bodies = [];
    const client = OpenCode.make({
      baseUrl: 'http://localhost:4096',
      fetch: async (_url, init) => {
        bodies.push(JSON.parse(init.body));
        return Response.json({ data: { id: 'ses_agent' } });
      },
    });
    await client.session.create({ model: { providerID: 'test', id: 'model', variant: undefined } });
    expect(bodies).toEqual([{ model: { providerID: 'test', id: 'model' } }]);
  });

  it("allows the asked tools after the parent's own rules", async () => {
    const parentRule = { action: 'bash', resource: '*', effect: 'deny' };
    const request = await createSessionRequest({
      parent: { id: 'ses_parent', permissions: [parentRule] },
      allowTools: ['openchamber_workflow_answer'],
      model: 'openai/gpt-6-luna',
    });
    expect(request.permissions).toEqual([parentRule, { action: 'openchamber_workflow_answer', resource: '*', effect: 'allow' }]);
  });

  it("copies the parent's rules without tools to allow", async () => {
    const parentRule = { action: 'bash', resource: '*', effect: 'deny' };
    const request = await createSessionRequest({ parent: { id: 'ses_parent', permissions: [parentRule] }, allowTools: [], model: 'openai/gpt-6-luna' });
    expect(request.permissions).toEqual([parentRule]);
  });

  it('sets no permissions when neither the parent nor the call has any', async () => {
    const request = await createSessionRequest({ parent: { id: 'ses_parent' }, allowTools: [], model: 'openai/gpt-6-luna' });
    expect(request).not.toHaveProperty('permissions');
  });

  it("starts no session when the parent's rules cannot be read", async () => {
    const created = [];
    const sessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      createClient: () => ({
        session: {
          get: async () => { throw new Error('OpenCode is down'); },
          create: async (request) => { created.push(request); return { id: 'ses_agent' }; },
        },
      }),
    });
    await expect(sessions.start({
      directory: '/repo', parentSessionId: 'ses_parent', title: 'agent', model: 'openai/gpt-6-luna',
      allowTools: [], text: 'work', signal: new AbortController().signal, onSession: () => {},
    })).rejects.toThrow('OpenCode is down');
    expect(created).toEqual([]);
  });

  it('forks the source session and keeps its rules, agent and model before prompting', async () => {
    const calls = [];
    const sessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      createClient: () => ({
        session: {
          // A fork copies no permissions, agent, or model, so they are read
          // from the source session itself.
          get: async ({ sessionID }) => { calls.push(['get', sessionID]); return { id: 'ses_explore', agent: 'explore', model: { providerID: 'openai', id: 'gpt-6-luna' }, permissions: [{ action: 'bash', resource: '*', effect: 'allow' }, { action: 'openchamber_workflow_answer', resource: '*', effect: 'allow' }] }; },
          fork: async ({ sessionID }) => { calls.push(['fork', sessionID]); return { id: 'ses_branch' }; },
          create: async () => { calls.push(['create']); return { id: 'ses_wrong' }; },
          update: async ({ sessionID, title, metadata, permissions }) => { calls.push(['update', sessionID, title, metadata, permissions]); },
          switchAgent: async ({ sessionID, agent }) => { calls.push(['switchAgent', sessionID, agent]); },
          switchModel: async ({ sessionID, model }) => { calls.push(['switchModel', sessionID, model]); },
          prompt: async () => { calls.push(['prompt']); throw new Error('prompt reached'); },
        },
        message: { list: async () => ({ data: [] }) },
      }),
    });
    await expect(sessions.start({
      directory: '/repo', parentSessionId: 'ses_parent', forkFromSessionId: 'ses_explore',
      title: 'branch', text: 'work', signal: new AbortController().signal,
      onSession: () => {},
    })).rejects.toThrow('prompt reached');
    expect(calls[0]).toEqual(['get', 'ses_explore']);
    expect(calls[1]).toEqual(['fork', 'ses_explore']);
    // The link to the run's proposer is written on the fork itself; the
    // source's rules carry over, and without a schema the answer tool is
    // denied outright: a copied allow would let a branch answer a schema it
    // was never asked.
    expect(calls[2]).toEqual(['update', 'ses_branch', 'branch',
      { openchamber: { kind: 'workflow-agent', parentID: 'ses_parent' } },
      [
        { action: 'bash', resource: '*', effect: 'allow' },
        { action: 'openchamber_workflow_answer', resource: '*', effect: 'deny' },
      ],
    ]);
    expect(calls[3]).toEqual(['switchAgent', 'ses_branch', 'explore']);
    expect(calls[4]).toEqual(['switchModel', 'ses_branch', { providerID: 'openai', id: 'gpt-6-luna' }]);
    expect(calls[5]).toEqual(['prompt']);
    sessions.stop();
  });

  it.each([false, true])('names the directory on the machine before prompting a remote workflow agent, fork=%s', async (fork) => {
    const calls = [];
    const created = { id: 'ses_agent', location: { directory: '/srv/worktrees/task' } };
    const sessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (path) => `http://localhost${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      fetchImpl: async (_url, init) => {
        calls.push(['note', JSON.parse(init.body).text]);
        return new Response('{}');
      },
      createClient: () => ({
        session: {
          get: async () => ({ id: 'ses_source' }),
          create: async () => created,
          fork: async () => created,
          update: async () => undefined,
          prompt: async ({ text }) => { calls.push(['prompt', text]); throw new Error('prompt reached'); },
        },
        message: { list: async () => ({ data: [] }) },
      }),
    });
    try {
      await expect(sessions.start({
        directory: '/srv/app', runId: 'wf_test0001', parentSessionId: null,
        remoteOwner: { hub: 'hub-server-id', hubLabel: 'Laptop' },
        forkFromSessionId: fork ? 'ses_source' : undefined,
        title: 'Agent', text: 'Read /nodes/studio/srv/app/README.md',
        signal: new AbortController().signal, onSession: () => {},
      })).rejects.toThrow('prompt reached');
      expect(calls).toEqual([
        ['note', expect.stringContaining('Your working directory on this computer is "/srv/worktrees/task"')],
        ['prompt', 'Read /nodes/studio/srv/app/README.md'],
      ]);
    } finally {
      sessions.stop();
    }
  });

  it('re-allows the answer tool on a fork asked for a schema', async () => {
    const updates = [];
    const sessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      createClient: () => ({
        session: {
          get: async () => ({ id: 'ses_explore', permissions: [{ action: 'openchamber_workflow_answer', resource: '*', effect: 'deny' }] }),
          fork: async () => ({ id: 'ses_branch' }),
          update: async (request) => { updates.push(request); },
          prompt: async () => { throw new Error('prompt reached'); },
        },
        message: { list: async () => ({ data: [] }) },
      }),
    });
    await expect(sessions.start({
      directory: '/repo', parentSessionId: 'ses_parent', forkFromSessionId: 'ses_explore',
      title: 'branch', text: 'work', allowTools: ['openchamber_workflow_answer'],
      signal: new AbortController().signal, onSession: () => {},
    })).rejects.toThrow('prompt reached');
    expect(updates[0].permissions).toEqual([{ action: 'openchamber_workflow_answer', resource: '*', effect: 'allow' }]);
    sessions.stop();
  });

  it.each([
    ['the source read rejects', async () => { throw new Error('source session is gone'); }, 'source session is gone'],
    ['the source answers a malformed payload', async () => ({ title: 'not a session' }), 'Invalid'],
  ])('fails before forking when %s: no fork, no permission replacement, no prompt', async (_when, sourceGet, reason) => {
    const calls = [];
    const sessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      createClient: () => ({
        session: {
          get: async ({ sessionID }) => { calls.push(['get', sessionID]); return sourceGet({ sessionID }); },
          ...Object.fromEntries(['create', 'fork', 'update', 'switchAgent', 'switchModel'].map(
            (name) => [name, async () => { calls.push([name]); return { id: 'ses_new' }; }],
          )),
          prompt: async () => { calls.push(['prompt']); throw new Error('prompt reached'); },
        },
        message: { list: async () => ({ data: [] }) },
      }),
    });
    const failure = await sessions.start({
      directory: '/repo', parentSessionId: 'ses_parent', forkFromSessionId: 'ses_explore',
      title: 'branch', text: 'work', signal: new AbortController().signal,
      onSession: () => { calls.push(['onSession']); },
    }).then(() => null, (error) => error);
    expect(failure?.message).toContain(reason);
    expect(calls).toEqual([['get', 'ses_explore']]);
    sessions.stop();
  });

  it('a fork whose records cannot be read sends no prompt, so a copied idle never answers for it', async () => {
    const calls = [];
    const sessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      createClient: () => ({
        session: {
          get: async () => ({ id: 'ses_explore' }),
          fork: async () => ({ id: 'ses_new' }),
          update: async () => undefined,
          prompt: async () => { calls.push('prompt'); },
        },
        message: { list: async () => ({ data: null }) },
      }),
    });
    const failure = await sessions.start({
      directory: '/repo', parentSessionId: 'ses_parent', forkFromSessionId: 'ses_explore',
      title: 'branch', text: 'work', signal: new AbortController().signal, onSession: () => {},
    }).then(() => null, (error) => error);
    expect(failure?.message).toContain('ses_new');
    expect(calls).toEqual([]);
    sessions.stop();
  });

  it('a stop during the source read never forks and never records a session', async () => {
    const calls = [];
    let finishRead;
    let readBegun;
    const begun = new Promise((resolve) => { readBegun = resolve; });
    const read = new Promise((resolve) => { finishRead = resolve; });
    const sessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      createClient: () => ({
        session: {
          get: async ({ sessionID }) => { calls.push(['get', sessionID]); readBegun(); await read; return { id: 'ses_explore' }; },
          ...Object.fromEntries(['create', 'fork', 'update', 'switchAgent', 'switchModel'].map(
            (name) => [name, async () => { calls.push([name]); return { id: 'ses_new' }; }],
          )),
          prompt: async () => { calls.push(['prompt']); throw new Error('prompt reached'); },
        },
        message: { list: async () => ({ data: [] }) },
      }),
    });
    const controller = new AbortController();
    const starting = sessions.start({
      directory: '/repo', parentSessionId: 'ses_parent', forkFromSessionId: 'ses_explore',
      title: 'branch', text: 'work', signal: controller.signal,
      onSession: () => { calls.push(['onSession']); },
    });
    // Stop the run while the source read is still in flight, then let it land.
    await begun;
    controller.abort();
    finishRead();
    await expect(starting).rejects.toBeInstanceOf(WorkflowAgentStopped);
    expect(calls).toEqual([['get', 'ses_explore']]);
    sessions.stop();
  });

  it('switches nothing a fork already inherited, and only what an override changes', async () => {
    const run = async (overrides) => {
      const calls = [];
      const sessions = createWorkflowAgentSessions({
        buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
        getOpenCodeAuthHeaders: () => ({}),
        globalEventHub: { subscribeEvent: () => () => {} },
        createClient: () => ({
          session: {
            get: async () => ({ id: 'ses_explore', agent: 'explore', model: { providerID: 'openai', id: 'gpt-6-luna', variant: 'high' } }),
            // OpenCode's native fork copies the source's agent and model.
            fork: async () => ({ id: 'ses_branch', agent: 'explore', model: { providerID: 'openai', id: 'gpt-6-luna', variant: 'high' } }),
            update: async () => {},
            switchAgent: async ({ agent }) => { calls.push(['switchAgent', agent]); },
            switchModel: async ({ model }) => { calls.push(['switchModel', model]); },
            prompt: async () => { throw new Error('prompt reached'); },
          },
          message: { list: async () => ({ data: [] }) },
        }),
      });
      await expect(sessions.start({
        directory: '/repo', parentSessionId: 'ses_parent', forkFromSessionId: 'ses_explore',
        title: 'branch', text: 'work', signal: new AbortController().signal, onSession: () => {}, ...overrides,
      })).rejects.toThrow('prompt reached');
      sessions.stop();
      return calls;
    };
    // A switch to the same agent still writes a switch record into the branch.
    expect(await run({})).toEqual([]);
    expect(await run({ agent: 'explore', model: 'openai/gpt-6-luna#high' })).toEqual([]);
    expect(await run({ agent: 'review' })).toEqual([['switchAgent', 'review']]);
    expect(await run({ model: 'openai/gpt-6-luna' })).toEqual([['switchModel', { providerID: 'openai', id: 'gpt-6-luna' }]]);
  });

  it.each([
    ['OpenCode says the session is not found', Object.assign(new Error('Session not found'), { _tag: 'SessionNotFoundError' }), true],
    ['the read fails for another reason', new Error('OpenCode is down'), false],
    ['the session reads', null, false],
  ])('sessionGone is true only when %s', async (_when, failure, gone) => {
    const sessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      createClient: () => ({
        session: { get: async () => { if (failure) throw failure; return { id: 'ses_explore' }; } },
        message: { list: async () => ({ data: [] }) },
      }),
    });
    expect(await sessions.sessionGone({ directory: '/repo', sessionId: 'ses_explore', signal: new AbortController().signal })).toBe(gone);
    sessions.stop();
  });

  it('gives up a stalled sessionGone read when the run stops, keeping the saved answer', async () => {
    const sessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      createClient: () => ({
        session: { get: () => new Promise(() => {}) },
        message: { list: async () => ({ data: [] }) },
      }),
    });
    const controller = new AbortController();
    const pending = sessions.sessionGone({ directory: '/repo', sessionId: 'ses_explore', signal: controller.signal });
    controller.abort();
    expect(await pending).toBe(false);
    sessions.stop();
  });

  it('lets a call override the agent and model a fork inherits', async () => {
    const calls = [];
    const sessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      createClient: () => ({
        session: {
          get: async () => ({ id: 'ses_explore', agent: 'explore', model: { providerID: 'openai', id: 'gpt-6-luna' } }),
          fork: async () => ({ id: 'ses_branch' }),
          update: async () => {},
          switchAgent: async ({ sessionID, agent }) => { calls.push(['switchAgent', sessionID, agent]); },
          switchModel: async ({ sessionID, model }) => { calls.push(['switchModel', sessionID, model]); },
          prompt: async () => { throw new Error('prompt reached'); },
        },
        message: { list: async () => ({ data: [] }) },
      }),
    });
    await expect(sessions.start({
      directory: '/repo', parentSessionId: 'ses_parent', forkFromSessionId: 'ses_explore',
      title: 'branch', text: 'work', agent: 'review', model: 'anthropic/claude-sonnet-5#low',
      signal: new AbortController().signal, onSession: () => {},
    })).rejects.toThrow('prompt reached');
    expect(calls).toEqual([
      ['switchAgent', 'ses_branch', 'review'],
      ['switchModel', 'ses_branch', { providerID: 'anthropic', id: 'claude-sonnet-5', variant: 'low' }],
    ]);
    sessions.stop();
  });
});

describe('a pool worker turn that ends while its background command runs', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); });
  afterEach(() => { vi.useRealTimers(); });

  const follow = (opencode, runId = 'pool_1', afterIdleId = null) => {
    const sessions = createWorkflowAgentSessions(opencode.options);
    const controller = new AbortController();
    const seen = { outcome: null, error: null };
    void sessions.attach({ directory: '/repo', sessionId: 'ses_worker', runId, afterIdleId, signal: controller.signal })
      .then((outcome) => { seen.outcome = outcome; }, (error) => { seen.error = error; });
    return { sessions, controller, seen };
  };
  const minutes = (count) => vi.advanceTimersByTimeAsync(count * 60_000);
  const poll = () => vi.advanceTimersByTimeAsync(5_000);

  it.each([['another port', 5123], ['the same port with a new password', 4096]])('takes the turn from an OpenCode that came back on %s', async (_name, port) => {
    const opencode = createFakeOpenCode();
    opencode.state.jobs = [];
    opencode.state.active = true;
    const place = { port: 4096, secret: 'old' };
    const { fetchImpl } = opencode.options;
    Object.assign(opencode.options, {
      buildOpenCodeUrl: (route) => `http://localhost:${place.port}${route}`,
      getOpenCodeAuthHeaders: () => ({ Authorization: place.secret }),
      fetchImpl: async (url, init) => {
        if (new URL(String(url)).port !== String(place.port)) throw new TypeError('fetch failed');
        if (new Headers(init?.headers).get('Authorization') !== place.secret) return new Response('{}', { status: 401 });
        return fetchImpl(url, init);
      },
    });
    const { seen } = follow(opencode);
    await poll();
    Object.assign(place, { port, secret: 'new' });
    opencode.reportTurn(POOL_REPORT);
    await minutes(1);
    expect(seen.outcome).toMatchObject({ state: 'completed', text: POOL_REPORT });
  });

  it('waits for the turn its command wakes, across the gap before that turn starts', async () => {
    const opencode = createFakeOpenCode();
    opencode.state.jobs = [opencode.job()];
    opencode.endTurn('Waiting for the tests');
    const { seen } = follow(opencode);
    await minutes(10);
    expect(seen.outcome).toBeNull();
    opencode.state.jobs = [];
    await vi.advanceTimersByTimeAsync(20_000);
    expect(seen.outcome).toBeNull();
    opencode.state.active = true;
    await minutes(2);
    expect(seen.outcome).toBeNull();
    opencode.endTurn(POOL_REPORT);
    await poll();
    expect(seen.outcome).toMatchObject({ state: 'completed', text: POOL_REPORT });
  });

  it.each([true, false])('reminds the idle worker once even with another job running (explicit binding: %s)', async explicit => {
    const opencode = createFakeOpenCode();
    opencode.state.jobs = [opencode.job(), { ...opencode.job(), id: 'job_2' }];
    opencode.reportTurn('Tests running', 'waiting');
    Object.assign(opencode.state.records[1].content[1].state.input.parameters, { minutes: 1, waitingOn: explicit ? ['job_1'] : undefined });
    const { seen } = follow(opencode);
    await minutes(5);
    expect(opencode.state.notes).toEqual([]);
    opencode.state.jobs.shift();
    await minutes(2);
    expect(opencode.state.notes).toMatchObject([{ resume: true, text: expect.stringContaining('job_1') }]);
    expect(seen.outcome).toBeNull();
    opencode.state.jobs = [];
    await poll();
    expect(opencode.state.notes).toHaveLength(1);
    opencode.reportTurn();
    await poll();
    expect(seen.outcome).toMatchObject({ state: 'completed', text: 'Tests passed.' });
  });

  it('recognizes the original reminder after reconnect and a rejected report, but checks a new wait', async () => {
    const opencode = createFakeOpenCode();
    opencode.reportTurn('Building', 'waiting');
    const first = follow(opencode);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(opencode.state.notes).toHaveLength(1);
    first.controller.abort();
    first.sessions.stop();
    const [note] = opencode.state.notes;
    opencode.state.records.unshift({ type: 'synthetic', id: note.id, metadata: note.metadata });
    opencode.reportTurn('Rejected report', 'waiting');
    opencode.state.records[1].content[1].state.metadata.openchamber.ok = false;
    const next = follow(opencode);
    await minutes(2);
    expect(opencode.state.notes).toHaveLength(1);
    expect(next.seen.outcome).toMatchObject({ text: 'Rejected report' });
    opencode.reportTurn('Checking a different job', 'waiting');
    opencode.state.records[1].content[1].state.input.parameters.waitingOn = ['job_2'];
    follow(opencode);
    await minutes(2);
    expect(opencode.state.notes).toHaveLength(2);
    expect(opencode.state.notes[1].text).toContain('job_2');
  });

  it('gives a worker with no identifiable wake one check-in, and none after an ordinary wake', async () => {
    const opencode = createFakeOpenCode();
    opencode.reportTurn('Tests running', 'waiting');
    const { seen } = follow(opencode);
    await minutes(2);
    expect(opencode.state.notes).toMatchObject([{ resume: true, description: 'Status check' }]);
    expect(seen.outcome).toMatchObject({ state: 'completed' });
    const live = createFakeOpenCode();
    live.reportTurn('Tests running', 'waiting');
    const next = follow(live);
    await poll();
    live.reportTurn();
    await minutes(1);
    expect(next.seen.outcome).toMatchObject({ state: 'completed' });
    expect(live.state.notes).toEqual([]);
  });

  it('gives the turn back when no wake follows the end of the command', async () => {
    const opencode = createFakeOpenCode();
    opencode.state.jobs = [opencode.job()];
    opencode.endTurn('Waiting for the tests');
    const { seen } = follow(opencode);
    await minutes(1);
    opencode.state.jobs = [];
    await minutes(1);
    expect(seen.outcome).toMatchObject({ state: 'completed', text: 'Waiting for the tests' });
  });

  it.each(['wf_1', 'pool_1'])('does not end a step of %s on a compaction, and keeps the answer one follows', async (runId) => {
    const opencode = createFakeOpenCode();
    opencode.endTurn('An older turn');
    const [{ id: afterIdleId }] = opencode.state.records;
    const compact = (id) => opencode.state.records.unshift(
      { id: `idle_${id}`, type: 'idle', outcome: 'succeeded', time: { created: Date.now() } },
      { id, type: 'compaction', status: 'completed', time: { created: Date.now() } },
    );
    compact('before');
    const { seen } = follow(opencode, runId, afterIdleId);
    await minutes(1);
    expect(seen.outcome).toBeNull();
    // The report tool's call is what ends a pool step at once, so it has to be found behind the compaction.
    opencode.reportTurn();
    const [{ id: idleId }, answer] = opencode.state.records;
    answer.tokens = { total: 42_000 };
    compact('after');
    await poll();
    expect(seen.outcome).toMatchObject({ state: 'completed', text: 'Tests passed.' });
    expect(seen.outcome.idleId).toBe(runId === 'pool_1' ? idleId : undefined);
    // The compaction emptied the window the answer was measured in.
    expect(seen.outcome.context).toBeUndefined();
  });

  it.each(['wf_1', 'pool_1'])('finds the answer of a step of %s on the older page, behind a compaction that fills the newest one', async (runId) => {
    const opencode = createFakeOpenCode();
    opencode.endTurn('An older turn');
    const [{ id: afterIdleId }] = opencode.state.records;
    opencode.reportTurn('The real answer');
    const at = { created: Date.now() };
    opencode.state.records.unshift(
      { id: 'idle_compacted', type: 'idle', outcome: 'succeeded', time: at },
      ...Array.from({ length: 48 }, (_, index) => ({ id: `switch_${index}`, type: 'agent-switched', time: at })),
      { id: 'compaction', type: 'compaction', status: 'completed', time: at },
    );
    opencode.state.olderFails = 1;
    const { seen } = follow(opencode, runId, afterIdleId);
    await vi.advanceTimersByTimeAsync(0);
    await vi.waitFor(() => expect(opencode.state.olderReads).toBe(1));
    expect(seen).toEqual({ outcome: null, error: null });
    await poll();
    await vi.waitFor(() => expect(seen.outcome).toMatchObject({ state: 'completed', text: 'The real answer' }));
    expect(opencode.state.olderReads).toBe(2);
  });

  it('gives a second wake turn its own grace period', async () => {
    const opencode = createFakeOpenCode();
    opencode.endTurn('Waiting');
    const { seen } = follow(opencode);
    await vi.advanceTimersByTimeAsync(25_000);
    opencode.endTurn('Still waiting for the second command');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(seen.outcome).toBeNull();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(seen.outcome.text).toBe('Still waiting for the second command');
  });

  it.each(['tool', 'legacy'])('holds a %s report until the last job ends', async (source) => {
    const opencode = createFakeOpenCode();
    opencode.state.jobs = [opencode.job()];
    if (source === 'tool') opencode.reportTurn();
    else opencode.endTurn(POOL_REPORT);
    const { seen } = follow(opencode);
    await minutes(1);
    expect(seen.outcome).toBeNull();
    opencode.state.jobs = [];
    await poll();
    expect(seen.outcome).toMatchObject({ state: 'completed', idleId: 'idle_1' });
  });

  it.each([
    ['a failed turn with nothing running', '', 'failed', false],
    ['a turn stopped in its chat with nothing running', '', 'interrupted', false],
  ])('ends at once on %s', async (_when, text, outcome, running) => {
    const opencode = createFakeOpenCode();
    if (running) opencode.state.jobs = [opencode.job()];
    opencode.endTurn(text, outcome);
    const { seen } = follow(opencode);
    await vi.advanceTimersByTimeAsync(0);
    expect(seen.outcome).not.toBeNull();
    expect(opencode.state.cancelled).toEqual([]);
  });

  it.each([['failed', 'error'], ['interrupted', 'cancelled']])('cancels the running command of a turn that ended as %s, and holds until it is gone', async (ending, state) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const opencode = createFakeOpenCode();
    Object.assign(opencode.state, { jobs: [opencode.job()], cancelFails: true, removeFails: true });
    opencode.endTurn('', ending);
    const { seen } = follow(opencode);
    await minutes(2);
    expect(seen.outcome).toBeNull();
    expect(opencode.state.cancelled.length).toBeGreaterThan(1);
    opencode.state.cancelFails = false;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(seen.outcome).toMatchObject({ state });
    expect(opencode.state.jobs).toEqual([]);
    warn.mockRestore();
  });

  it.each(['failed', 'interrupted'])('leaves the jobs of a workflow agent alone when its turn ended as %s', async (ending) => {
    const opencode = createFakeOpenCode();
    opencode.state.jobs = [opencode.job()];
    opencode.endTurn('', ending);
    const { seen } = follow(opencode, 'wf_1');
    await vi.advanceTimersByTimeAsync(0);
    expect(seen.outcome).not.toBeNull();
    expect(opencode.state.cancelled).toEqual([]);
  });

  it('keeps waiting while the jobs cannot be read', async () => {
    const opencode = createFakeOpenCode();
    opencode.state.jobs = null;
    opencode.endTurn('Waiting');
    const { seen, controller } = follow(opencode);
    await minutes(5);
    expect(seen.outcome).toBeNull();
    controller.abort();
    await poll();
    expect(seen.error).toBeInstanceOf(WorkflowAgentStopped);
  });

  it.each([
    ['an OpenCode without the job list', 'pool_1', undefined],
    ['a workflow agent, whose text is its answer', 'wf_1', [{}]],
  ])('does not hold %s', async (_when, runId, jobs) => {
    const opencode = createFakeOpenCode();
    opencode.state.jobs = jobs && [opencode.job()];
    opencode.endTurn('Done');
    const { seen } = follow(opencode, runId);
    await vi.advanceTimersByTimeAsync(0);
    expect(seen.outcome).toMatchObject({ text: 'Done' });
  });

  it.each([
    ['held', false, (opencode) => opencode.endTurn('Waiting')],
    ['interrupted mid-turn', false, (opencode) => opencode.endTurn('', 'interrupted')],
    ['held, on an OpenCode that can only remove the shell', true, (opencode) => opencode.endTurn('Waiting')],
  ])('cancels the running command of a stopped worker before letting go: %s', async (_when, cancelFails, end) => {
    const opencode = createFakeOpenCode();
    Object.assign(opencode.state, { jobs: [opencode.job()], cancelFails, active: true });
    const { sessions, seen } = follow(opencode);
    await sessions.interrupt('/repo', 'ses_worker');
    await poll();
    expect(opencode.state.cancelled).toEqual([]);
    end(opencode);
    await poll();
    expect(opencode.state.cancelled).toEqual(['job_1']);
    expect(opencode.state.removed).toEqual(cancelFails ? ['job_1'] : []);
    expect(opencode.state.notes).toMatchObject([{ resume: false, text: expect.stringContaining('bun test') }]);
    await poll();
    expect(seen.outcome).not.toBeNull();
  });

  it('keeps a stopped worker held while its command cannot be stopped or its jobs cannot be read, then lets go', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const opencode = createFakeOpenCode();
    Object.assign(opencode.state, { jobs: [opencode.job()], cancelFails: true, removeFails: true });
    opencode.endTurn('Waiting');
    const { sessions, seen } = follow(opencode);
    await poll();
    await sessions.interrupt('/repo', 'ses_worker');
    await minutes(2);
    expect(seen.outcome).toBeNull();
    expect(opencode.state.cancelled.length).toBeGreaterThan(1);
    expect(opencode.state.notes).toHaveLength(1);
    expect(warn).toHaveBeenCalled();
    const jobs = opencode.state.jobs;
    opencode.state.jobs = null;
    await minutes(2);
    expect(seen.outcome).toBeNull();
    Object.assign(opencode.state, { jobs, cancelFails: false });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(seen.outcome).toMatchObject({ text: 'Waiting' });
    warn.mockRestore();
  });

  it.each([['pool_1', true], ['wf_1', false]])('stops the working subagents of an interrupted %s agent: %s', async (runId, stops) => {
    const opencode = createFakeOpenCode();
    Object.assign(opencode.state, {
      children: { ses_child: 'ses_worker', ses_grandchild: 'ses_child', ses_stranger: 'ses_other' },
      jobs: [{ ...opencode.job(), id: 'job_sub', kind: 'subagent', command: undefined, childSessionID: 'ses_child' }, opencode.job()],
    });
    opencode.endTurn('Waiting for the subagent');
    const { sessions, seen } = follow(opencode, runId);
    await minutes(1);
    expect(seen.outcome).toBeNull();
    expect(opencode.state.interrupted).toEqual([]);
    await sessions.interrupt('/repo', 'ses_worker');
    await vi.advanceTimersByTimeAsync(15_000);
    expect(opencode.state.interrupted).not.toContain('ses_stranger');
    if (stops) {
      expect(opencode.state.interrupted).toEqual(expect.arrayContaining(['ses_child', 'ses_grandchild']));
      expect([...opencode.state.cancelled].sort()).toEqual(['job_1', 'job_sub']);
      expect(seen.outcome).toMatchObject({ text: 'Waiting for the subagent' });
    } else {
      expect(opencode.state.interrupted).toEqual(['ses_worker']);
      expect(opencode.state.cancelled).toEqual([]);
      expect(seen.outcome).toBeNull();
    }
  });

  it('honours an interrupt that arrives before the wait starts', async () => {
    const opencode = createFakeOpenCode();
    opencode.state.jobs = [opencode.job()];
    opencode.endTurn('Waiting');
    const sessions = createWorkflowAgentSessions(opencode.options);
    await sessions.interrupt('/repo', 'ses_worker');
    const waiting = sessions.attach({ directory: '/repo', sessionId: 'ses_worker', runId: 'pool_1', afterIdleId: null, signal: new AbortController().signal });
    await poll();
    expect(await waiting).toMatchObject({ text: 'Waiting' });
    expect(opencode.state.cancelled).toEqual(['job_1']);
  });

  describe('after OpenCode restarted and left the job of a dead command listed as running', () => {
    const restarted = (shell = 'gone') => {
      const opencode = createFakeOpenCode();
      Object.assign(opencode.state, { jobs: [opencode.job()], shells: { job_1: shell }, staleJobs: true });
      return opencode;
    };

    it('ends the claim of a worker that already reported, also in an earlier turn', async () => {
      const opencode = restarted();
      opencode.reportTurn();
      opencode.endTurn('The lead told me the shells died. I am done.');
      const { seen } = follow(opencode);
      await poll();
      expect(seen.outcome).toMatchObject({ state: 'completed' });
      expect(opencode.state.notes).toEqual([]);
    });

    it('wakes a worker that waited for the command once, then takes its report', async () => {
      const opencode = restarted();
      opencode.endTurn('Waiting for the tests');
      const { seen } = follow(opencode);
      await minutes(1);
      expect(opencode.state.notes).toMatchObject([{ resume: true, text: expect.stringContaining('bun test') }]);
      expect(seen.outcome).toBeNull();
      opencode.reportTurn();
      await poll();
      expect(seen.outcome).toMatchObject({ state: 'completed', text: 'Tests passed.' });
      expect(opencode.state.notes).toHaveLength(1);
    });

    it('gives the turn back when the woken worker still does not report', async () => {
      const opencode = restarted();
      opencode.endTurn('Waiting for the tests');
      const { seen } = follow(opencode);
      await minutes(1);
      opencode.endTurn('Nothing to do');
      await minutes(1);
      expect(seen.outcome).toMatchObject({ text: 'Nothing to do' });
      expect(opencode.state.notes).toHaveLength(1);
    });

    it.each(['running', 'unreadable'])('keeps holding while the command is %s', async (shell) => {
      const opencode = restarted(shell);
      opencode.reportTurn();
      const { seen } = follow(opencode);
      await minutes(10);
      expect(seen.outcome).toBeNull();
      opencode.state.shells.job_1 = 'gone';
      await minutes(1.2);
      expect(seen.outcome).not.toBeNull();
    });

    it('lets go of a command that outlived the restart and ended without OpenCode settling its job', async () => {
      const opencode = restarted('exited');
      opencode.reportTurn();
      const { seen } = follow(opencode);
      await poll();
      expect(seen.outcome).toBeNull();
      await minutes(1.2);
      expect(seen.outcome).not.toBeNull();
    });

    it('removes a command that outlived the restart when the worker is stopped', async () => {
      const opencode = restarted('running');
      opencode.endTurn('Waiting');
      const { sessions, seen } = follow(opencode);
      await poll();
      await sessions.interrupt('/repo', 'ses_worker');
      await minutes(2);
      expect(opencode.state.removed).toEqual(['job_1']);
      expect(seen.outcome).not.toBeNull();
    });
  });

  it('removes a surviving command where its session lives, not where the task path points', async () => {
    const opencode = createFakeOpenCode();
    Object.assign(opencode.state, { jobs: [opencode.job()], staleJobs: true });
    opencode.options.getSessionDirectoryCanonicalizer = () => async (directory) => directory.replace('/repo', '/real/repo');
    opencode.endTurn('Waiting');
    const { sessions } = follow(opencode);
    await poll();
    await sessions.interrupt('/repo', 'ses_worker');
    await minutes(1);
    expect(opencode.state.shellPlaces).toEqual(['/real/repo']);
  });

  it('does not tell a reused worker about a command lost before its current task', async () => {
    const opencode = createFakeOpenCode();
    Object.assign(opencode.state, { jobs: [opencode.job()], shells: { job_1: 'gone' }, staleJobs: true });
    await minutes(1);
    opencode.reportTurn();
    const { seen } = follow(opencode, 'pool_1', opencode.state.records[0].id);
    opencode.endTurn('Nothing to report');
    await minutes(1);
    expect(seen.outcome).toMatchObject({ text: 'Nothing to report' });
    expect(opencode.state.notes).toEqual([]);
  });

  it('continues a turn the restart cut short once, then asks for a decision', async () => {
    const opencode = createFakeOpenCode();
    opencode.state.records.unshift({ id: 'msg_cut', type: 'assistant', content: [], time: { created: Date.now() } });
    const { seen } = follow(opencode);
    await minutes(1.5);
    expect(opencode.state.notes).toEqual([]);
    await minutes(1);
    expect(opencode.state.notes).toMatchObject([{ resume: true, text: expect.stringContaining('middle of your turn') }]);
    expect(seen.outcome).toBeNull();
    await minutes(2.5);
    expect(opencode.state.notes).toHaveLength(1);
    expect(seen.outcome).toMatchObject({ state: 'error', errorMessage: expect.stringContaining('What should it do next?') });
  });

  it('lets a stopped worker go when its turn was cut short and never ends', async () => {
    const opencode = createFakeOpenCode();
    opencode.state.records.unshift({ id: 'msg_cut', type: 'assistant', content: [], time: { created: Date.now() } });
    const { sessions, seen } = follow(opencode);
    await sessions.interrupt('/repo', 'ses_worker');
    await minutes(1);
    expect(seen.outcome).toMatchObject({ state: 'cancelled' });
    expect(opencode.state.notes).toEqual([]);
  });

  it('fails when the held session is deleted', async () => {
    const opencode = createFakeOpenCode();
    opencode.state.jobs = [opencode.job()];
    opencode.endTurn('Waiting');
    const { seen } = follow(opencode);
    await minutes(1);
    opencode.state.deleted = true;
    await poll();
    expect(seen.error).toMatchObject({ _tag: 'SessionNotFoundError' });
  });
});
