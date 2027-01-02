import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMessageQueueRuntime, parseQueuedItemInput } from './runtime.js';
import { createRoutingRuntime } from '../routing/runtime.js';
import { createRoutingStore, resolveEffectiveConfig } from '../routing/store.js';

const SESSION = 'ses_queue_test_1';
const DIRECTORY = '/repo';

const item = (overrides = {}) => ({
  content: 'follow up',
  text: 'follow up',
  attachments: [],
  sendConfig: { providerID: 'anthropic', modelID: 'claude', agent: 'build' },
  ...overrides,
});

const tempDirs = [];
const makeDataDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-message-queue-'));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * A fake OpenCode: status map, message tail, command list, and a log of every
 * prompt/command it received.
 */
const createOpenCode = () => {
  const state = {
    // `/api/session/active` lists only running sessions; an absent id is idle.
    active: {},
    // Subagent sessions per parent, as `GET /api/session?parentID=` lists them.
    children: {},
    tail: [],
    commands: [],
    // What `/api/skill` lists; `knownSkillIds` is what a prompt accepts, so the two can disagree.
    skills: [],
    knownSkillIds: null,
    sent: [],
    switched: [],
    failNext: null,
    failStatus: 500,
    htmlNext: null,
    // A revert staged on the session; committing it clears it.
    revert: null,
    // Admitted synthetic ids: as OpenCode, a second admission keeps the first.
    admitted: new Set(),
    // Commands plugins add once the location's activation finishes, which `/api/model` waits for.
    commandsAfterActivation: null,
    // Sees each POST body before the fake answers, so a test can stage the next failure.
    onPost: null,
    // Compactions by inbox id. As OpenCode, a repeated id is refused once the compaction left the inbox.
    pendingCompactions: new Set(),
    recordedCompactions: new Set(),
    compactions: 0,
    // Runs the next compaction and drops its response.
    loseCompactResponse: false,
    failCompactLookup: false,
    // Prompts OpenCode holds, by the id the caller gave. As OpenCode, a repeated id answers the first record.
    prompts: new Set(),
    // Fails the next prompt: 'answer-lost' admits it and times out, 'hang' admits it and never answers, 'unanswered' times out before admitting, 'refused' never connects.
    losePrompt: null,
  };
  // v2 wraps `/api/*` payloads in `{ location, data }`; a message page is
  // `{ data, cursor }` and lists newest first.
  const wrapped = (data) => Response.json({ location: { directory: DIRECTORY }, data });
  const fetchImpl = vi.fn(async (url, init = {}) => {
    const { pathname } = new URL(url);
    const method = init.method ?? 'GET';
    if (method === 'POST' && init.body) state.onPost?.(pathname, JSON.parse(init.body));
    if (state.failNext && state.failNext.test(pathname)) {
      state.failNext = null;
      return new Response('boom', { status: state.failStatus });
    }
    if (method === 'POST' && state.htmlNext?.test(pathname)) {
      state.htmlNext = null;
      return new Response('<!doctype html><title>OpenChamber</title>', { status: 200, headers: { 'content-type': 'text/html' } });
    }
    // Real shape: `{ data }` without a `location`, unlike directory-scoped routes.
    if (pathname === '/api/session/active') return Response.json({ data: state.active });
    if (pathname === '/api/session' && method === 'GET') {
      const parentID = new URL(url).searchParams.get('parentID');
      return Response.json({ data: (state.children[parentID] ?? []).map((id) => ({ id, parentID })), cursor: {} });
    }
    if (/^\/api\/session\/[^/]+$/.test(pathname) && method === 'GET') {
      const id = decodeURIComponent(pathname.split('/').at(-1));
      const parentID = Object.keys(state.children).find((parent) => state.children[parent].includes(id));
      return wrapped({ id, parentID, ...(state.revert && { revert: state.revert }) });
    }
    if (method === 'POST' && pathname.endsWith('/revert/commit')) {
      state.sent.push({ path: pathname });
      state.revert = null;
      return new Response(null, { status: 204 });
    }
    if (pathname.endsWith('/inbox')) {
      if (state.failCompactLookup) return new Response('boom', { status: 500 });
      return Response.json({ data: [...state.pendingCompactions].map((id) => ({ id, type: 'compaction' })) });
    }
    if (pathname.includes('/message/')) {
      const id = pathname.split('/').at(-1);
      if (state.prompts.has(id)) return Response.json({ data: { id, type: 'user' } });
      return state.recordedCompactions.has(id) ? Response.json({ data: { id, type: 'compaction' } }) : Response.json({ _tag: 'MessageNotFoundError' }, { status: 404 });
    }
    if (method === 'POST' && pathname.endsWith('/compact')) {
      const body = JSON.parse(init.body);
      state.sent.push({ path: pathname, body });
      if (state.recordedCompactions.has(body.id)) return Response.json({ _tag: 'ConflictError', resource: body.id }, { status: 409 });
      state.compactions += 1;
      state.recordedCompactions.add(body.id);
      if (state.loseCompactResponse) throw new TypeError('fetch failed');
      return Response.json({ data: { id: body.id, type: 'compaction' } });
    }
    if (pathname.endsWith('/message')) return Response.json({ data: state.tail, cursor: {} });
    if (pathname === '/api/command') return wrapped(state.commands);
    // OpenCode 2.4: a cold location lists no plugins until they activated, and its commands only after that.
    if (pathname === '/api/plugin') {
      if (state.commandsAfterActivation && state.commands !== state.commandsAfterActivation) {
        state.commands = state.commandsAfterActivation;
        return wrapped([]);
      }
      return wrapped([{ source: { type: 'builtin' }, features: {}, state: { status: 'active' } }]);
    }
    if (pathname === '/api/skill') return wrapped(state.skills);
    if (method === 'POST' && (pathname.endsWith('/model') || pathname.endsWith('/agent'))) {
      // Kept apart from `sent`: switching the session is not a message.
      state.switched.push({ path: pathname, body: JSON.parse(init.body) });
      return new Response(null, { status: 204 });
    }
    if (method === 'POST' && (pathname.endsWith('/prompt') || pathname.endsWith('/command') || pathname.endsWith('/synthetic'))) {
      const body = JSON.parse(init.body);
      const known = state.knownSkillIds ?? state.skills.map((skill) => skill.id);
      const missing = (body.skills ?? []).find((skill) => !known.includes(skill.id));
      if (missing) return Response.json({ _tag: 'InvalidRequestError', message: `Skill not found: ${missing.id}`, field: 'skills' }, { status: 400 });
      if (pathname.endsWith('/synthetic') && state.admitted.has(body.id)) return wrapped({ id: body.id });
      if (pathname.endsWith('/synthetic')) state.admitted.add(body.id);
      if (pathname.endsWith('/prompt')) {
        const lose = state.losePrompt;
        state.losePrompt = null;
        if (lose === 'refused') throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } });
        if (lose === 'unanswered') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
        if (state.prompts.has(body.id)) return wrapped({ id: body.id });
        if (body.id) state.prompts.add(body.id);
        if (lose === 'answer-lost' || lose === 'hang') {
          state.sent.push({ path: pathname, body });
          if (lose === 'hang') return new Promise(() => {});
          throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
        }
      }
      // `sent` keeps what was said; the prompt's id is asserted through `sendPosts`.
      const { id, ...said } = body;
      state.sent.push({ path: pathname, body: pathname.endsWith('/prompt') ? said : { id, ...said } });
      return wrapped({ id: `msg_${state.sent.length}` });
    }
    return new Response('not found', { status: 404 });
  });
  return { state, fetchImpl };
};

const createRuntime = ({ dataDir = makeDataDir(), openCode = createOpenCode(), knowledge = null, retryDelayMs, resolveAutoSelection, now, beforeScheduledTaskSend, validateScheduledTaskTarget, onScheduledTaskResult, scheduledMaxAttempts, persistSessionGoal, isDeliveryHeld, deliveryHoldReady } = {}) => {
  let eventHandler = () => {};
  let statusHandler = () => {};
  const broadcasts = [];
  const promptSent = [];
  const options = {
    globalEventHub: {
      subscribeEvent(handler) { eventHandler = handler; return () => {}; },
      subscribeStatus(handler) { statusHandler = handler; return () => {}; },
    },
    buildOpenCodeUrl: (fetchPath) => `http://opencode.test${fetchPath}`,
    getOpenCodeAuthHeaders: () => ({}),
    sessionKnowledgeRuntime: knowledge,
    broadcastGlobalUiEvent: (event) => broadcasts.push(event),
    onPromptSent: (sessionId) => promptSent.push(sessionId),
    dataDir,
    fetchImpl: openCode.fetchImpl,
    dispatchQuietMs: 0,
    abortHoldMs: 50,
    beforeScheduledTaskSend,
    validateScheduledTaskTarget,
    onScheduledTaskResult,
  };
  if (scheduledMaxAttempts) options.scheduledMaxAttempts = scheduledMaxAttempts;
  if (retryDelayMs) options.retryDelayMs = retryDelayMs;
  if (resolveAutoSelection) options.resolveAutoSelection = resolveAutoSelection;
  if (now) options.now = now;
  if (persistSessionGoal) options.persistSessionGoal = persistSessionGoal;
  if (isDeliveryHeld) options.isDeliveryHeld = isDeliveryHeld;
  if (deliveryHoldReady) options.deliveryHoldReady = deliveryHoldReady;
  const runtime = createMessageQueueRuntime(options);
  // The hub hands server-side subscribers already-translated events.
  const emit = (payload, directory = DIRECTORY) => eventHandler({ payload, directory, translated: () => [payload] });
  const connect = () => statusHandler({ type: 'connect' });

  // Runs the timers the runtime armed at its 0 ms quiet delay, then waits out
  // the requests and writes they started, until a pass starts nothing new.
  const drain = async () => {
    let calls;
    do {
      calls = openCode.fetchImpl.mock.calls.length;
      await new Promise((resolve) => setTimeout(resolve, 0));
      await runtime.flush();
    } while (openCode.fetchImpl.mock.calls.length !== calls);
  };

  // Completion barrier for the exactly-once cases: once the queue is empty and
  // nothing is being sent, replay the triggers that start a send (an idle
  // status and a reconnect) and wait for that processing. A duplicate then
  // shows in the exact assertions that follow instead of arriving after them.
  const replayAfterSend = async (sessionId = SESSION) => {
    await vi.waitFor(() => expect(runtime.sessionSnapshot(sessionId)).toMatchObject({ items: [], sendingId: null }));
    await drain();
    emit({ type: 'session.status', properties: { sessionID: sessionId, status: { type: 'idle' } } });
    connect();
    await drain();
  };

  return { runtime, openCode, dataDir, broadcasts, promptSent, emit, connect, replayAfterSend };
};

/** Every send POST, landed or not: the fake keeps a repeated synthetic id out of `sent`, so `sent` alone hides a duplicate. */
const sendPosts = (openCode, { withPromptId = false } = {}) => openCode.fetchImpl.mock.calls
  .filter(([url, init]) => init?.method === 'POST' && /\/(prompt|command|synthetic)$/.test(new URL(url).pathname))
  .map(([url, init]) => {
    const { pathname } = new URL(url);
    const body = JSON.parse(init.body);
    if (!withPromptId && pathname.endsWith('/prompt')) delete body.id;
    return { path: pathname, body };
  });

const settle = async (ms = 30) => {
  await new Promise((resolve) => setTimeout(resolve, ms));
};

describe('scheduled task items', () => {
  const scheduled = (projectId = 'project-1', overrides = {}) => item({
    scheduledTask: { projectId, taskId: 'task-1' }, sendConfig: {}, ...overrides,
  });

  it('deduplicates project and task across sessions, but not across projects', async () => {
    const { runtime, openCode } = createRuntime();
    openCode.state.active = { [SESSION]: { type: 'running' } };
    await runtime.enqueue(SESSION, DIRECTORY, scheduled());
    await expect(runtime.enqueue('ses_other', DIRECTORY, scheduled())).rejects.toMatchObject({ status: 409 });
    await runtime.enqueue(SESSION, DIRECTORY, scheduled('project-2'));
    expect(runtime.sessionSnapshot(SESSION).items).toHaveLength(2);
    runtime.stop();
    await runtime.flush();
  });

  it('inherits without a model POST and reports sent without waiting for completion', async () => {
    const results = [];
    const { runtime, openCode } = createRuntime({ onScheduledTaskResult: (task, status) => results.push({ task, status }) });
    await runtime.enqueue(SESSION, DIRECTORY, scheduled());
    await vi.waitFor(() => {
      expect(openCode.state.switched).toEqual([]);
      expect(openCode.state.sent).toHaveLength(1);
      expect(openCode.state.sent[0].body).toEqual({
        text: 'follow up', metadata: { source: 'openchamber-schedule', schedule: { id: 'task-1' } },
      });
      expect(runtime.sessionSnapshot(SESSION).items).toEqual([]);
      expect(results).toEqual([{ task: { projectId: 'project-1', taskId: 'task-1' }, status: 'sent' }]);
    });
    runtime.stop();
    await runtime.flush();
  });

  it('applies explicit selection and keeps the existing directory query', async () => {
    const { runtime, openCode } = createRuntime();
    await runtime.enqueue(SESSION, DIRECTORY, scheduled('project-1', { sendConfig: { providerID: 'openai', modelID: 'chosen', agent: 'plan' } }));
    await vi.waitFor(() => expect(openCode.state.switched.map((entry) => entry.body)).toEqual([{ model: { providerID: 'openai', id: 'chosen' } }, { agent: 'plan' }]));
    const promptCall = openCode.fetchImpl.mock.calls.find(([url]) => new URL(url).pathname.endsWith('/prompt'));
    expect(new URL(promptCall[0]).searchParams.get('directory')).toBe(DIRECTORY);
    runtime.stop();
    await runtime.flush();
  });

  it('supports an agent override without switching the target model', async () => {
    const { runtime, openCode } = createRuntime();
    await runtime.enqueue(SESSION, DIRECTORY, scheduled('project-1', { sendConfig: { agent: 'plan' } }));
    await vi.waitFor(() => expect(openCode.state.switched.map((entry) => entry.body)).toEqual([{ agent: 'plan' }]));
    runtime.stop();
    await runtime.flush();
  });

  it('keeps an agent-only override across persistence and restart', async () => {
    const first = createRuntime();
    first.openCode.state.active = { [SESSION]: { type: 'running' } };
    await first.runtime.enqueue(SESSION, DIRECTORY, scheduled('project-1', { sendConfig: { agent: 'plan' } }));
    first.runtime.stop();
    await first.runtime.flush();
    const second = createRuntime({ dataDir: first.dataDir });
    await second.runtime.load();
    expect(second.runtime.sessionSnapshot(SESSION).items[0].sendConfig).toEqual({ agent: 'plan' });
    second.runtime.start();
    await vi.waitFor(() => {
      expect(second.openCode.state.switched.map((entry) => entry.body)).toEqual([{ agent: 'plan' }]);
      expect(second.openCode.state.sent).toHaveLength(1);
    });
    second.runtime.stop();
    await second.runtime.flush();
  });

  it('passes a timer item to the paused-task send guard after restart', async () => {
    const first = createRuntime();
    first.openCode.state.active = { [SESSION]: { type: 'running' } };
    await first.runtime.enqueue(SESSION, DIRECTORY, scheduled('project-1', {
      scheduledTask: { projectId: 'project-1', taskId: 'task-1', scheduled: true },
    }));
    first.runtime.stop();
    await first.runtime.flush();

    const second = createRuntime({
      dataDir: first.dataDir,
      beforeScheduledTaskSend: async (_session, _directory, item) => {
        if (item.scheduledTask.scheduled) throw Object.assign(new Error('Scheduled task is paused'), { statusCode: 409 });
      },
    });
    await second.runtime.load();
    second.runtime.start();
    try {
      await vi.waitFor(() => expect(second.runtime.sessionSnapshot(SESSION).items).toEqual([]));
      expect(second.openCode.state.sent).toEqual([]);
    } finally {
      second.runtime.stop();
      await second.runtime.flush();
    }
  });

  const routeTo = (category) => async ({ checkAgent }) => {
    await checkAgent?.(category ?? 'build');
    return { model: { providerID: 'openai', id: 'gpt-6-astra' }, agent: category ?? 'build', decision: { agent: category } };
  };
  const routeToPlan = routeTo('plan');
  const AUTO = { providerID: 'openchamber', modelID: 'auto', agent: 'build' };

  it('drops a scheduled Auto item whose routed agent is refused before switching the session to it', async () => {
    const results = [];
    const checked = [];
    const { runtime, openCode } = createRuntime({
      resolveAutoSelection: routeToPlan,
      beforeScheduledTaskSend: async (_session, _directory, queued) => {
        checked.push(queued.sendConfig.agent);
        if (queued.sendConfig.agent === 'plan') throw Object.assign(new Error("Agent 'plan' is not available in this task's project"), { statusCode: 422 });
      },
      onScheduledTaskResult: (_task, status) => results.push(status),
    });
    await runtime.enqueue(SESSION, DIRECTORY, scheduled('project-1', { sendConfig: AUTO }));
    await vi.waitFor(() => expect(results).toEqual(['failed']));
    expect(checked).toEqual([undefined, 'plan']);
    expect(openCode.state.switched).toEqual([]);
    expect(sendPosts(openCode)).toEqual([]);
    runtime.stop();
    await runtime.flush();
  });

  it.each([
    ['sends on the routed agent when the pinned one is gone', 'plan', [undefined, 'plan'], 'sent'],
    ['refuses the pinned agent Auto keeps when the project lacks it', null, [undefined, 'build'], 'failed'],
  ])('a scheduled Auto item %s', async (_label, category, expected, status) => {
    const results = [];
    const checked = [];
    const { runtime, openCode } = createRuntime({
      resolveAutoSelection: routeTo(category),
      beforeScheduledTaskSend: async (_session, _directory, queued) => {
        checked.push(queued.sendConfig.agent);
        if (queued.sendConfig.agent === 'build') throw Object.assign(new Error("Agent 'build' is not available in this task's project"), { statusCode: 422 });
      },
      onScheduledTaskResult: (_task, result) => results.push(result),
    });
    await runtime.enqueue(SESSION, DIRECTORY, scheduled('project-1', { sendConfig: AUTO }));
    await vi.waitFor(() => expect(results).toEqual([status]));
    expect(checked).toEqual(expected);
    expect(sendPosts(openCode)).toHaveLength(status === 'sent' ? 1 : 0);
    runtime.stop();
    await runtime.flush();
  });

  const createRouter = (openCode, choices) => {
    const config = resolveEffectiveConfig(null);
    config.enabled = true;
    config.fallback = { model: { providerID: 'anthropic', modelID: 'claude-sonnet-5' } };
    config.categories = config.categories.map((c) => (c.id === 'hard' ? { ...c, model: { providerID: 'openai', modelID: 'gpt-6-astra' }, agent: 'plan' } : c));
    const store = { ...createRoutingStore({ dataDir: '/unused' }), readConfig: async () => config, readToken: async () => 'key' };
    return createRoutingRuntime({
      dataDir: '/unused', buildOpenCodeUrl: () => 'http://opencode.test/', getOpenCodeAuthHeaders: () => ({}), broadcastGlobalUiEvent: () => undefined, store,
      jev: { ask: async () => {
        const choice = await choices.shift();
        if (!choice) throw new Error('Jev down');
        return { answers: { category: { choice, confidence: 0.95 } }, ms: 1 };
      } },
      readProviderKeys: () => ({ zenKey: null, openrouterKey: null, vercelKey: null, geminiKey: null }),
      enterpriseMode: () => false, readPinnedEndpoint: () => null, listCatalogModels: async () => [], readConfigEntries: async () => [],
      readSessionHistory: async () => ({ history: [], lastAnswer: null }),
      readSessionAgent: async () => agentSwitches(openCode).at(-1) ?? 'build',
    });
  };
  const agentSwitches = (openCode) => openCode.state.switched.filter((entry) => entry.path.endsWith('/agent')).map((entry) => entry.body.agent);

  it.each([
    ['no category names an agent', 'trivial'],
    ['the classifier fails', null],
  ])('goes back to the agent from before Auto after refusing a scheduled pin when %s', async (_label, scheduledChoice) => {
    const results = [];
    const openCode = createOpenCode();
    const router = createRouter(openCode, ['hard', scheduledChoice, 'trivial']);
    const { runtime } = createRuntime({
      openCode,
      resolveAutoSelection: router.resolveAutoSelection,
      beforeScheduledTaskSend: async (_session, _directory, queued) => {
        if (queued.sendConfig.agent === 'ghost') throw Object.assign(new Error("Agent 'ghost' is not available in this task's project"), { statusCode: 422 });
      },
      onScheduledTaskResult: (_task, status) => results.push(status),
    });
    await runtime.enqueue(SESSION, DIRECTORY, item({ sendConfig: AUTO }));
    await vi.waitFor(() => expect(sendPosts(openCode)).toHaveLength(1));
    await runtime.enqueue(SESSION, DIRECTORY, scheduled('project-1', { sendConfig: { ...AUTO, agent: 'ghost' } }));
    await vi.waitFor(() => expect(results).toEqual(['failed']));
    await runtime.enqueue(SESSION, DIRECTORY, item({ sendConfig: { ...AUTO, agent: 'plan' } }));
    await vi.waitFor(() => expect(sendPosts(openCode)).toHaveLength(2));
    expect(agentSwitches(openCode)).toEqual(['plan', 'build']);
    runtime.stop();
    await runtime.flush();
  });

  it.each([
    ['pins an agent', { agent: 'build' }],
    ['names no agent', { agent: undefined }],
  ])('cancels a scheduled Auto item that %s when its task is paused and resumed during classification', async (_label, selection) => {
    const results = [];
    const openCode = createOpenCode();
    let classify;
    const choices = ['hard', new Promise((resolve) => { classify = resolve; }), 'trivial', 'trivial'];
    const { runtime } = createRuntime({
      openCode,
      resolveAutoSelection: createRouter(openCode, choices).resolveAutoSelection,
      beforeScheduledTaskSend: async () => undefined,
      onScheduledTaskResult: (_task, status, cause) => results.push([status, cause]),
    });
    await runtime.enqueue(SESSION, DIRECTORY, item({ sendConfig: AUTO }));
    await vi.waitFor(() => expect(sendPosts(openCode)).toHaveLength(1));
    await runtime.enqueue(SESSION, DIRECTORY, scheduled('project-1', { sendConfig: { ...AUTO, ...selection } }));
    await vi.waitFor(() => expect(choices).toHaveLength(2));
    await runtime.cancelScheduledTask('project-1', 'task-1');
    classify('trivial');
    await vi.waitFor(() => expect(results).toEqual([['failed', 'Scheduled task was cancelled']]));
    expect(sendPosts(openCode)).toHaveLength(1);
    expect(agentSwitches(openCode)).toEqual(['plan']);
    await runtime.enqueue(SESSION, DIRECTORY, item({ sendConfig: { ...AUTO, agent: 'plan' } }));
    await vi.waitFor(() => expect(sendPosts(openCode)).toHaveLength(2));
    expect(agentSwitches(openCode)).toEqual(['plan', 'build']);
    await runtime.enqueue(SESSION, DIRECTORY, scheduled('project-1', { sendConfig: AUTO }));
    await vi.waitFor(() => expect(results.at(-1)).toEqual(['sent', undefined]));
    runtime.stop();
    await runtime.flush();
  });

  it.each([
    ['after the agent switch', null],
    ['while a switch fails in a way that would be retried', /\/agent$/],
  ])('sends nothing for a scheduled item cancelled %s', async (_label, failNext) => {
    const results = [];
    const { runtime, openCode } = createRuntime({
      resolveAutoSelection: routeToPlan,
      onScheduledTaskResult: (_task, status) => results.push(status),
      retryDelayMs: () => 0,
    });
    openCode.state.failNext = failNext;
    openCode.state.onPost = (pathname) => { if (pathname.endsWith('/agent')) void runtime.cancelScheduledTask('project-1', 'task-1'); };
    await runtime.enqueue(SESSION, DIRECTORY, scheduled('project-1', { sendConfig: AUTO }));
    await vi.waitFor(() => expect(results).toEqual(['failed']));
    expect(runtime.sessionSnapshot(SESSION).items).toEqual([]);
    expect(sendPosts(openCode)).toEqual([]);
    runtime.stop();
    await runtime.flush();
  });

  it('sends a chat item on the agent Auto routed it to without the scheduled check', async () => {
    const beforeScheduledTaskSend = vi.fn();
    const { runtime, openCode } = createRuntime({ resolveAutoSelection: routeToPlan, beforeScheduledTaskSend });
    await runtime.enqueue(SESSION, DIRECTORY, item({ sendConfig: AUTO }));
    await vi.waitFor(() => expect(sendPosts(openCode)).toHaveLength(1));
    expect(beforeScheduledTaskSend).not.toHaveBeenCalled();
    expect(openCode.state.switched.filter((entry) => entry.path.endsWith('/agent')).map((entry) => entry.body.agent)).toEqual(['plan']);
    runtime.stop();
    await runtime.flush();
  });

  it.each([404, 409, 422])('drops a target refusal %s without holding ordinary items behind it', async (statusCode) => {
    const results = [];
    const { runtime, openCode } = createRuntime({
      beforeScheduledTaskSend: async () => { throw Object.assign(new Error('Scheduled target is unavailable'), { statusCode }); },
      onScheduledTaskResult: (_task, status) => results.push(status),
    });
    await runtime.enqueue(SESSION, DIRECTORY, scheduled());
    await runtime.enqueue(SESSION, DIRECTORY, item({ text: 'ordinary' }));
    await vi.waitFor(() => {
      expect(results).toEqual(['failed']);
      expect(openCode.state.sent[0].body.text).toBe('ordinary');
    });
    runtime.stop();
    await runtime.flush();
  });

  it.each([
    { operation: 'prompt', status: 500 },
    { operation: 'model', status: 500 },
    { operation: 'model', status: 404 },
    { operation: 'model', status: 409 },
    { operation: 'target lookup', status: 503 },
  ])('retries a scheduled $operation failure $status and reports why the prompt waits', async ({ operation, status }) => {
    const results = [];
    let checks = 0;
    const { runtime, openCode, emit } = createRuntime({
      retryDelayMs: () => 100,
      beforeScheduledTaskSend: async () => {
        checks += 1;
        if (operation === 'target lookup' && checks === 1) throw Object.assign(new Error('upstream unavailable'), { statusCode: 503 });
      },
      onScheduledTaskResult: (_task, status) => results.push(status),
    });
    runtime.start();
    openCode.state.failStatus = status;
    if (operation === 'prompt') openCode.state.failNext = /\/prompt$/;
    if (operation === 'model') openCode.state.failNext = /\/model$/;
    await runtime.enqueue(SESSION, DIRECTORY, operation === 'model'
      ? scheduled('project-1', { sendConfig: { providerID: 'openai', modelID: 'chosen' } })
      : scheduled());
    await runtime.enqueue(SESSION, DIRECTORY, item({ text: 'ordinary' }));
    await settle();
    expect(runtime.sessionSnapshot(SESSION).items).toHaveLength(2);
    expect(results).toEqual(['queued']);
    expect(openCode.state.sent).toEqual([]);
    await expect(runtime.enqueue(SESSION, DIRECTORY, scheduled())).rejects.toMatchObject({ status: 409 });
    await vi.waitFor(() => {
      expect(checks).toBe(2);
      expect(results).toEqual(['queued', 'sent']);
      expect(openCode.state.sent.map((entry) => entry.body.text)).toEqual(['follow up']);
    });
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.sent.map((entry) => entry.body.text)).toEqual(['follow up', 'ordinary']));
    runtime.stop();
    await runtime.flush();
  });

  it('gives up on a scheduled prompt after the attempt limit and sends the message behind it', async () => {
    const results = [];
    const { runtime, openCode } = createRuntime({
      retryDelayMs: () => 5,
      scheduledMaxAttempts: 3,
      onScheduledTaskResult: (_task, status, cause) => results.push({ status, cause }),
    });
    openCode.state.onPost = (pathname, body) => {
      if (pathname.endsWith('/prompt') && body.text === 'follow up') openCode.state.failNext = /\/prompt$/;
    };
    await runtime.enqueue(SESSION, DIRECTORY, scheduled());
    await runtime.enqueue(SESSION, DIRECTORY, item({ text: 'ordinary' }));
    await vi.waitFor(() => expect(openCode.state.sent.map((entry) => entry.body.text)).toEqual(['ordinary']));
    expect(results.map((entry) => entry.status)).toEqual(['queued', 'queued', 'failed']);
    expect(results.at(-1).cause).toContain('/prompt failed with 500');
    expect(runtime.sessionSnapshot(SESSION).items).toEqual([]);
    runtime.stop();
    await runtime.flush();
  });

  it('keeps retrying an ordinary message past the scheduled attempt limit', async () => {
    const { runtime, openCode } = createRuntime({ retryDelayMs: () => 5, scheduledMaxAttempts: 2 });
    let failures = 0;
    openCode.state.onPost = (pathname) => {
      if (pathname.endsWith('/prompt') && failures < 4) {
        failures += 1;
        openCode.state.failNext = /\/prompt$/;
      }
    };
    await runtime.enqueue(SESSION, DIRECTORY, item({ text: 'ordinary' }));
    await vi.waitFor(() => expect(openCode.state.sent.map((entry) => entry.body.text)).toEqual(['ordinary']));
    expect(failures).toBe(4);
    runtime.stop();
    await runtime.flush();
  });

  it.each([
    { recovers: true, expected: ['queued', 'queued', 'sent'] },
    { recovers: false, expected: ['queued', 'queued', 'failed'] },
  ])('waits a bounded time for an OpenCode that does not answer, recovers=$recovers', async ({ recovers, expected }) => {
    const results = [];
    const openCode = createOpenCode();
    const answer = openCode.fetchImpl;
    let down = true;
    let lookups = 0;
    openCode.fetchImpl = vi.fn(async (...args) => {
      if (down) throw new TypeError('fetch failed');
      return answer(...args);
    });
    const { runtime } = createRuntime({
      openCode,
      retryDelayMs: () => 5,
      scheduledMaxAttempts: 3,
      validateScheduledTaskTarget: async () => {
        lookups += 1;
        if (recovers && lookups === 2) down = false;
        if (down) throw Object.assign(new Error('OpenCode port is not available'), { statusCode: 503 });
      },
      onScheduledTaskResult: (_task, status, cause) => results.push({ status, cause }),
    });
    await runtime.enqueue(SESSION, DIRECTORY, scheduled());
    await vi.waitFor(() => expect(results.map((entry) => entry.status)).toEqual(expected));
    expect(results[0].cause).toBe('OpenCode port is not available');
    expect(openCode.state.sent.map((entry) => entry.body.text)).toEqual(recovers ? ['follow up'] : []);
    expect(runtime.sessionSnapshot(SESSION).items).toEqual([]);
    runtime.stop();
    await runtime.flush();
  });

  it('rejects scheduled takes, leaves them in bulk take, and allows reorder and remove', async () => {
    const results = [];
    const { runtime, openCode } = createRuntime({ onScheduledTaskResult: (task, status) => results.push({ task, status }) });
    openCode.state.active = { [SESSION]: { type: 'running' } };
    const first = await runtime.enqueue(SESSION, DIRECTORY, scheduled());
    const ordinary = await runtime.enqueue(SESSION, DIRECTORY, item());
    const second = await runtime.enqueue(SESSION, DIRECTORY, scheduled('project-1', { scheduledTask: { projectId: 'project-1', taskId: 'task-2' } }));
    await runtime.reorder(SESSION, [second.itemId, ordinary.itemId, first.itemId]);
    await expect(runtime.take(SESSION, first.itemId)).rejects.toMatchObject({ status: 409 });
    expect((await runtime.takeAll(SESSION)).items.map((entry) => entry.id)).toEqual([ordinary.itemId]);
    expect(runtime.sessionSnapshot(SESSION).items.map((entry) => entry.id)).toEqual([second.itemId, first.itemId]);
    expect(results).toEqual([]);
    await runtime.remove(SESSION, second.itemId);
    expect(results).toEqual([{ task: { projectId: 'project-1', taskId: 'task-2' }, status: 'cancelled' }]);
    runtime.stop();
    await runtime.flush();
  });

  it('ignores creation-only policy fields on stored scheduled provenance', () => {
    const parsed = parseQueuedItemInput(scheduled('project-1', {
      scheduledTask: { projectId: 'project-1', taskId: 'task-1', goalEnabled: true, goalTokenBudget: 5000, permissionAutoAccept: true },
    }));
    expect(parsed.scheduledTask).toEqual({ projectId: 'project-1', taskId: 'task-1' });
  });

  it('cancels only the requested task and survives a restart with provenance', async () => {
    const results = [];
    const first = createRuntime({ onScheduledTaskResult: (_task, status) => results.push(status) });
    first.openCode.state.active = { [SESSION]: { type: 'running' } };
    await first.runtime.enqueue(SESSION, DIRECTORY, scheduled());
    await first.runtime.enqueue(SESSION, DIRECTORY, item());
    first.runtime.stop();
    await first.runtime.flush();
    const second = createRuntime({ dataDir: first.dataDir, onScheduledTaskResult: (_task, status) => results.push(status) });
    await second.runtime.load();
    expect(second.runtime.sessionSnapshot(SESSION).items[0].scheduledTask).toEqual({ projectId: 'project-1', taskId: 'task-1' });
    await second.runtime.cancelScheduledTask('project-1', 'task-1');
    expect(second.runtime.sessionSnapshot(SESSION).items).toHaveLength(1);
    expect(results).toEqual(['cancelled']);
    second.runtime.stop();
    await second.runtime.flush();
  });
});

describe('queued model', () => {
  it('keeps a queued compaction off the active turn and applies its captured model at the idle boundary', async () => {
    const { runtime, openCode, emit } = createRuntime();
    runtime.start();
    openCode.state.active = { [SESSION]: { type: 'running' } };
    await runtime.enqueue(SESSION, DIRECTORY, item({
      action: 'compact', content: '/compact', text: '',
      actionSelection: 'captured',
      sendConfig: { providerID: 'openai', modelID: 'gpt-picked', variant: 'high' },
    }));
    await settle();
    expect(openCode.state.switched).toEqual([]);
    expect(openCode.state.sent).toEqual([]);

    openCode.state.active = {};
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION).items).toEqual([]));
    expect(openCode.state.switched).toEqual([{
      path: `/api/session/${SESSION}/model`,
      body: { model: { providerID: 'openai', id: 'gpt-picked', variant: 'high' } },
    }]);
    expect(openCode.state.sent).toEqual([{
      path: `/api/session/${SESSION}/compact`, body: { id: expect.stringMatching(/^msg_/), delivery: 'queue' },
    }]);
  });

  it('keeps the session model another client selected while a displayed-only compact waits', async () => {
    const { runtime, openCode, emit } = createRuntime();
    runtime.start();
    openCode.state.active = { [SESSION]: { type: 'running' } };
    await runtime.enqueue(SESSION, DIRECTORY, item({
      action: 'compact', content: '/compact', text: '', sendConfig: undefined,
    }));
    // Another client changes the session from A to B while this action waits.
    openCode.state.active = {};
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION).items).toEqual([]));

    expect(openCode.state.switched).toEqual([]);
    expect(openCode.state.sent).toEqual([{
      path: `/api/session/${SESSION}/compact`,
      body: { id: expect.stringMatching(/^msg_/), delivery: 'queue' },
    }]);
  });

  it('restores a queued compaction after restart and retries with the same persisted action id', async () => {
    const dataDir = makeDataDir();
    const first = createRuntime({ dataDir });
    first.openCode.state.active = { [SESSION]: { type: 'running' } };
    await first.runtime.enqueue(SESSION, DIRECTORY, item({ action: 'compact', content: '/compact', text: '', sendConfig: undefined }));
    await first.runtime.flush();
    first.runtime.stop();

    const compactBodies = [];
    const second = createRuntime({ dataDir, retryDelayMs: () => 60_000 });
    second.openCode.state.onPost = (pathname, body) => {
      if (pathname.endsWith('/compact')) compactBodies.push(body);
    };
    second.openCode.state.failNext = /\/compact$/;
    second.runtime.start();
    second.connect();
    await vi.waitFor(() => expect(compactBodies).toHaveLength(1));
    expect(second.runtime.sessionSnapshot(SESSION).items).toHaveLength(1);
    expect(second.openCode.state.sent).toEqual([]);

    second.connect();
    await vi.waitFor(() => expect(compactBodies).toHaveLength(2));
    await vi.waitFor(() => expect(second.runtime.sessionSnapshot(SESSION).items).toEqual([]));
    expect(compactBodies[0].id).toMatch(/^msg_/);
    expect(compactBodies[1]).toEqual(compactBodies[0]);
    expect(second.openCode.state.sent).toEqual([{ path: `/api/session/${SESSION}/compact`, body: { id: expect.stringMatching(/^msg_/), delivery: 'queue' } }]);
    expect(second.openCode.state.sent.every((entry) => !entry.path.endsWith('/prompt') && !entry.path.endsWith('/command'))).toBe(true);
    second.runtime.stop();
  });

  const capturedCompact = () => item({
    action: 'compact', actionSelection: 'captured', content: '/compact', text: '',
    sendConfig: { providerID: 'openai', modelID: 'gpt-picked', variant: 'high' },
  });

  it('settles a compaction that ran while its response was lost, then sends the next message', async () => {
    const { runtime, openCode } = createRuntime({ retryDelayMs: () => 5 });
    runtime.start();
    openCode.state.loseCompactResponse = true;
    await runtime.enqueue(SESSION, DIRECTORY, capturedCompact());
    await runtime.enqueue(SESSION, DIRECTORY, item());

    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION).items).toEqual([]));
    expect(openCode.state.compactions).toBe(1);
    expect(openCode.state.sent.map(({ path: sentPath }) => sentPath.split('/').at(-1))).toEqual(['compact', 'prompt']);
    expect(openCode.state.switched.filter(({ body }) => body.model?.id === 'gpt-picked')).toHaveLength(1);
    runtime.stop();
  });

  it.each(['recordedCompactions', 'pendingCompactions'])('settles a compaction admitted before a server restart (%s)', async (where) => {
    const first = createRuntime({ retryDelayMs: () => 60_000 });
    first.runtime.start();
    first.openCode.state.loseCompactResponse = true;
    await first.runtime.enqueue(SESSION, DIRECTORY, capturedCompact());
    await first.runtime.enqueue(SESSION, DIRECTORY, item());
    await vi.waitFor(() => expect(first.openCode.state.compactions).toBe(1));
    first.runtime.stop();
    await first.runtime.flush();

    const second = createRuntime({ dataDir: first.dataDir });
    second.openCode.state[where] = new Set([first.openCode.state.sent[0].body.id]);
    second.runtime.start();
    second.connect();
    await vi.waitFor(() => expect(second.openCode.state.sent.map(({ path: sentPath }) => sentPath.split('/').at(-1))).toEqual(['prompt']));
    await vi.waitFor(() => expect(second.runtime.sessionSnapshot(SESSION).items).toEqual([]));
    expect(second.openCode.state.compactions).toBe(0);
    expect(second.openCode.state.switched.some(({ body }) => body.model?.id === 'gpt-picked')).toBe(false);
    second.runtime.stop();
  });

  it('never repeats a compaction it cannot look up, and stops holding later messages', async () => {
    const { runtime, openCode } = createRuntime({ retryDelayMs: () => 5, scheduledMaxAttempts: 3 });
    runtime.start();
    openCode.state.loseCompactResponse = true;
    openCode.state.failCompactLookup = true;
    await runtime.enqueue(SESSION, DIRECTORY, capturedCompact());
    await runtime.enqueue(SESSION, DIRECTORY, item());

    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION).items).toEqual([]));
    expect(openCode.state.sent.map(({ path: sentPath }) => sentPath.split('/').at(-1))).toEqual(['compact', 'prompt']);
    expect(openCode.state.switched.filter(({ body }) => body.model?.id === 'gpt-picked')).toHaveLength(1);
    runtime.stop();
  });

  it('[issue-7456] a model and agent the composer only showed leave the session on its own', async () => {
    const { runtime, openCode, emit, replayAfterSend } = createRuntime();
    runtime.start();
    openCode.state.active = { [SESSION]: { type: 'running' } };
    await runtime.enqueue(SESSION, DIRECTORY, item({
      content: 'shown', text: 'shown',
      sendConfig: { providerID: 'openai', modelID: 'gpt-old', agent: 'build', keepSessionModel: true, keepSessionAgent: true },
    }));
    await runtime.enqueue(SESSION, DIRECTORY, item({
      content: 'picked', text: 'picked',
      sendConfig: { providerID: 'openai', modelID: 'gpt-picked', agent: 'plan' },
    }));

    openCode.state.active = {};
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION)).toMatchObject({ items: [expect.anything()], sendingId: null }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(sendPosts(openCode)).toHaveLength(2));
    await replayAfterSend();
    const switched = openCode.state.switched.filter((entry) => entry.path.endsWith('/model'));
    expect(switched.map((entry) => entry.body.model)).toEqual([{ providerID: 'openai', id: 'gpt-picked' }]);
    // [issue-7550] The agent the message box only showed stays off the session too; a picked one still applies.
    expect(openCode.state.switched.filter((entry) => entry.path.endsWith('/agent')).map((entry) => entry.body.agent)).toEqual(['plan']);
  });
});

describe('auto routing', () => {
  it('switches a queued prompt and a queued command onto the routed model and agent', async () => {
    const resolveAutoSelection = vi.fn(async ({ model }) => (model?.id === 'auto'
      ? { model: { providerID: 'openai', id: 'gpt-6-astra' }, agent: 'plan', decision: {} }
      : null));
    const { runtime, openCode, emit, replayAfterSend } = createRuntime({ resolveAutoSelection });
    runtime.start();
    openCode.state.active = { [SESSION]: { type: 'running' } };
    openCode.state.commands = [{ name: 'review', template: 'Review $ARGUMENTS' }];
    const auto = { providerID: 'openchamber', modelID: 'auto', agent: 'build' };
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'plain', text: 'plain', sendConfig: auto }));
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: '/review src', text: '/review src', sendConfig: auto }));

    openCode.state.active = {};
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION)).toMatchObject({ items: [expect.anything()], sendingId: null }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => {
      // v2 carries no model in a prompt body: the session is switched first.
      const switched = openCode.state.switched.filter((entry) => entry.path.endsWith('/model'));
      expect(switched.map((entry) => entry.body.model)).toEqual([
        { providerID: 'openai', id: 'gpt-6-astra' },
        { providerID: 'openai', id: 'gpt-6-astra' },
      ]);
      expect(openCode.state.switched.filter((entry) => entry.path.endsWith('/agent')).map((entry) => entry.body.agent))
        .toEqual(['plan', 'plan']);
      expect(resolveAutoSelection).toHaveBeenCalledTimes(2);
      expect(resolveAutoSelection.mock.calls[0][0]).toMatchObject({ sessionId: SESSION, directory: DIRECTORY, requestText: 'plain' });
    });
    await replayAfterSend();
    expect(sendPosts(openCode).map((entry) => entry.path)).toEqual([`/api/session/${SESSION}/prompt`, `/api/session/${SESSION}/command`]);
    expect(resolveAutoSelection).toHaveBeenCalledTimes(2);
  });

  it('tells the classifier about an image attached to a queued send', async () => {
    const resolveAutoSelection = vi.fn(async () => null);
    const { runtime, openCode, emit } = createRuntime({ resolveAutoSelection });
    runtime.start();
    openCode.state.active = { [SESSION]: { type: 'running' } };
    const auto = { providerID: 'openchamber', modelID: 'auto', agent: 'build' };
    const image = { id: 'a', filename: 'shot.png', mimeType: 'image/png', size: 1, source: 'local', dataUrl: 'data:image/png;base64,AAAA' };
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: "what's wrong?", text: "what's wrong?", attachments: [image], sendConfig: auto }));

    openCode.state.active = {};
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(resolveAutoSelection.mock.calls[0][0].requestText).toBe("what's wrong?\n\n[The user attached an image: shot.png]"));
  });
});

describe('parseQueuedItemInput', () => {
  it('rejects an item the server could not deliver later', () => {
    expect(() => parseQueuedItemInput({ content: 'x' })).toThrow(TypeError);
    expect(() => parseQueuedItemInput(item({ content: '', text: '' }))).toThrow(TypeError);
    expect(() => parseQueuedItemInput(item({ attachments: [{ filename: 'a.png' }] }))).toThrow(TypeError);
  });

  it('keeps delivery fields and trims blank edges of the content', () => {
    const parsed = parseQueuedItemInput(item({ content: '\n\nhello\n', text: 'hello', agentMention: 'reviewer' }));
    expect(parsed).toEqual({
      content: 'hello',
      text: 'hello',
      agentMention: 'reviewer',
      attachments: [],
      context: [],
      sendConfig: { providerID: 'anthropic', modelID: 'claude', agent: 'build' },
    });
  });

  it('keeps captured context and rejects a malformed part', () => {
    const context = [
      { kind: 'context', text: 'Comment on `a.ts`', metadata: { openchamberContext: { kind: 'code-comment' } }, instructions: '' },
      { kind: 'instruction', text: 'use the skill' },
      { kind: 'synthetic', text: 'conflict payload' },
    ];
    expect(parseQueuedItemInput(item({ context })).context).toEqual([
      { kind: 'context', text: 'Comment on `a.ts`', metadata: { openchamberContext: { kind: 'code-comment' } } },
      { kind: 'instruction', text: 'use the skill' },
      { kind: 'synthetic', text: 'conflict payload' },
    ]);
    expect(() => parseQueuedItemInput(item({ context: [{ kind: 'context', text: 'no metadata' }] }))).toThrow(TypeError);
    expect(() => parseQueuedItemInput(item({ context: [{ kind: 'other', text: 'x' }] }))).toThrow(TypeError);
    expect(parseQueuedItemInput(item({ context })).context[0].metadata).toBe(context[0].metadata);
  });

  it('accepts an item that is only context', () => {
    const parsed = parseQueuedItemInput(item({ content: '', text: '', context: [{ kind: 'synthetic', text: 'just context' }] }));
    expect(parsed.text).toBe('');
    expect(parsed.context).toHaveLength(1);
  });

  it('keeps a goal captured with the message and rejects one it could not start', () => {
    expect(parseQueuedItemInput(item({ goal: { tokenBudget: null } })).goal).toEqual({ tokenBudget: null });
    expect(parseQueuedItemInput(item({ goal: { objective: ' the plan ', tokenBudget: 5000 } })).goal)
      .toEqual({ objective: 'the plan', tokenBudget: 5000 });
    expect(parseQueuedItemInput(item()).goal).toBeUndefined();
    expect(() => parseQueuedItemInput(item({ goal: { tokenBudget: -1 } }))).toThrow(TypeError);
    expect(() => parseQueuedItemInput(item({ goal: 'yes' }))).toThrow(TypeError);
    expect(() => parseQueuedItemInput(item({ content: '', text: '', context: [{ kind: 'synthetic', text: 'x' }], goal: { tokenBudget: null } }))).toThrow(TypeError);
  });
});

describe('a message queued as a goal', () => {
  const previousDataDir = process.env.OPENCHAMBER_DATA_DIR;
  afterEach(() => {
    if (previousDataDir === undefined) delete process.env.OPENCHAMBER_DATA_DIR;
    else process.env.OPENCHAMBER_DATA_DIR = previousDataDir;
  });

  it('starts the goal when that message goes out, not with the message before it', async () => {
    const goalsDataDir = makeDataDir();
    process.env.OPENCHAMBER_DATA_DIR = goalsDataDir;
    const persisted = [];
    const { runtime, openCode, emit, replayAfterSend } = createRuntime({
      persistSessionGoal: async (sessionID, directory, goal) => {
        persisted.push({ sessionID, directory, goal, sentBefore: openCode.state.sent.length });
      },
    });
    runtime.start();
    openCode.state.active = { [SESSION]: { type: 'running' } };
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'plain first', text: 'plain first' }));
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'build the parser', text: 'build the parser', goal: { tokenBudget: 5000 } }));
    expect(runtime.sessionSnapshot(SESSION).items.map((entry) => entry.goal)).toEqual([undefined, { tokenBudget: 5000 }]);

    openCode.state.active = {};
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    // The first send is done once only the goal message is left and nothing is in flight.
    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION)).toMatchObject({ items: [expect.anything()], sendingId: null }));
    expect(openCode.state.sent.map((entry) => entry.body.text)).toEqual(['plain first']);
    expect(persisted).toEqual([]);

    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'busy' } } });
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    // Arming the goal writes its objective file first, which can outlast a fixed settle on a loaded machine.
    await vi.waitFor(() => expect(openCode.state.sent).toHaveLength(3), { timeout: 10_000 });
    await replayAfterSend();

    expect(sendPosts(openCode)).toHaveLength(3);
    expect(persisted).toHaveLength(1);
    expect(persisted[0]).toMatchObject({
      sessionID: SESSION,
      directory: DIRECTORY,
      goal: { status: 'active', objectiveFile: true, tokenBudget: 5000 },
      sentBefore: 1,
    });
    expect(fs.readFileSync(path.join(goalsDataDir, 'goals', `${SESSION}.md`), 'utf8')).toBe('build the parser');
    // The briefing goes ahead of the message, as for a scheduled goal.
    expect(openCode.state.sent.slice(1).map((entry) => [entry.path, entry.body])).toEqual([
      [`/api/session/${SESSION}/synthetic`, { id: expect.stringMatching(/^msg_/), text: expect.stringContaining('Goal mode is active'), resume: false }],
      [`/api/session/${SESSION}/prompt`, { text: 'build the parser' }],
    ]);
    expect(openCode.state.sent[1].body.text).toContain('A token budget of 5000 tokens');
  });

  it('admits nothing when the goal cannot be saved, so a retry cannot duplicate the context', async () => {
    process.env.OPENCHAMBER_DATA_DIR = makeDataDir();
    const { runtime, openCode, emit } = createRuntime({
      retryDelayMs: () => 60_000,
      persistSessionGoal: async () => { throw new Error('metadata store down'); },
    });
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item({ context: [{ kind: 'synthetic', text: 'attached' }], goal: { tokenBudget: null } }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await settle();
    expect(openCode.state.sent).toEqual([]);
    expect(runtime.sessionSnapshot(SESSION).items).toHaveLength(1);
  });

  it('uses the objective the arming flow supplied', async () => {
    process.env.OPENCHAMBER_DATA_DIR = makeDataDir();
    const persisted = [];
    const { runtime, emit } = createRuntime({
      persistSessionGoal: async (_sessionID, _directory, goal) => { persisted.push(goal); },
    });
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'Implement this plan: X', text: 'Implement this plan: X', goal: { objective: 'the whole plan', tokenBudget: null } }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => {
      expect(runtime.sessionSnapshot(SESSION).items).toEqual([]);
      expect(persisted).toHaveLength(1);
    }, { timeout: 10_000 });
    expect(fs.readFileSync(path.join(process.env.OPENCHAMBER_DATA_DIR, 'goals', `${SESSION}.md`), 'utf8')).toBe('the whole plan');
    runtime.stop();
    await runtime.flush();
  });
});

describe('message queue runtime', () => {
  it.each(['constructor', 'toString'])('delivers an idle session named %s despite inherited active-map members', async (sessionId) => {
    const { runtime, openCode } = createRuntime();
    runtime.start();
    await runtime.enqueue(sessionId, DIRECTORY, item());
    await vi.waitFor(() => {
      expect(openCode.state.sent).toHaveLength(1);
      expect(openCode.state.sent[0].path).toBe(`/api/session/${sessionId}/prompt`);
      expect(runtime.sessionSnapshot(sessionId).items).toEqual([]);
    });
    runtime.stop();
    await runtime.flush();
  });

  it('delivers the head of the queue when the session goes idle, in order', async () => {
    const { runtime, openCode, emit, promptSent, broadcasts, replayAfterSend } = createRuntime();
    runtime.start();
    openCode.state.active = { [SESSION]: { type: 'running' } };

    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'first', text: 'first' }));
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'second', text: 'second' }));
    await settle();
    expect(openCode.state.sent).toHaveLength(0);

    openCode.state.active = {};
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => {
      expect(openCode.state.sent).toHaveLength(1);
      expect(openCode.state.sent[0].path).toBe(`/api/session/${SESSION}/prompt`);
      // v2 selects model and agent on the session, so the prompt carries text
      // and attachments only.
      expect(openCode.state.sent[0].body).toEqual({ text: 'first' });
      expect(promptSent).toEqual([SESSION]);
      expect(runtime.sessionSnapshot(SESSION).items.map((entry) => entry.content)).toEqual(['second']);
      // Clients learned about the in-flight item and then the removal.
      expect(broadcasts.at(-1)).toMatchObject({
        type: 'openchamber:message-queue.updated',
        properties: { session: { sessionId: SESSION, sendingId: null } },
      });
    });

    // The next turn: busy, then idle again — the second message goes out.
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'busy' } } });
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => {
      expect(openCode.state.sent).toHaveLength(2);
      expect(runtime.sessionSnapshot(SESSION).items).toEqual([]);
    });
    await replayAfterSend();
    expect(sendPosts(openCode).map((entry) => entry.body.text)).toEqual(['first', 'second']);
    expect(promptSent).toEqual([SESSION, SESSION]);
  });

  it('delivers a message queued while busy to the directory the session moved to, once', async () => {
    const { runtime, openCode, emit, broadcasts } = createRuntime();
    runtime.start();
    openCode.state.active = { [SESSION]: { type: 'running' } };
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'after the move', text: 'after the move' }));
    await settle();
    expect(openCode.state.sent).toHaveLength(0);

    emit({ type: 'session.updated', properties: { sessionID: SESSION, info: { id: SESSION, directory: '/repo/moved', projectID: 'project-1' } } });
    await runtime.flush();
    expect(runtime.sessionSnapshot(SESSION).directory).toBe('/repo/moved');
    expect(broadcasts.at(-1)).toMatchObject({
      properties: { session: { sessionId: SESSION, directory: '/repo/moved', items: [{ content: 'after the move' }] } },
    });

    openCode.state.active = {};
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await settle();

    expect(openCode.state.sent).toHaveLength(1);
    expect(openCode.state.sent[0].body).toEqual({ text: 'after the move' });
    const promptUrls = openCode.fetchImpl.mock.calls
      .map(([url]) => new URL(url))
      .filter((url) => url.pathname === `/api/session/${SESSION}/prompt`);
    expect(promptUrls.map((url) => url.searchParams.get('directory'))).toEqual(['/repo/moved']);
    expect(runtime.sessionSnapshot(SESSION)).toMatchObject({ directory: '/repo/moved', items: [], sendingId: null });

    // A later idle finds nothing left to send.
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'busy' } } });
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await settle();
    expect(openCode.state.sent).toHaveLength(1);
  });

  it('a session update without a projectID does not move the queue', async () => {
    const { runtime, emit } = createRuntime();
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item());

    emit({ type: 'session.updated', properties: { sessionID: SESSION, info: { id: SESSION, directory: '/repo/elsewhere', title: 'Renamed' } } });

    expect(runtime.sessionSnapshot(SESSION).directory).toBe(DIRECTORY);
    runtime.stop();
    await runtime.flush();
  });

  it('sends the queued message to an idle parent while its background subagents run', async () => {
    const { runtime, openCode, emit } = createRuntime();
    runtime.start();
    // The parent is idle while its subagent and that one's own subagent work.
    openCode.state.children = { [SESSION]: ['ses_child'], ses_child: ['ses_grandchild'] };
    openCode.state.active = { ses_child: { type: 'running' }, ses_grandchild: { type: 'running' } };

    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'next', text: 'next' }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => {
      expect(openCode.state.sent).toHaveLength(1);
      expect(openCode.state.sent[0].body).toEqual({ text: 'next' });
    });
    runtime.stop();
  });

  it('does not send into a running turn even when the status event says idle', async () => {
    const { runtime, openCode, emit } = createRuntime({ now: () => 10_000 });
    runtime.start();
    // Live unfinished turn: created after this runtime started.
    openCode.state.tail = [{ type: 'assistant', time: { created: 10_001 } }];
    await runtime.enqueue(SESSION, DIRECTORY, item());
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await settle();
    expect(openCode.state.sent).toHaveLength(0);

    // The reply completes: that alone drains the queue (a missed idle event
    // must not strand it).
    openCode.state.tail = [{ type: 'assistant', time: { created: 10_001, completed: 10_002 } }];
    emit({ type: 'message.updated', properties: { info: { role: 'assistant', sessionID: SESSION, time: { created: 10_001, completed: 10_002 } } } });
    await vi.waitFor(() => expect(openCode.state.sent).toHaveLength(1));
  });

  it('delivers past an unfinished tail that predates this runtime (dead pre-restart run)', async () => {
    const { runtime, openCode, emit } = createRuntime({ now: () => 10_000 });
    runtime.start();
    // Assistant reply interrupted by a server restart: unfinished, but older
    // than this runtime — no completion event will ever arrive for it, so it
    // must not block a restored queue forever.
    openCode.state.tail = [{ type: 'assistant', time: { created: 1 } }];
    await runtime.enqueue(SESSION, DIRECTORY, item());
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => {
      expect(openCode.state.sent).toHaveLength(1);
      expect(openCode.state.sent[0].path).toBe(`/api/session/${SESSION}/prompt`);
    });
  });

  it('treats an unreachable OpenCode as unknown, not idle', async () => {
    const { runtime, openCode, emit } = createRuntime({ retryDelayMs: () => 10 });
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item());
    openCode.state.failNext = /\/api\/session\/active$/;
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await settle(5);
    expect(openCode.state.sent).toHaveLength(0);
    // Retried after the status fetch recovers.
    await vi.waitFor(() => expect(openCode.state.sent).toHaveLength(1));
  });

  it('keeps a failed item and retries with backoff', async () => {
    const { runtime, openCode, emit, broadcasts, replayAfterSend } = createRuntime({ retryDelayMs: () => 200 });
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item());
    openCode.state.failNext = /\/prompt$/;
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => {
      expect(sendPosts(openCode)).toHaveLength(1);
      expect(runtime.sessionSnapshot(SESSION).sendingId).toBeNull();
    });
    expect(openCode.state.sent).toHaveLength(0);
    expect(runtime.sessionSnapshot(SESSION).items).toHaveLength(1);
    expect(runtime.sessionSnapshot(SESSION).sendingId).toBeNull();
    expect(broadcasts.at(-1).properties.session.sendingId).toBeNull();
    await vi.waitFor(() => {
      expect(openCode.state.sent).toHaveLength(1);
      expect(runtime.sessionSnapshot(SESSION).items).toHaveLength(0);
    });
    await replayAfterSend();
    // The failed attempt and the retry that landed; nothing after.
    expect(sendPosts(openCode)).toHaveLength(2);
    expect(openCode.state.sent).toHaveLength(1);
  });

  it('keeps a queued prompt when the runtime returns an HTML app shell', async () => {
    const { runtime, openCode, emit, promptSent } = createRuntime({ retryDelayMs: () => 1_000 });
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item());
    openCode.state.htmlNext = /prompt$/;
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await settle();

    expect(openCode.state.sent).toHaveLength(0);
    expect(runtime.sessionSnapshot(SESSION).items).toHaveLength(1);
    expect(promptSent).toEqual([]);
    runtime.stop();
  });

  it('keeps a queued command when the runtime returns an HTML app shell', async () => {
    const { runtime, openCode, emit, promptSent } = createRuntime({ retryDelayMs: () => 1_000 });
    runtime.start();
    openCode.state.commands = [{ name: 'review' }];
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: '/review src', text: '/review src' }));
    openCode.state.htmlNext = /command$/;
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await settle();

    expect(openCode.state.sent).toHaveLength(0);
    expect(runtime.sessionSnapshot(SESSION).items).toHaveLength(1);
    expect(promptSent).toEqual([]);
    runtime.stop();
  });

  it('holds delivery briefly after a user abort', async () => {
    const { runtime, openCode, emit } = createRuntime();
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item());
    // v2 reports a user abort as `session.execution.interrupted`, which the
    // translator turns into an aborted `session.idle`.
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    emit({ type: 'session.idle', properties: { sessionID: SESSION, aborted: true, reason: 'user' } });
    await settle(10);
    expect(openCode.state.sent).toHaveLength(0);
    await vi.waitFor(() => expect(openCode.state.sent).toHaveLength(1));
  });

  it('waits while an auto-review holds the session and delivers on release', async () => {
    let held = true;
    const { runtime, openCode, emit, replayAfterSend } = createRuntime({ isDeliveryHeld: (sessionId) => held && sessionId === SESSION });
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item());
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await settle();
    expect(openCode.state.sent).toHaveLength(0);

    held = false;
    runtime.release(SESSION);
    await vi.waitFor(() => expect(openCode.state.sent).toHaveLength(1));
    await replayAfterSend();
    expect(sendPosts(openCode)).toHaveLength(1);
  });

  it('delivers a restored queue only once the hold owner has loaded', async () => {
    const dataDir = makeDataDir();
    const first = createRuntime({ dataDir });
    first.openCode.state.active = { [SESSION]: { type: 'running' } };
    first.runtime.start();
    await first.runtime.enqueue(SESSION, DIRECTORY, item());
    await first.runtime.flush();
    first.runtime.stop();

    let ready = () => {};
    let held = true;
    const second = createRuntime({
      dataDir,
      isDeliveryHeld: () => held,
      deliveryHoldReady: new Promise((resolve) => { ready = resolve; }),
    });
    second.runtime.start();
    await settle();
    expect(second.openCode.state.sent).toHaveLength(0);

    held = false;
    ready();
    await vi.waitFor(() => expect(second.openCode.state.sent).toHaveLength(1));
    await second.replayAfterSend();
    expect(sendPosts(second.openCode)).toHaveLength(1);
    second.runtime.stop();
  });

  it('survives a restart and delivers once OpenCode reconnects', async () => {
    const dataDir = makeDataDir();
    const first = createRuntime({ dataDir });
    first.runtime.start();
    first.openCode.state.active = { [SESSION]: { type: 'running' } };
    await first.runtime.enqueue(SESSION, DIRECTORY, item({ content: 'persisted', text: 'persisted', contextPreview: 'Saved context preview' }));
    await first.runtime.flush();
    first.runtime.stop();

    const second = createRuntime({ dataDir });
    second.runtime.start();
    await second.runtime.load();
    expect(second.runtime.sessionSnapshot(SESSION).items.map((entry) => entry.content)).toEqual(['persisted']);
    expect(second.runtime.sessionSnapshot(SESSION).items[0].contextPreview).toBe('Saved context preview');
    second.connect();
    await vi.waitFor(() => {
      expect(second.openCode.state.sent).toHaveLength(1);
      expect(second.openCode.state.sent[0].body).toEqual({ text: 'persisted' });
    });
    await second.replayAfterSend();
    expect(sendPosts(second.openCode)).toEqual([{ path: `/api/session/${SESSION}/prompt`, body: { text: 'persisted' } }]);
  });

  it('moves an unreadable queue file aside instead of treating it as empty', async () => {
    const dataDir = makeDataDir();
    fs.writeFileSync(path.join(dataDir, 'message-queue.json'), '{ not json');
    const before = Date.now();
    const { runtime } = createRuntime({ dataDir });
    await runtime.load();
    expect(runtime.snapshot().revision).toBeGreaterThanOrEqual(before);
    expect(runtime.snapshot().sessions).toEqual([]);
    expect(fs.readdirSync(dataDir).some((name) => name.startsWith('message-queue.json.corrupt-'))).toBe(true);
  });

  it('refuses to remove or take the item currently being sent', async () => {
    const { runtime, openCode, emit } = createRuntime();
    runtime.start();
    let release;
    // active map, message tail, model switch, then the prompt itself (held
    // open until released)
    openCode.fetchImpl.mockImplementationOnce(async () => Response.json({ location: {}, data: {} }))
      .mockImplementationOnce(async () => Response.json({ data: [], cursor: {} }))
      .mockImplementationOnce(async () => new Response(null, { status: 204 }))
      .mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(new Response(null, { status: 204 })); }));
    const { itemId } = await runtime.enqueue(SESSION, DIRECTORY, item());
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION).sendingId).toBe(itemId));

    await expect(runtime.remove(SESSION, itemId)).rejects.toMatchObject({ status: 409 });
    await expect(runtime.take(SESSION, itemId)).rejects.toMatchObject({ status: 409 });
    const taken = await runtime.takeAll(SESSION);
    expect(taken.items).toEqual([]);
    expect(runtime.sessionSnapshot(SESSION).items).toHaveLength(1);

    release();
    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION).items).toHaveLength(0));
  });

  it('[issue-5891] cancels exactly the enqueue it names, before or after admission', async () => {
    const { runtime, openCode, emit, replayAfterSend } = createRuntime();
    runtime.start();
    openCode.state.active = { [SESSION]: { type: 'running' } };
    const sibling = await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'same', text: 'same' }), 'client-sibling');

    // The cancel overtakes its own enqueue: the enqueue then stores nothing.
    await runtime.cancelEnqueue(SESSION, 'client-early');
    const early = await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'same', text: 'same' }), 'client-early');
    expect(early.itemId).toBeNull();

    // The enqueue was admitted but its reply never reached the client.
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'same', text: 'same' }), 'client-late');
    await runtime.cancelEnqueue(SESSION, 'client-late');
    expect(runtime.sessionSnapshot(SESSION).items.map((entry) => entry.id)).toEqual([sibling.itemId]);

    openCode.state.active = {};
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await replayAfterSend();
    expect(sendPosts(openCode).map((entry) => entry.body.text)).toEqual(['same']);
    await expect(runtime.cancelEnqueue(SESSION, 'client-sibling')).rejects.toMatchObject({ status: 409, message: 'message was already sent' });
  });

  it('refuses to cancel an enqueue whose delivery has started', async () => {
    const { runtime, openCode, emit } = createRuntime();
    runtime.start();
    let release;
    openCode.fetchImpl.mockImplementationOnce(async () => Response.json({ location: {}, data: {} }))
      .mockImplementationOnce(async () => Response.json({ data: [], cursor: {} }))
      .mockImplementationOnce(async () => new Response(null, { status: 204 }))
      .mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(new Response(null, { status: 204 })); }));
    const { itemId } = await runtime.enqueue(SESSION, DIRECTORY, item(), 'client-sending');
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION).sendingId).toBe(itemId));

    await expect(runtime.cancelEnqueue(SESSION, 'client-sending')).rejects.toMatchObject({ status: 409, message: 'message is being sent' });
    release();
    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION).items).toHaveLength(0));
  });

  it('take hands back the full payload and leaves the rest queued', async () => {
    const { runtime, openCode } = createRuntime();
    openCode.state.active = { [SESSION]: { type: 'running' } };
    runtime.start();
    const attachment = { id: 'a1', filename: 'shot.png', mimeType: 'image/png', size: 3, source: 'local', dataUrl: 'data:image/png;base64,AAA=' };
    const first = await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'with image', attachments: [attachment] }));
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'plain' }));

    expect(runtime.sessionSnapshot(SESSION).items[0].attachments[0]).not.toHaveProperty('dataUrl');
    const taken = await runtime.take(SESSION, first.itemId);
    expect(taken.item.attachments[0].dataUrl).toBe(attachment.dataUrl);
    expect(runtime.sessionSnapshot(SESSION).items.map((entry) => entry.content)).toEqual(['plain']);

    const all = await runtime.takeAll(SESSION);
    expect(all.items.map((entry) => entry.content)).toEqual(['plain']);
    expect(runtime.snapshot().sessions).toEqual([]);
  });

  it('retains a bounded context preview in snapshots and broadcasts without exposing the full payload', async () => {
    const { runtime, broadcasts } = createRuntime();
    runtime.start();
    const context = [{ kind: 'context', text: 'Full quoted content', metadata: { openchamberContext: { kind: 'chat-quote', quote: 'Original answer', text: 'Explain this' } } }];
    const { itemId } = await runtime.enqueue(SESSION, DIRECTORY, item({ content: '', text: '', context, contextPreview: 'Explain this' }));
    const projected = runtime.sessionSnapshot(SESSION).items[0];
    expect(projected.contextPreview).toBe('Explain this');
    expect(projected.content).toBe('');
    expect(projected.text).toBe('');
    expect(projected).not.toHaveProperty('context');
    expect(broadcasts.at(-1).properties.session.items[0].contextPreview).toBe('Explain this');
    const taken = await runtime.take(SESSION, itemId);
    expect(taken.item.context).toEqual(context);
    expect(taken.item.content).toBe('');

    await runtime.enqueue(SESSION, DIRECTORY, item({ content: '', text: '', context, contextPreview: 'a'.repeat(5000) }));
    expect(runtime.sessionSnapshot(SESSION).items[0].contextPreview).toBe('a'.repeat(100) + '...');
  });

  it('derives a preview for older queued annotations without a saved summary', async () => {
    const { runtime } = createRuntime();
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: '', text: '', context: [
      { kind: 'instruction', text: 'Use the skill' },
      { kind: 'context', text: 'Model-facing wrapper', metadata: { openchamberContext: { kind: 'browser-annotation', text: 'Fix the button\nMore detail' } } },
    ] }));
    expect(runtime.sessionSnapshot(SESSION).items[0].contextPreview).toBe('Fix the button...');
  });

  it('names the directory in the broadcast that empties a queue', async () => {
    // The UI keys its projection by directory; without it the client cannot
    // tell which queue just delivered its last message and keeps showing it.
    const { runtime, emit, broadcasts, openCode } = createRuntime();
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item());
    openCode.state.active = {};
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => {
      expect(openCode.state.sent).toHaveLength(1);
      expect(runtime.snapshot().sessions).toEqual([]);
      expect(broadcasts.at(-1).properties.session).toEqual({ sessionId: SESSION, directory: DIRECTORY, items: [], sendingId: null });
    });
  });

  it('reorders only with a complete permutation', async () => {
    const { runtime, openCode } = createRuntime();
    openCode.state.active = { [SESSION]: { type: 'running' } };
    runtime.start();
    const a = await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'a' }));
    const b = await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'b' }));
    await expect(runtime.reorder(SESSION, [b.itemId])).rejects.toThrow(TypeError);
    await runtime.reorder(SESSION, [b.itemId, a.itemId]);
    expect(runtime.sessionSnapshot(SESSION).items.map((entry) => entry.content)).toEqual(['b', 'a']);
  });

  it('drops the queue of a deleted session', async () => {
    const { runtime, emit, broadcasts } = createRuntime();
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item());
    emit({ type: 'session.deleted', properties: { info: { id: SESSION } } });
    await runtime.flush();
    expect(runtime.snapshot().sessions).toEqual([]);
    expect(broadcasts.at(-1).properties.session).toMatchObject({ sessionId: SESSION, items: [] });
  });

  it('dispatches a queued slash command through the command endpoint', async () => {
    const { runtime, openCode, emit, replayAfterSend } = createRuntime();
    runtime.start();
    openCode.state.commands = [{ name: 'review' }];
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: '/review src', text: '/review src', sendConfig: { providerID: 'p', modelID: 'm', agent: 'build', variant: 'max' } }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => {
      expect(openCode.state.sent).toHaveLength(1);
      expect(openCode.state.sent[0].path).toBe(`/api/session/${SESSION}/command`);
      // v2's command route takes `text`, and the selection lives on the session.
      expect(openCode.state.sent[0].body).toEqual({ name: 'review', text: 'src' });
    });
    await replayAfterSend();
    expect(sendPosts(openCode)).toEqual([{ path: `/api/session/${SESSION}/command`, body: { name: 'review', text: 'src' } }]);
  });

  it('resolves a uniquely capitalized queued slash command to its registered spelling and keeps arguments verbatim', async () => {
    const { runtime, openCode, emit, replayAfterSend } = createRuntime();
    runtime.start();
    openCode.state.commands = [{ name: 'reflect' }];
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: '/Reflect Auth Flow', text: '/Reflect Auth Flow' }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.sent).toHaveLength(1));
    await replayAfterSend();
    expect(sendPosts(openCode)).toEqual([
      { path: `/api/session/${SESSION}/command`, body: { name: 'reflect', text: 'Auth Flow' } },
    ]);
  });

  it('keeps a queued slash word followed by a newline or tab a plain prompt', async () => {
    const { runtime, openCode, emit, replayAfterSend } = createRuntime();
    runtime.start();
    openCode.state.commands = [{ name: 'review' }];
    openCode.state.active = { [SESSION]: { type: 'running' } };
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: '/review\nsrc', text: '/review\nsrc' }));
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: '/review\tsrc', text: '/review\tsrc' }));
    openCode.state.active = {};
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.sent).toHaveLength(1));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.sent).toHaveLength(2));
    await replayAfterSend();
    expect(sendPosts(openCode)).toEqual([
      { path: `/api/session/${SESSION}/prompt`, body: { text: '/review\nsrc' } },
      { path: `/api/session/${SESSION}/prompt`, body: { text: '/review\tsrc' } },
    ]);
  });

  it('prefers exact match and leaves ambiguous case-only queued slash commands as plain prompts', async () => {
    const { runtime, openCode, emit, replayAfterSend } = createRuntime();
    runtime.start();
    openCode.state.commands = [{ name: 'clash' }, { name: 'Clash' }];
    openCode.state.active = { [SESSION]: { type: 'running' } };
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: '/Clash Exact', text: '/Clash Exact' }));
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: '/CLASH Keep Raw', text: '/CLASH Keep Raw' }));
    openCode.state.active = {};
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.sent).toHaveLength(1));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.sent).toHaveLength(2));
    await replayAfterSend();
    expect(sendPosts(openCode)).toEqual([
      { path: `/api/session/${SESSION}/command`, body: { name: 'Clash', text: 'Exact' } },
      { path: `/api/session/${SESSION}/prompt`, body: { text: '/CLASH Keep Raw' } },
    ]);
  });

  it('does not route a queued non-exact command when an exact-case or conflicting-case skill exists', async () => {
    const { runtime, openCode, emit, replayAfterSend } = createRuntime();
    runtime.start();
    openCode.state.commands = [{ name: 'reflect' }, { name: 'shared' }];
    openCode.state.skills = [
      { id: 'reflect-upper', name: 'Reflect' },
      { id: 'shared-same', name: 'shared' },
    ];
    openCode.state.active = { [SESSION]: { type: 'running' } };
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: '/Reflect Exact Skill', text: '/Reflect Exact Skill' }));
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: '/REFLECT Conflict', text: '/REFLECT Conflict' }));
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: '/Shared Same Name', text: '/Shared Same Name' }));
    openCode.state.active = {};
    for (let count = 1; count <= 3; count += 1) {
      emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
      await vi.waitFor(() => expect(openCode.state.sent).toHaveLength(count));
    }
    await replayAfterSend();
    expect(sendPosts(openCode)).toEqual([
      { path: `/api/session/${SESSION}/prompt`, body: { text: '/Reflect Exact Skill' } },
      { path: `/api/session/${SESSION}/prompt`, body: { text: '/REFLECT Conflict' } },
      { path: `/api/session/${SESSION}/command`, body: { name: 'shared', text: 'Same Name' } },
    ]);
  });

  it('delivers captured context as synthetic messages, instructions first', async () => {
    const { runtime, openCode, emit, replayAfterSend } = createRuntime();
    runtime.start();
    const metadata = { openchamberContext: { kind: 'github-pr', number: 7, title: 'PR', url: 'https://x/pr/7' } };
    await runtime.enqueue(SESSION, DIRECTORY, item({
      agentMention: 'reviewer',
      attachments: [{ id: 'a', filename: 'f.txt', mimeType: 'text/plain', size: 1, source: 'local', dataUrl: 'data:text/plain,hi' }],
      context: [
        { kind: 'context', text: 'the diff', metadata, instructions: 'how to read it' },
        { kind: 'synthetic', text: 'conflict payload' },
        { kind: 'instruction', text: 'use the skill' },
      ],
    }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.sent).toHaveLength(5));
    await replayAfterSend();
    expect(sendPosts(openCode)).toHaveLength(5);

    // v2 has no inline synthetic parts: everything attached to the message is
    // admitted as its own synthetic message, before the prompt.
    expect(openCode.state.sent.map((entry) => entry.path)).toEqual([
      `/api/session/${SESSION}/synthetic`,
      `/api/session/${SESSION}/synthetic`,
      `/api/session/${SESSION}/synthetic`,
      `/api/session/${SESSION}/synthetic`,
      `/api/session/${SESSION}/prompt`,
    ]);
    expect(openCode.state.sent.slice(0, 4).map((entry) => entry.body)).toMatchObject([
      { text: 'how to read it', resume: false },
      { text: 'the diff', resume: false, metadata },
      { text: 'conflict payload', resume: false },
      { text: 'use the skill', resume: false },
    ]);
    expect(openCode.state.sent.at(-1).body).toEqual({
      text: 'follow up',
      files: [{ uri: 'data:text/plain,hi', name: 'f.txt' }],
      agents: [{ name: 'reviewer' }],
    });
  });

  it('delivers context a failed composer send already admitted under its own id, so OpenCode keeps one copy', async () => {
    const { runtime, openCode, emit, replayAfterSend } = createRuntime();
    const admittedBefore = 'msg_0000000000aaRecovered1';
    openCode.state.admitted.add(admittedBefore);
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item({
      context: [
        { kind: 'synthetic', text: 'conflict details', id: admittedBefore },
        { kind: 'synthetic', text: 'conflict payload', id: 'msg_0000000000abRecovered2' },
      ],
    }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.sent.some((entry) => entry.path.endsWith('/prompt'))).toBe(true));
    await replayAfterSend();

    expect(sendPosts(openCode).filter((post) => post.path.endsWith('/synthetic')).map((post) => post.body.id)).toEqual([admittedBefore, 'msg_0000000000abRecovered2']);
    expect([...openCode.state.admitted]).toEqual([admittedBefore, 'msg_0000000000abRecovered2']);
  });

  it('attaches mentioned skills OpenCode knows and names the rest', async () => {
    const { runtime, openCode, emit, replayAfterSend } = createRuntime();
    // OpenCode keeps a `disable-model-invocation` skill out of the model's list, so only the attachment reaches it.
    openCode.state.skills = [{ id: 'setup-skills', name: 'Setup Skills' }, { id: 'review', name: 'review' }];
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item({ text: 'go $Setup Skills $review $gone', skills: ['Setup Skills', 'review', 'gone', 'review'] }));
    expect(runtime.sessionSnapshot(SESSION).items[0].skills).toEqual(['Setup Skills', 'review', 'gone']);
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.sent.at(-1)?.path).toBe(`/api/session/${SESSION}/prompt`));
    await replayAfterSend();

    expect(sendPosts(openCode)).toEqual([
      { path: `/api/session/${SESSION}/synthetic`, body: { id: expect.stringMatching(/^msg_/), text: expect.stringContaining('skills in their message: $gone.'), resume: false } },
      { path: `/api/session/${SESSION}/prompt`, body: { text: 'go $Setup Skills $review $gone', skills: [{ id: 'setup-skills' }, { id: 'review' }] } },
    ]);
    // OpenCode reads the location from `location[directory]`, not from `directory`.
    const catalog = openCode.fetchImpl.mock.calls.find(([url]) => new URL(url).pathname === '/api/skill');
    expect(new URL(catalog[0]).searchParams.get('location[directory]')).toBe(DIRECTORY);
  });

  it('admits the skill instruction once when a retry follows a failed prompt', async () => {
    const { runtime, openCode, emit, replayAfterSend } = createRuntime({ retryDelayMs: () => 0 });
    openCode.state.failNext = /\/prompt$/;
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item({ text: 'go $gone', skills: ['gone'] }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.sent.at(-1)?.path).toBe(`/api/session/${SESSION}/prompt`));
    await replayAfterSend();

    expect(openCode.state.sent.map((entry) => entry.path)).toEqual([
      `/api/session/${SESSION}/synthetic`,
      `/api/session/${SESSION}/prompt`,
    ]);
    const instructionIds = sendPosts(openCode).filter((post) => post.path.endsWith('/synthetic')).map((post) => post.body.id);
    expect(instructionIds).toHaveLength(2);
    expect(instructionIds[0]).toMatch(/^msg_/);
    expect(instructionIds[1]).toBe(instructionIds[0]);
  });

  it('names a skill the prompt rejects instead of retrying it forever', async () => {
    const { runtime, openCode, emit, replayAfterSend } = createRuntime();
    openCode.state.skills = [{ id: 'removed', name: 'removed' }];
    openCode.state.knownSkillIds = [];
    // The replacement prompt would commit a staged revert and drop an instruction admitted past it.
    openCode.state.revert = { messageID: 'msg_reverted' };
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item({ text: 'go $removed', skills: ['removed'] }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.sent.at(-1)?.path).toBe(`/api/session/${SESSION}/prompt`));
    await replayAfterSend();

    expect(openCode.state.sent).toEqual([
      { path: `/api/session/${SESSION}/revert/commit` },
      { path: `/api/session/${SESSION}/synthetic`, body: { id: expect.stringMatching(/^msg_/), text: expect.stringContaining('$removed.'), resume: false } },
      { path: `/api/session/${SESSION}/prompt`, body: { text: 'go $removed' } },
    ]);
  });

  it('names the skills of a queued command, which takes no attachments', async () => {
    const { runtime, openCode, emit, replayAfterSend } = createRuntime();
    openCode.state.commands = [{ name: 'review' }];
    openCode.state.skills = [{ id: 'style', name: 'style' }];
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item({ text: '/review $style', skills: ['style'] }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.sent.at(-1)?.path).toBe(`/api/session/${SESSION}/command`));
    await replayAfterSend();

    expect(openCode.state.sent).toEqual([
      { path: `/api/session/${SESSION}/synthetic`, body: { id: expect.stringMatching(/^msg_/), text: expect.stringContaining('$style.'), resume: false } },
      { path: `/api/session/${SESSION}/command`, body: { name: 'review', text: '$style' } },
    ]);
  });

  it('leaves a staged revert to OpenCode when only attached skills go out and the prompt fails', async () => {
    const { runtime, openCode, emit } = createRuntime({ retryDelayMs: () => 60_000 });
    openCode.state.skills = [{ id: 'setup', name: 'setup' }];
    openCode.state.revert = { messageID: 'msg_boundary' };
    openCode.state.failNext = /\/prompt$/;
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item({ text: 'go $setup', skills: ['setup'] }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(sendPosts(openCode)).toHaveLength(1));
    await settle();

    expect(openCode.state.sent).toEqual([]);
    expect(openCode.state.revert).toEqual({ messageID: 'msg_boundary' });
    expect(runtime.sessionSnapshot(SESSION).items).toHaveLength(1);
  });

  it.each([
    ['an unlisted skill', [], null],
    ['a skill the prompt rejects', [{ id: 'removed', name: 'removed' }], []],
  ])('keeps a staged revert when the instruction id for %s cannot be saved', async (_case, skills, knownSkillIds) => {
    const { runtime, openCode, emit, dataDir } = createRuntime({ retryDelayMs: () => 60_000 });
    openCode.state.skills = skills;
    openCode.state.knownSkillIds = knownSkillIds;
    openCode.state.revert = { messageID: 'msg_boundary' };
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item({ text: 'go $removed', skills: ['removed'] }));
    await runtime.flush();
    fs.chmodSync(dataDir, 0o555);
    try {
      emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
      await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION).sendingId).toBeNull());
      await settle();
    } finally {
      fs.chmodSync(dataDir, 0o755);
    }

    expect(openCode.state.sent).toEqual([]);
    expect(openCode.state.revert).toEqual({ messageID: 'msg_boundary' });
    expect(runtime.sessionSnapshot(SESSION).items).toHaveLength(1);
  });

  it('names a skill that stops resolving between attempts in an instruction of its own', async () => {
    const { runtime, openCode, emit, replayAfterSend } = createRuntime({ retryDelayMs: () => 0 });
    openCode.state.skills = [{ id: 'kept', name: 'kept' }];
    openCode.state.failNext = /\/prompt$/;
    openCode.state.onPost = (pathname) => {
      if (pathname.endsWith('/prompt')) openCode.state.skills = [];
    };
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item({ text: 'go $gone $kept', skills: ['gone', 'kept'] }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.sent.at(-1)?.path).toBe(`/api/session/${SESSION}/prompt`));
    await replayAfterSend();

    expect(openCode.state.sent).toEqual([
      { path: `/api/session/${SESSION}/synthetic`, body: { id: expect.stringMatching(/^msg_/), text: expect.stringContaining('message: $gone.'), resume: false } },
      { path: `/api/session/${SESSION}/synthetic`, body: { id: expect.stringMatching(/^msg_/), text: expect.stringContaining('message: $kept.'), resume: false } },
      { path: `/api/session/${SESSION}/prompt`, body: { text: 'go $gone $kept' } },
    ]);
  });

  it('admits the instruction for a rejected skill once across retries, also beside an unresolved one', async () => {
    const { runtime, openCode, emit, replayAfterSend } = createRuntime({ retryDelayMs: () => 0 });
    openCode.state.skills = [{ id: 'removed', name: 'removed' }];
    openCode.state.knownSkillIds = [];
    let failed = false;
    openCode.state.onPost = (pathname, body) => {
      if (failed || !pathname.endsWith('/synthetic') || !body.text.includes('$removed')) return;
      failed = true;
      openCode.state.failNext = /\/prompt$/;
    };
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item({ text: 'go $gone $removed', skills: ['gone', 'removed'] }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.sent.at(-1)?.path).toBe(`/api/session/${SESSION}/prompt`));
    await replayAfterSend();

    const rejectedPosts = sendPosts(openCode).filter((post) => post.path.endsWith('/synthetic') && post.body.text.includes('$removed'));
    expect(rejectedPosts).toHaveLength(2);
    expect(rejectedPosts[0].body.id).toMatch(/^msg_/);
    expect(rejectedPosts[1].body.id).toBe(rejectedPosts[0].body.id);
    expect(openCode.state.sent.filter((entry) => entry.path.endsWith('/synthetic')).map((entry) => entry.body.text)).toEqual([
      expect.stringContaining('message: $gone.'),
      expect.stringContaining('message: $removed.'),
    ]);
  });

  it('waits for the location to activate before it reads a slash command, also without skills', async () => {
    const { runtime, openCode, emit, replayAfterSend } = createRuntime();
    openCode.state.commandsAfterActivation = [{ name: 'review' }];
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: '/review src', text: '/review src' }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.sent).toHaveLength(1));
    await replayAfterSend();

    expect(sendPosts(openCode)).toEqual([{ path: `/api/session/${SESSION}/command`, body: { name: 'review', text: 'src' } }]);
  });

  it('delivers a path note and hands its original back only to take', async () => {
    const { runtime, openCode, emit } = createRuntime();
    runtime.start();
    const original = { mimeType: 'application/pdf', dataUrl: 'data:application/pdf;base64,JVBERg==', saveOnSend: true };
    const note = { id: 'a', filename: 'manual.pdf', mimeType: 'text/plain', size: 4, source: 'local', dataUrl: 'data:text/plain,saved', original };
    const kept = await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'keep', attachments: [note] }));
    expect(runtime.sessionSnapshot(SESSION).items[0].attachments[0]).not.toHaveProperty('original');
    expect((await runtime.take(SESSION, kept.itemId)).item.attachments[0].original).toEqual(original);

    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'send', text: 'send', attachments: [note] }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.sent).toHaveLength(1));
    expect(openCode.state.sent[0].body.files).toEqual([{ uri: 'data:text/plain,saved', name: 'manual.pdf' }]);
  });

  // OpenCode's commit deletes everything admitted past the revert's boundary (#6244).
  it('commits a staged revert before admitting captured context', async () => {
    const { runtime, openCode, emit, replayAfterSend } = createRuntime();
    runtime.start();
    openCode.state.revert = { messageID: 'msg_boundary' };
    await runtime.enqueue(SESSION, DIRECTORY, item({ context: [{ kind: 'synthetic', text: 'attached' }] }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.sent).toHaveLength(3));
    await replayAfterSend();
    expect(sendPosts(openCode)).toHaveLength(2);

    expect(openCode.state.sent.map((entry) => entry.path)).toEqual([
      `/api/session/${SESSION}/revert/commit`,
      `/api/session/${SESSION}/synthetic`,
      `/api/session/${SESSION}/prompt`,
    ]);
  });

  it('commits no revert when reading the session fails, and admits nothing', async () => {
    const { runtime, openCode, emit } = createRuntime({ retryDelayMs: () => 60_000 });
    runtime.start();
    openCode.state.revert = { messageID: 'msg_boundary' };
    openCode.state.failNext = new RegExp(`^/api/session/${SESSION}$`);
    await runtime.enqueue(SESSION, DIRECTORY, item({ context: [{ kind: 'synthetic', text: 'attached' }] }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await settle();

    expect(openCode.state.sent).toEqual([]);
    expect(runtime.sessionSnapshot(SESSION).items).toHaveLength(1);
  });

  // A failure after admission used to send every synthetic record again (#6253).
  describe('retry after the context was admitted', () => {
    const queuedWithGoal = () => item({
      context: [{ kind: 'context', text: 'quoted', metadata: {}, instructions: 'read it' }],
      goal: { tokenBudget: null },
    });
    const idle = (emit) => emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    const synthetics = (openCode) => openCode.state.sent.filter((entry) => entry.path.endsWith('/synthetic'));
    const prompts = (openCode) => openCode.state.sent.filter((entry) => entry.path.endsWith('/prompt'));
    const expectDeliveredOnce = (openCode) => {
      expect(synthetics(openCode).map((entry) => entry.body.text)).toEqual(['read it', 'quoted', expect.stringContaining('Goal mode is active')]);
      expect(prompts(openCode).map((entry) => entry.body.text)).toEqual(['follow up']);
    };

    it('admits the context and the goal briefing once and keeps the prompt', async () => {
      process.env.OPENCHAMBER_DATA_DIR = makeDataDir();
      const { runtime, openCode, emit } = createRuntime({ retryDelayMs: () => 10, persistSessionGoal: async () => {} });
      runtime.start();
      openCode.state.failNext = /\/prompt$/;
      await runtime.enqueue(SESSION, DIRECTORY, queuedWithGoal());
      idle(emit);

      await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION).items).toEqual([]));
      expectDeliveredOnce(openCode);
      const ids = synthetics(openCode).map((entry) => entry.body.id);
      expect(ids).toEqual([...ids].sort());
      runtime.stop();
      await runtime.flush();
    });

    it('reuses the saved ids after a restart', async () => {
      process.env.OPENCHAMBER_DATA_DIR = makeDataDir();
      const dataDir = makeDataDir();
      const openCode = createOpenCode();
      const first = createRuntime({ dataDir, openCode, retryDelayMs: () => 60_000, persistSessionGoal: async () => {} });
      first.runtime.start();
      openCode.state.failNext = /\/prompt$/;
      await first.runtime.enqueue(SESSION, DIRECTORY, queuedWithGoal());
      idle(first.emit);
      await vi.waitFor(() => expect(synthetics(openCode)).toHaveLength(3));
      await settle();
      expect(prompts(openCode)).toEqual([]);
      first.runtime.stop();
      await first.runtime.flush();

      const second = createRuntime({ dataDir, openCode, persistSessionGoal: async () => {} });
      second.runtime.start();
      await vi.waitFor(() => expect(prompts(openCode)).toHaveLength(1));
      expectDeliveredOnce(openCode);
      second.runtime.stop();
      await second.runtime.flush();
    });

    it('sends nothing while the ids cannot be saved, since a crash would mint them again', async () => {
      vi.useFakeTimers();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { runtime, openCode, emit } = createRuntime({ retryDelayMs: () => 60_000 });
      runtime.start();
      openCode.state.active = { [SESSION]: { type: 'running' } };
      await runtime.enqueue(SESSION, DIRECTORY, item({ context: [{ kind: 'synthetic', text: 'attached' }] }));
      await runtime.flush();
      openCode.state.active = {};
      const rename = vi.spyOn(fs.promises, 'rename').mockRejectedValueOnce(new Error('disk full'));
      idle(emit);
      await vi.waitFor(() => expect(rename).toHaveBeenCalled());
      await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION).sendingId).toBeNull());
      expect(openCode.state.sent).toEqual([]);
      expect(runtime.sessionSnapshot(SESSION).items).toHaveLength(1);
      rename.mockRestore();
      warn.mockRestore();
      runtime.stop();
      await runtime.flush();
    });

    it('takes no ids from a client and shows none in snapshots', async () => {
      const { runtime, openCode, emit, broadcasts } = createRuntime({ retryDelayMs: () => 60_000 });
      runtime.start();
      openCode.state.failNext = /\/prompt$/;
      await runtime.enqueue(SESSION, DIRECTORY, item({ context: [{ kind: 'synthetic', text: 'attached' }], syntheticIds: ['msg_fromclient'] }));
      idle(emit);
      await vi.waitFor(() => expect(synthetics(openCode)).toHaveLength(1));

      expect(synthetics(openCode)[0].body.id).not.toBe('msg_fromclient');
      expect(JSON.stringify(broadcasts)).not.toContain('syntheticIds');
      expect(JSON.stringify(runtime.snapshot())).not.toContain('syntheticIds');
      runtime.stop();
      await runtime.flush();
    });
  });

  it('keeps files on the command route, which is all that route accepts', async () => {
    const { runtime, openCode, emit } = createRuntime();
    runtime.start();
    openCode.state.commands = [{ name: 'review' }];
    await runtime.enqueue(SESSION, DIRECTORY, item({
      content: '/review',
      text: '/review',
      attachments: [{ id: 'a', filename: 'f.txt', mimeType: 'text/plain', size: 1, source: 'local', dataUrl: 'data:text/plain,hi' }],
    }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => {
      expect(openCode.state.sent[0].path).toBe(`/api/session/${SESSION}/command`);
      expect(openCode.state.sent[0].body).toEqual({
        name: 'review',
        text: '',
        files: [{ uri: 'data:text/plain,hi', name: 'f.txt' }],
      });
    });
  });

  it('hands the model an attachment\'s resolved on-disk path as its name', async () => {
    const { runtime, openCode, emit } = createRuntime();
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item({
      attachments: [{
        id: 'a', filename: 'report.txt', mimeType: 'text/plain', size: 1, source: 'local',
        dataUrl: 'data:text/plain,hi', agentPath: '/Users/me/Documents/report.txt',
      }],
    }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => {
      expect(openCode.state.sent.at(-1).body).toEqual({
        text: 'follow up',
        files: [{ uri: 'data:text/plain,hi', name: '/Users/me/Documents/report.txt' }],
      });
    });
  });

  it.each([
    ['same-2.mp4', '/Users/me/Movies/same.mp4', 'same-2.mp4'],
    ['Talk (1080p).mp4', 'C:\\Users\\me\\Talk [1080p].mp4', 'Talk (1080p).mp4'],
    ['talk.mp4', 'C:\\Users\\me\\talk.mp4', 'C:\\Users\\me\\talk.mp4'],
    ['talk.mp4', '\\\\nas\\media\\talk.mp4', '\\\\nas\\media\\talk.mp4'],
  ])('names %s from %s so its citation still matches, leaving the path note intact', async (filename, agentPath, name) => {
    const { runtime, openCode, emit } = createRuntime();
    runtime.start();
    const dataUrl = `data:text/plain;base64,${Buffer.from(`File on disk: ${agentPath}\n`).toString('base64')}`;
    await runtime.enqueue(SESSION, DIRECTORY, item({
      text: `watch [${filename}]`,
      attachments: [{ id: 'a', filename, mimeType: 'text/plain', size: 1, source: 'local', dataUrl, agentPath, serverPath: agentPath }],
    }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => {
      expect(openCode.state.sent.at(-1)?.body).toEqual({ text: `watch [${filename}]`, files: [{ uri: dataUrl, name }] });
    });
    runtime.stop();
    await runtime.flush();
  });

  it('admits captured context as synthetic messages and still runs a queued command through the command route', async () => {
    // The command route takes attachments only, so the context goes ahead as
    // synthetic messages; the command itself keeps its route, because sending
    // "/review ..." as a prompt would skip the template OpenCode expands there.
    const { runtime, openCode, emit } = createRuntime();
    runtime.start();
    openCode.state.commands = [{ name: 'review', description: 'Review' }];
    const metadata = { openchamberContext: { kind: 'chat-quote', quote: 'q', text: 'why?' } };
    await runtime.enqueue(SESSION, DIRECTORY, item({
      content: '/review src "error handling"',
      text: '/review src "error handling"',
      context: [{ kind: 'context', text: 'quoted', metadata }],
    }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => {
      expect(openCode.state.sent.map((entry) => entry.path)).toEqual([
        `/api/session/${SESSION}/synthetic`,
        `/api/session/${SESSION}/command`,
      ]);
      expect(openCode.state.sent[0].body).toEqual({ id: expect.stringMatching(/^msg_/), text: 'quoted', resume: false, metadata });
      expect(openCode.state.sent[1].body).toEqual({ name: 'review', text: 'src "error handling"' });
    });
  });

  it('writes the project knowledge into the session before a queued command', async () => {
    const openCode = createOpenCode();
    const knowledge = {
      sync: async (sessionId, directory, responseStyleInstruction) => {
        openCode.state.sent.push({ path: 'knowledge', body: { sessionId, directory, responseStyleInstruction } });
      },
    };
    const { runtime, emit } = createRuntime({ openCode, knowledge });
    runtime.start();
    openCode.state.commands = [{ name: 'review' }];
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: '/review', text: '/review' }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => {
      expect(openCode.state.sent).toEqual([
        { path: 'knowledge', body: { sessionId: SESSION, directory: DIRECTORY } },
        expect.objectContaining({ path: `/api/session/${SESSION}/command` }),
      ]);
    });
  });

  it('admits nothing when the command lookup fails, so a retry cannot duplicate the context', async () => {
    const { runtime, openCode, emit } = createRuntime();
    runtime.start();
    openCode.state.failNext = /^\/api\/command$/;
    await runtime.enqueue(SESSION, DIRECTORY, item({
      content: '/review',
      text: '/review',
      context: [{ kind: 'context', text: 'quoted', metadata: {} }],
    }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await settle();

    expect(openCode.state.sent).toEqual([]);
    expect(runtime.sessionSnapshot(SESSION).items).toHaveLength(1);
  });

  it('keeps captured context out of snapshots and broadcasts, and hands it back on take', async () => {
    const { runtime, broadcasts } = createRuntime();
    runtime.start();
    const context = [{ kind: 'synthetic', text: 'a large diff' }];
    const { itemId } = await runtime.enqueue(SESSION, DIRECTORY, item({ context }));
    expect(runtime.sessionSnapshot(SESSION).items[0]).not.toHaveProperty('context');
    expect(runtime.sessionSnapshot(SESSION).items[0].text).toBe('follow up');
    expect(broadcasts.at(-1).properties.session.items[0]).not.toHaveProperty('context');
    const taken = await runtime.take(SESSION, itemId);
    expect(taken.item.context).toEqual(context);
  });

  it('writes the project knowledge into the session before the prompt, and sends anyway when that fails', async () => {
    const openCode = createOpenCode();
    const knowledge = {
      // `sync` reports failure by resolving false; it never throws.
      sync: async (sessionId, directory, responseStyleInstruction) => {
        openCode.state.sent.push({ path: 'knowledge', body: { sessionId, directory, responseStyleInstruction } });
        return false;
      },
    };
    const { runtime, emit } = createRuntime({ openCode, knowledge });
    runtime.start();
    await runtime.enqueue(SESSION, DIRECTORY, item({ context: [{ kind: 'context', text: 'quoted', metadata: {} }] }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.waitFor(() => {
      expect(openCode.state.sent.map((entry) => entry.path)).toEqual([
        'knowledge',
        `/api/session/${SESSION}/synthetic`,
        `/api/session/${SESSION}/prompt`,
      ]);
      expect(openCode.state.sent[0].body).toEqual({ sessionId: SESSION, directory: DIRECTORY });
    });
  });

  it('does not tick persisted queues before OpenCode connects, and clears backoff timers on hub connect', async () => {
    const dataDir = makeDataDir();
    const openCode = createOpenCode();
    let connected = false;
    let statusHandler = () => {};
    const hub = {
      isConnected: () => connected,
      subscribeEvent: () => () => {},
      subscribeStatus: (handler) => { statusHandler = handler; return () => {}; },
    };

    const seed = createMessageQueueRuntime({
      globalEventHub: { subscribeEvent: () => () => {}, subscribeStatus: () => () => {} },
      buildOpenCodeUrl: (fetchPath) => `http://opencode.test${fetchPath}`,
      getOpenCodeAuthHeaders: () => ({}),
      dataDir,
      fetchImpl: openCode.fetchImpl,
      dispatchQuietMs: 60_000,
    });
    await seed.enqueue(SESSION, DIRECTORY, item());
    seed.stop();
    await seed.flush();

    openCode.fetchImpl.mockClear();
    openCode.state.failNext = /\/prompt$/;
    const runtime = createMessageQueueRuntime({
      globalEventHub: hub,
      buildOpenCodeUrl: (fetchPath) => `http://opencode.test${fetchPath}`,
      getOpenCodeAuthHeaders: () => ({}),
      dataDir,
      fetchImpl: openCode.fetchImpl,
      dispatchQuietMs: 0,
      retryDelayMs: () => 60_000,
    });
    runtime.start();
    await runtime.load();
    for (let tick = 0; tick < 10; tick += 1) await new Promise((resolve) => setImmediate(resolve));

    expect(openCode.fetchImpl).not.toHaveBeenCalled();

    // A timer armed by connect must not tick if the hub disconnects before it runs.
    connected = true;
    statusHandler({ type: 'connect' });
    connected = false;
    await settle();
    expect(openCode.fetchImpl).not.toHaveBeenCalled();

    // The next connect attempts delivery, fails prompt, and arms a 60s backoff timer.
    connected = true;
    statusHandler({ type: 'connect' });
    await vi.waitFor(() => expect(sendPosts(openCode)).toHaveLength(1));
    await settle();
    expect(openCode.state.sent).toEqual([]);

    // Reconnect clears the 60s backoff timer and resets transient failure backoff immediately.
    statusHandler({ type: 'connect' });
    await vi.waitFor(() => expect(openCode.state.sent).toHaveLength(1));
    runtime.stop();
    await runtime.flush();
  });
});

describe('the queue delivers each message once and drops none', () => {
  const posts = (openCode, route = 'prompt') => sendPosts(openCode, { withPromptId: true }).filter((post) => post.path.endsWith(`/${route}`));
  const lookups = (openCode) => openCode.fetchImpl.mock.calls.filter(([url]) => new URL(url).pathname.includes('/message/msg_')).length;
  const busy = (openCode) => { openCode.state.active = { [SESSION]: { type: 'running' } }; };
  const emptied = (runtime) => vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION)).toMatchObject({ items: [], sendingId: null }));
  const end = async (...runtimes) => {
    for (const runtime of runtimes) {
      runtime.stop();
      await runtime.flush();
    }
  };

  it('does not send a second message when the answer to the first takes too long', async () => {
    const results = createRuntime({ retryDelayMs: () => 1 });
    const { runtime, openCode } = results;
    openCode.state.losePrompt = 'answer-lost';
    await runtime.enqueue(SESSION, DIRECTORY, item({ context: [{ kind: 'synthetic', text: 'quoted' }] }));
    await emptied(runtime);

    expect(posts(openCode)).toHaveLength(1);
    expect(posts(openCode)[0].body.id).toMatch(/^msg_/);
    // The repeat applies nothing again.
    expect(openCode.state.switched).toHaveLength(2);
    expect(posts(openCode, 'synthetic')).toHaveLength(1);
    await end(runtime);
  });

  it('does not send again after a restart between the send and its record', async () => {
    const first = createRuntime();
    first.openCode.state.losePrompt = 'answer-lost';
    await first.runtime.enqueue(SESSION, DIRECTORY, item());
    await vi.waitFor(() => expect(posts(first.openCode)).toHaveLength(1));
    await end(first.runtime);

    const second = createRuntime({ dataDir: first.dataDir, openCode: first.openCode });
    second.runtime.start();
    await second.runtime.load();
    await emptied(second.runtime);
    expect(posts(first.openCode)).toHaveLength(1);
    await end(second.runtime);
  });

  it('holds an unanswered prompt that OpenCode does not have, also after a restart, and settles it when it appears', async () => {
    const first = createRuntime({ retryDelayMs: () => 1 });
    const { openCode } = first;
    openCode.state.losePrompt = 'unanswered';
    await first.runtime.enqueue(SESSION, DIRECTORY, item());
    // Cancelled in the terminal or still on its way: either way it must not be posted again.
    await vi.waitFor(() => expect(lookups(openCode)).toBeGreaterThanOrEqual(3));
    await end(first.runtime);

    const second = createRuntime({ dataDir: first.dataDir, openCode, retryDelayMs: () => 1 });
    second.runtime.start();
    const before = lookups(openCode);
    await vi.waitFor(() => expect(lookups(openCode)).toBeGreaterThanOrEqual(before + 3));
    expect(posts(openCode)).toHaveLength(1);
    expect(second.runtime.sessionSnapshot(SESSION).items).toHaveLength(1);

    openCode.state.prompts.add(posts(openCode)[0].body.id);
    await emptied(second.runtime);
    expect(posts(openCode)).toHaveLength(1);
    await end(second.runtime);
  });

  it('lets the messages behind an unanswered one go out once, and leaves that one out of take all', async () => {
    const { runtime, openCode } = createRuntime({ retryDelayMs: () => 1 });
    busy(openCode);
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'first', text: 'first' }));
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'second', text: 'second' }));
    openCode.state.losePrompt = 'unanswered';
    openCode.state.active = {};
    runtime.release(SESSION);
    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION).items.map((entry) => entry.content)).toEqual(['first']));
    expect(posts(openCode).map((post) => post.body.text)).toEqual(['first', 'second']);
    // The first is looked up once more before the second passes it.
    const urls = openCode.fetchImpl.mock.calls.map(([url]) => new URL(url).pathname);
    expect(urls.findIndex((url) => url.includes('/message/msg_'))).toBeLessThan(urls.findLastIndex((url) => url.endsWith('/prompt')));

    busy(openCode);
    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION).sendingId).toBeNull());
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'third', text: 'third' }));
    const taken = await runtime.takeAll(SESSION);
    expect(taken.items.map((entry) => entry.content)).toEqual(['third']);
    expect(taken.session.items.map((entry) => entry.content)).toEqual(['first']);
    expect(posts(openCode)).toHaveLength(2);
    await end(runtime);
  });

  it('posts again when the request that got no answer was not the prompt', async () => {
    const { runtime, openCode } = createRuntime({ retryDelayMs: () => 1 });
    // The prompt is refused for a skill OpenCode does not have, then the instruction that replaces it times out.
    openCode.state.skills = [{ id: 'removed', name: 'removed' }];
    openCode.state.knownSkillIds = [];
    let lost = false;
    openCode.state.onPost = (pathname) => {
      if (lost || !pathname.endsWith('/synthetic')) return;
      lost = true;
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    };
    await runtime.enqueue(SESSION, DIRECTORY, item({ skills: ['removed'] }));
    await emptied(runtime);
    expect(openCode.state.sent.at(-1).path).toMatch(/\/prompt$/);
    await end(runtime);
  });

  it.each([
    ['OpenCode was never reached', (state) => { state.losePrompt = 'refused'; }],
    ['OpenCode answered with an error', (state) => { state.failNext = /\/prompt$/; }],
  ])('sends again under the same id when %s', async (_label, arrange) => {
    const { runtime, openCode } = createRuntime({ retryDelayMs: () => 1 });
    arrange(openCode.state);
    await runtime.enqueue(SESSION, DIRECTORY, item());
    await emptied(runtime);
    const [first, second, ...more] = posts(openCode);
    expect(more).toEqual([]);
    expect(first.body.id).toMatch(/^msg_/);
    expect(second.body.id).toBe(first.body.id);
    await end(runtime);
  });

  it('answers a repeated post of a delivered message without a new row, also after a restart', async () => {
    const first = createRuntime();
    await first.runtime.enqueue(SESSION, DIRECTORY, item(), 'client-delivered');
    await emptied(first.runtime);
    await expect(first.runtime.enqueue(SESSION, DIRECTORY, item(), 'client-delivered')).resolves.toMatchObject({ itemId: null, settled: 'delivered' });
    await end(first.runtime);

    const second = createRuntime({ dataDir: first.dataDir, openCode: first.openCode });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await expect(second.runtime.enqueue(SESSION, DIRECTORY, item(), 'client-delivered')).resolves.toMatchObject({ itemId: null, settled: 'delivered' });
    }
    await expect(second.runtime.cancelEnqueue(SESSION, 'client-delivered')).rejects.toMatchObject({ status: 409, message: 'message was already sent' });
    expect(second.runtime.sessionSnapshot(SESSION).items).toEqual([]);
    expect(posts(first.openCode)).toHaveLength(1);
    await end(second.runtime);
  });

  it.each([
    ['removed', 'removed', (runtime, id) => runtime.remove(SESSION, id)],
    ['taken back', 'removed', (runtime, id) => runtime.take(SESSION, id)],
    ['taken with the rest', 'removed', (runtime) => runtime.takeAll(SESSION)],
    ['cleared', 'removed', (runtime) => runtime.clear(SESSION)],
    ['cancelled', 'removed', (runtime) => runtime.cancelEnqueue(SESSION, 'client-withdrawn')],
    ['cancelled before it arrived', 'removed', null],
  ])('makes no row when a message %s is posted again', async (_label, settled, withdraw) => {
    const first = createRuntime();
    busy(first.openCode);
    if (withdraw) {
      const { itemId } = await first.runtime.enqueue(SESSION, DIRECTORY, item(), 'client-withdrawn');
      await withdraw(first.runtime, itemId);
    } else {
      await first.runtime.cancelEnqueue(SESSION, 'client-withdrawn');
    }
    await end(first.runtime);

    const second = createRuntime({ dataDir: first.dataDir, openCode: first.openCode });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await expect(second.runtime.enqueue(SESSION, DIRECTORY, item(), 'client-withdrawn')).resolves.toMatchObject({ itemId: null, settled });
    }
    expect(second.runtime.sessionSnapshot(SESSION).items).toEqual([]);
    await end(second.runtime);
  });

  it('keeps a bounded number of settled keys', async () => {
    const { runtime, dataDir } = createRuntime();
    for (let index = 0; index <= 500; index += 1) await runtime.cancelEnqueue(SESSION, `client-${String(index).padStart(4, '0')}`);
    const stored = JSON.parse(fs.readFileSync(path.join(dataDir, 'message-queue.json'), 'utf8'));
    expect(Object.keys(stored.settled)).toHaveLength(500);
    await end(runtime);
  });

  it('answers only after the file is written, and sends nothing before', async () => {
    const { runtime, openCode, dataDir } = createRuntime();
    await runtime.load();
    const rename = fs.promises.rename.bind(fs.promises);
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const spy = vi.spyOn(fs.promises, 'rename').mockImplementationOnce(async (from, to) => { await held; return rename(from, to); });
    let answered = false;
    const first = runtime.enqueue(SESSION, DIRECTORY, item(), 'client-double').then((result) => { answered = true; return result; });
    const again = runtime.enqueue(SESSION, DIRECTORY, item(), 'client-double');
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
    await new Promise((resolve) => setImmediate(resolve));
    const early = { answered, posts: posts(openCode).length };
    release();
    const [one, two] = await Promise.all([first, again]);

    expect(early).toEqual({ answered: false, posts: 0 });
    expect(two.itemId).toBe(one.itemId);
    await emptied(runtime);
    expect(posts(openCode)).toHaveLength(1);
    expect(fs.existsSync(path.join(dataDir, 'message-queue.json'))).toBe(true);
    await end(runtime);
    spy.mockRestore();
  });

  it('refuses a message it cannot write, and keeps one it cannot remove', async () => {
    const first = createRuntime();
    busy(first.openCode);
    const { runtime, openCode } = first;
    const kept = await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'kept' }), 'client-kept');
    const spy = vi.spyOn(fs.promises, 'rename').mockRejectedValue(new Error('disk full'));

    await expect(runtime.enqueue(SESSION, DIRECTORY, item(), 'client-lost')).rejects.toThrow('disk full');
    await expect(runtime.enqueue('ses_other', DIRECTORY, item())).rejects.toThrow('disk full');
    await expect(runtime.remove(SESSION, kept.itemId)).rejects.toThrow('disk full');
    await expect(runtime.take(SESSION, kept.itemId)).rejects.toThrow('disk full');
    await expect(runtime.takeAll(SESSION)).rejects.toThrow('disk full');
    await expect(runtime.clear(SESSION)).rejects.toThrow('disk full');
    await expect(runtime.cancelEnqueue(SESSION, 'client-kept')).rejects.toThrow('disk full');
    expect(runtime.snapshot().sessions.map((session) => session.items.map((entry) => entry.content))).toEqual([['kept']]);
    spy.mockRestore();

    // Nothing of the failed writes was remembered: the same post is admitted now.
    await expect(runtime.enqueue(SESSION, DIRECTORY, item(), 'client-lost')).resolves.toMatchObject({ itemId: expect.any(String) });
    expect(runtime.sessionSnapshot(SESSION).items).toHaveLength(2);
    expect(posts(openCode)).toEqual([]);
    await end(runtime);
  });

  it('does not send a delivered command again when its removal cannot be written', async () => {
    const { runtime, openCode } = createRuntime();
    openCode.state.commands = [{ name: 'review' }];
    busy(openCode);
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: '/review', text: '/review' }), 'client-command');
    const spy = vi.spyOn(fs.promises, 'rename').mockRejectedValue(new Error('disk full'));
    openCode.state.active = {};
    runtime.release(SESSION);
    await emptied(runtime);
    runtime.release(SESSION);
    await runtime.flush();
    expect(posts(openCode, 'command')).toHaveLength(1);
    await end(runtime);
    spy.mockRestore();
  });

  it('refuses a message when the chat or the queue is full, and drops none', async () => {
    const { runtime, openCode } = createRuntime();
    openCode.state.active = Object.fromEntries([SESSION, ...Array.from({ length: 49 }, (_, index) => `ses_full_${index + 1}`)].map((id) => [id, { type: 'running' }]));
    for (let index = 0; index < 20; index += 1) await runtime.enqueue(SESSION, DIRECTORY, item({ content: `m${index}` }));
    await expect(runtime.enqueue(SESSION, DIRECTORY, item())).rejects.toMatchObject({ status: 409, message: 'message queue is full' });
    for (let index = 1; index < 50; index += 1) await runtime.enqueue(`ses_full_${index}`, DIRECTORY, item());
    await expect(runtime.enqueue('ses_full_50', DIRECTORY, item())).rejects.toMatchObject({ status: 409, message: 'message queue is full' });
    expect(runtime.snapshot().sessions).toHaveLength(50);
    expect(runtime.sessionSnapshot(SESSION).items.map((entry) => entry.content)).toEqual(Array.from({ length: 20 }, (_, index) => `m${index}`));
    await end(runtime);
  });

  const stored = (dataDir) => JSON.parse(fs.readFileSync(path.join(dataDir, 'message-queue.json'), 'utf8')).sessions[SESSION]?.items ?? [];
  // A first look-up soon after the lost answer, then none during the test.
  const checkOnce = (failures) => (failures < 2 ? 1 : 10_000_000);
  const setAsideRow = async ({ runtime, openCode }) => {
    await vi.waitFor(() => expect(lookups(openCode)).toBeGreaterThanOrEqual(1));
    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION).sendingId).toBeNull());
  };

  it('does not send again when the server stops before the answer and the prompt is then cancelled or reverted', async () => {
    const first = createRuntime();
    const { openCode } = first;
    openCode.state.losePrompt = 'hang';
    await first.runtime.enqueue(SESSION, DIRECTORY, item());
    await vi.waitFor(() => expect(posts(openCode)).toHaveLength(1));
    // The server dies here: nothing more is written.
    first.runtime.stop();
    // A cancel in the terminal or a committed revert leaves OpenCode with no record of it.
    openCode.state.prompts.clear();

    const second = createRuntime({ dataDir: first.dataDir, openCode, retryDelayMs: () => 1 });
    second.runtime.start();
    await vi.waitFor(() => expect(lookups(openCode)).toBeGreaterThanOrEqual(3));
    expect(posts(openCode)).toHaveLength(1);
    expect(second.runtime.sessionSnapshot(SESSION).items).toHaveLength(1);
    await end(second.runtime);
  });

  it('has the mark on the disk before the prompt leaves, and sends nothing when it cannot write it', async () => {
    const { runtime, openCode, dataDir } = createRuntime({ retryDelayMs: () => 1 });
    const onDisk = [];
    openCode.state.onPost = (pathname) => { if (pathname.endsWith('/prompt')) onDisk.push(stored(dataDir)[0]?.unanswered); };
    busy(openCode);
    await runtime.enqueue(SESSION, DIRECTORY, item());
    const spy = vi.spyOn(fs.promises, 'rename').mockRejectedValue(new Error('disk full'));
    openCode.state.active = {};
    runtime.release(SESSION);
    await vi.waitFor(() => expect(spy.mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(posts(openCode)).toEqual([]);
    spy.mockRestore();
    await emptied(runtime);
    expect(onDisk).toEqual([true]);
    await end(runtime);
  });

  it('sends after a restart when the prompt was refused before it', async () => {
    const first = createRuntime({ retryDelayMs: () => 10_000_000 });
    first.openCode.state.failNext = /\/prompt$/;
    await first.runtime.enqueue(SESSION, DIRECTORY, item());
    await vi.waitFor(() => expect(posts(first.openCode)).toHaveLength(1));
    await vi.waitFor(() => expect(first.runtime.sessionSnapshot(SESSION).sendingId).toBeNull());
    await end(first.runtime);

    const second = createRuntime({ dataDir: first.dataDir, openCode: first.openCode });
    second.runtime.start();
    await second.runtime.load();
    await emptied(second.runtime);
    expect(posts(first.openCode)).toHaveLength(2);
    await end(second.runtime);
  });

  it.each([502, 503, 504])('does not send again when a gateway answers %s in place of OpenCode', async (status) => {
    const { runtime, openCode } = createRuntime({ retryDelayMs: () => 1 });
    openCode.state.failStatus = status;
    openCode.state.failNext = /\/prompt$/;
    await runtime.enqueue(SESSION, DIRECTORY, item());
    await vi.waitFor(() => expect(lookups(openCode)).toBeGreaterThanOrEqual(3));
    expect(posts(openCode)).toHaveLength(1);
    expect(runtime.sessionSnapshot(SESSION).items).toHaveLength(1);
    await end(runtime);
  });

  it('looks first when the user sends or edits an unanswered row, and settles one OpenCode has', async () => {
    for (const ask of ['send', 'take']) {
      const created = createRuntime({ retryDelayMs: checkOnce });
      const { runtime, openCode } = created;
      openCode.state.losePrompt = 'unanswered';
      const { itemId } = await runtime.enqueue(SESSION, DIRECTORY, item(), `client-late-${ask}`);
      await setAsideRow(created);

      // While OpenCode cannot be asked, the row stays, and OpenCode's own 410 does not read as "received".
      openCode.state.failStatus = 410;
      openCode.state.failNext = /\/inbox$/;
      await expect(runtime[ask](SESSION, itemId)).rejects.toMatchObject({ status: 502 });
      expect(runtime.sessionSnapshot(SESSION).items).toMatchObject([{ unanswered: true }]);

      // OpenCode admitted it late.
      openCode.state.prompts.add(posts(openCode)[0].body.id);
      await expect(runtime[ask](SESSION, itemId)).rejects.toMatchObject({ status: 410 });
      expect(runtime.sessionSnapshot(SESSION).items).toEqual([]);
      await expect(runtime.enqueue(SESSION, DIRECTORY, item(), `client-late-${ask}`)).resolves.toMatchObject({ settled: 'delivered' });
      expect(posts(openCode)).toHaveLength(1);
      await end(runtime);
    }
  });

  it('says that a row was received also when the user sends one of several waiting rows', async () => {
    const { runtime, openCode } = createRuntime({ retryDelayMs: checkOnce });
    openCode.state.onPost = (pathname) => { if (pathname.endsWith('/prompt')) openCode.state.losePrompt = 'unanswered'; };
    busy(openCode);
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'first', text: 'first' }));
    const { itemId } = await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'second', text: 'second' }));
    openCode.state.active = {};
    runtime.release(SESSION);
    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION)).toMatchObject({ sendingId: null, items: [{ unanswered: true }, {}] }));
    runtime.release(SESSION);
    await vi.waitFor(() => expect(posts(openCode)).toHaveLength(2));
    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION)).toMatchObject({ sendingId: null, items: [{ unanswered: true }, { unanswered: true }] }));

    await settle();
    openCode.state.prompts.add(posts(openCode)[1].body.id);
    await expect(runtime.send(SESSION, itemId)).rejects.toMatchObject({ status: 410 });
    expect(runtime.sessionSnapshot(SESSION).items.map((entry) => entry.content)).toEqual(['first']);
    await end(runtime);
  });

  it('sends the saved message again, under the saved ids, when the user sends an unanswered row', async () => {
    const created = createRuntime({ retryDelayMs: checkOnce });
    const { runtime, openCode } = created;
    openCode.state.losePrompt = 'unanswered';
    const context = [{ kind: 'context', text: 'wrapper', metadata: { openchamberContext: { kind: 'chat-quote' } }, instructions: 'read this' }];
    const { itemId } = await runtime.enqueue(SESSION, DIRECTORY, item({ context }));
    await setAsideRow(created);
    const first = sendPosts(openCode, { withPromptId: true });

    // A turn is running: the user's Send steers it, as from any other row.
    busy(openCode);
    await runtime.send(SESSION, itemId);
    expect(runtime.sessionSnapshot(SESSION).items).toEqual([]);
    expect(sendPosts(openCode, { withPromptId: true }).slice(first.length)).toEqual(first);
    await end(runtime);
  });

  it('refuses a take of an unconfirmed row unless it is for Edit', async () => {
    const created = createRuntime({ retryDelayMs: checkOnce });
    created.openCode.state.losePrompt = 'unanswered';
    const { itemId } = await created.runtime.enqueue(SESSION, DIRECTORY, item());
    await setAsideRow(created);

    await expect(created.runtime.take(SESSION, itemId)).rejects.toMatchObject({ status: 409 });
    expect(created.runtime.sessionSnapshot(SESSION).items).toMatchObject([{ id: itemId, unanswered: true }]);
    await expect(created.runtime.take(SESSION, itemId, true)).resolves.toMatchObject({ item: { id: itemId } });
    await end(created.runtime);
  });

  it('keeps an unconfirmed prompt a prompt when a command of its name appears', async () => {
    const created = createRuntime({ retryDelayMs: checkOnce });
    const { runtime, openCode } = created;
    openCode.state.losePrompt = 'unanswered';
    const { itemId } = await runtime.enqueue(SESSION, DIRECTORY, item({ content: '/review a', text: '/review a' }));
    await setAsideRow(created);

    openCode.state.commands = [{ name: 'review' }];
    await runtime.send(SESSION, itemId);
    const sent = sendPosts(openCode, { withPromptId: true });
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    await end(runtime);
  });

  it('does not answer a Send as done when a Remove took the row first', async () => {
    const created = createRuntime({ retryDelayMs: checkOnce });
    const { runtime, openCode } = created;
    openCode.state.losePrompt = 'unanswered';
    const { itemId } = await runtime.enqueue(SESSION, DIRECTORY, item());
    await setAsideRow(created);

    const sending = runtime.send(SESSION, itemId);
    const removing = runtime.remove(SESSION, itemId);
    await expect(sending).rejects.toMatchObject({ status: 404, message: 'message was not sent' });
    await removing;
    expect(posts(openCode)).toHaveLength(1);
    await end(runtime);
  });

  it('keeps the row and its mark when the user\'s send is refused, also over a restart', async () => {
    const created = createRuntime({ retryDelayMs: checkOnce });
    const { runtime, openCode, dataDir } = created;
    openCode.state.losePrompt = 'unanswered';
    const { itemId } = await runtime.enqueue(SESSION, DIRECTORY, item());
    await setAsideRow(created);

    openCode.state.failNext = /\/prompt$/;
    await expect(runtime.send(SESSION, itemId)).rejects.toMatchObject({ status: 502 });
    expect(runtime.sessionSnapshot(SESSION)).toMatchObject({ sendingId: null, items: [{ id: itemId, unanswered: true }] });
    // The first request may still arrive, so the queue itself must go on leaving the row alone.
    expect(stored(dataDir)[0].unanswered).toBe(true);
    await end(runtime);
  });

  it('shows no waiting mark on the item it is sending', async () => {
    const { runtime, openCode } = createRuntime();
    openCode.state.losePrompt = 'hang';
    await runtime.enqueue(SESSION, DIRECTORY, item());
    await vi.waitFor(() => expect(posts(openCode)).toHaveLength(1));
    await runtime.enqueue(SESSION, DIRECTORY, item());
    expect(runtime.sessionSnapshot(SESSION).items[0]).not.toHaveProperty('unanswered');
    runtime.stop();
  });

  it('waits for the turn to end when only a timer fired while the item before was being sent', async () => {
    const { runtime, openCode, emit } = createRuntime();
    runtime.start();
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const answer = openCode.fetchImpl.getMockImplementation();
    openCode.fetchImpl.mockImplementation(async (url, init) => {
      if (new URL(url).pathname.endsWith('/prompt')) await held;
      return answer(url, init);
    });
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'first', text: 'first' }));
    await vi.waitFor(() => expect(posts(openCode)).toHaveLength(1));
    // Queued while the first is in flight: its timer is no sign that a turn ended.
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'second', text: 'second' }));
    await settle();
    release();
    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION)).toMatchObject({ sendingId: null, items: [{ content: 'second' }] }));
    await settle();
    expect(posts(openCode)).toHaveLength(1);

    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await emptied(runtime);
    expect(posts(openCode)).toHaveLength(2);
    await end(runtime);
  });

  it('lets the next message pass an unanswered one that cannot be looked up', async () => {
    const { runtime, openCode } = createRuntime({ retryDelayMs: () => 1 });
    openCode.state.losePrompt = 'unanswered';
    busy(openCode);
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'first', text: 'first' }));
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'second', text: 'second' }));
    // From now on every look-up of the first fails.
    const answer = openCode.fetchImpl.getMockImplementation();
    openCode.fetchImpl.mockImplementation(async (url, init) => {
      const first = posts(openCode)[0]?.body.id;
      return first && new URL(url).pathname.endsWith(`/message/${first}`) ? new Response('boom', { status: 500 }) : answer(url, init);
    });
    openCode.state.active = {};
    runtime.release(SESSION);

    await vi.waitFor(() => expect(posts(openCode).map((post) => post.body.text)).toEqual(['first', 'second']));
    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION).items.map((entry) => entry.content)).toEqual(['first']));
    await end(runtime);
  });

  it('holds the prompt back when a Stop arrives while its mark is being written', async () => {
    const { runtime, openCode, emit, dataDir } = createRuntime({ retryDelayMs: () => 10_000_000 });
    runtime.start();
    const writeFile = fs.promises.writeFile.bind(fs.promises);
    const spy = vi.spyOn(fs.promises, 'writeFile').mockImplementation(async (file, payload, options) => {
      if (String(payload).includes('"unanswered":true')) emit({ type: 'session.idle', properties: { sessionID: SESSION, aborted: true } });
      return writeFile(file, payload, options);
    });
    await runtime.enqueue(SESSION, DIRECTORY, item());
    await vi.waitFor(() => expect(spy.mock.calls.some(([, payload]) => String(payload).includes('"unanswered":true'))).toBe(true));
    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION).sendingId).toBeNull());
    await runtime.flush();
    expect(posts(openCode)).toEqual([]);
    // Nothing left: the row is an ordinary one again.
    expect(stored(dataDir)[0]).not.toHaveProperty('unanswered');
    spy.mockRestore();
    await end(runtime);
  });

  it('sends the next message when another chat\'s slow write held up the record of the one before', async () => {
    const { runtime, openCode, emit } = createRuntime();
    runtime.start();
    busy(openCode);
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'first', text: 'first' }));
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'second', text: 'second' }));
    openCode.state.active = { ses_other: { type: 'running' } };
    const rename = fs.promises.rename.bind(fs.promises);
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    let spy;
    let other;
    openCode.state.onPost = (pathname) => {
      if (spy || !pathname.endsWith('/prompt')) return;
      spy = vi.spyOn(fs.promises, 'rename').mockImplementationOnce(async (from, to) => { await held; return rename(from, to); });
      other = runtime.enqueue('ses_other', DIRECTORY, item());
    };
    runtime.release(SESSION);
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
    // The turn of the first message ends while its removal still waits for the disk.
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await settle(0);
    release();
    await other;

    await vi.waitFor(() => expect(posts(openCode).map((post) => post.body.text)).toEqual(['first', 'second']));
    await end(runtime);
    spy.mockRestore();
  });

  it('looks every held row up in turn', async () => {
    const { runtime, openCode } = createRuntime({ retryDelayMs: () => 1 });
    openCode.state.onPost = (pathname) => { if (pathname.endsWith('/prompt')) openCode.state.losePrompt = 'unanswered'; };
    busy(openCode);
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'first', text: 'first' }));
    await runtime.enqueue(SESSION, DIRECTORY, item({ content: 'second', text: 'second' }));
    openCode.state.active = {};
    runtime.release(SESSION);
    await vi.waitFor(() => expect(posts(openCode)).toHaveLength(2));

    openCode.state.prompts.add(posts(openCode)[1].body.id);
    await vi.waitFor(() => expect(runtime.sessionSnapshot(SESSION).items.map((entry) => entry.content)).toEqual(['first']));
    expect(posts(openCode)).toHaveLength(2);
    await end(runtime);
  });

  it('does not send a scheduled prompt cancelled while its mark is being written', async () => {
    const results = [];
    const { runtime, openCode } = createRuntime({ onScheduledTaskResult: (_task, status) => results.push(status) });
    const writeFile = fs.promises.writeFile.bind(fs.promises);
    const spy = vi.spyOn(fs.promises, 'writeFile').mockImplementation(async (file, payload, options) => {
      if (String(payload).includes('"unanswered":true')) void runtime.cancelScheduledTask('project-1', 'task-1');
      return writeFile(file, payload, options);
    });
    await runtime.enqueue(SESSION, DIRECTORY, item({ sendConfig: {}, scheduledTask: { projectId: 'project-1', taskId: 'task-1' } }));
    await emptied(runtime);
    expect(posts(openCode)).toEqual([]);
    expect(spy.mock.calls.some(([, payload]) => String(payload).includes('"unanswered":true'))).toBe(true);
    await end(runtime);
    spy.mockRestore();
  });

  it('loads a queue file of the old form and gives its message an id before the first send', async () => {
    const dataDir = makeDataDir();
    fs.writeFileSync(path.join(dataDir, 'message-queue.json'), JSON.stringify({
      version: 1, revision: 7, sessions: { [SESSION]: { directory: DIRECTORY, items: [{ id: 'queued-old', createdAt: 1, ...item() }] } },
    }));
    const { runtime, openCode } = createRuntime({ dataDir, retryDelayMs: () => 1 });
    openCode.state.losePrompt = 'answer-lost';
    runtime.start();
    await runtime.load();
    await emptied(runtime);
    expect(posts(openCode)).toHaveLength(1);
    expect(posts(openCode)[0].body.id).toMatch(/^msg_/);
    expect(JSON.parse(fs.readFileSync(path.join(dataDir, 'message-queue.json'), 'utf8'))).toMatchObject({ version: 1, sessions: {} });
    await end(runtime);
  });
});
