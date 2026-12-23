import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createHiddenSessionRegistry } from '../opencode/hidden-sessions.js';
import { resolveSessionDefaults as resolveRealSessionDefaults } from '../scheduled-tasks/session-defaults.js';
import { createAgentMemoryActions } from './actions.js';
import { createAgentMemoryRuntime } from './runtime.js';
import { buildDreamPrompt, createMemoryDreaming, diffDream, isMemorySyncReconciled } from './dreaming.js';

const PROJECT_DIR = '/work/acme';
const PROJECT_ID = 'path_acme';
const PROJECT = { scope: 'project', projectId: PROJECT_ID };
const DAY = 24 * 60 * 60 * 1000;

let rootDir;
let memory;
let idCounter;
let afterTempWrite;

beforeEach(async () => {
  rootDir = await fsPromises.mkdtemp(path.join(await fsPromises.realpath(os.tmpdir()), 'oc-dreaming-'));
  idCounter = 0;
  afterTempWrite = null;
  memory = createAgentMemoryRuntime({
    fsPromises: {
      ...fsPromises,
      async writeFile(file, ...args) {
        await fsPromises.writeFile(file, ...args);
        await afterTempWrite?.(file);
      },
    },
    path,
    userConfigRoot: path.join(rootDir, 'config'),
    projectsDirPath: path.join(rootDir, 'config', 'projects'),
    createId: () => `mem-${++idCounter}`,
  });
});

afterEach(async () => {
  await fsPromises.rm(rootDir, { recursive: true, force: true });
});

const WORDS = ['amber', 'basalt', 'cobalt', 'dune', 'ember', 'fjord', 'granite', 'harbor', 'indigo', 'jasper', 'kelp', 'lagoon', 'meadow', 'nickel'];

const fill = async (count, target = PROJECT) => {
  for (let index = 0; index < count; index += 1) {
    const word = WORDS[index];
    await memory.create(target, { title: `Fact ${index}`, body: `${word} ${word}stone ${word}field ${word}wood` });
  }
};

const memoryAction = (action, input) => createAgentMemoryActions({
  agentMemoryRuntime: memory,
  resolveProjectId: async () => PROJECT_ID,
  createError: (message, status) => Object.assign(new Error(message), { status }),
}).execute(action, { scope: 'project', ...input }, PROJECT_DIR, 'ses_dream');

/**
 * A stand-in OpenCode: records each request, answers the routes a pass uses,
 * and plays the agent on `prompt` through `onPrompt`.
 */
const createOpenCode = ({ active = {}, onCreate = async () => {}, onPrompt = async () => {}, reply = 'Done.\nDREAM {"project": 1, "global": 0, "toDocs": ["mem-6", "mem-3"]}', hangWait = false } = {}) => {
  // The pass's own session reads as running for one look after its prompt, or for good with `hangWait`.
  let runningLooks = 0;
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const { pathname, search } = new URL(url);
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, pathname, search, body, headers: init.headers });
    const json = (value) => new Response(JSON.stringify(value), { status: 200 });
    if (method === 'GET' && pathname === '/api/session/active') {
      const prompt = calls.find((call) => call.method === 'POST' && call.pathname.endsWith('/prompt'));
      if (!prompt) return json({ data: active });
      const sessionID = prompt.pathname.split('/')[3];
      runningLooks += 1;
      return json({ data: hangWait || runningLooks <= 1 ? { [sessionID]: { type: 'running' } } : {} });
    }
    if (method === 'GET' && pathname === '/api/session') return json({ data: [] });
    if (method === 'POST' && pathname === '/api/session') {
      await onCreate();
      return json({ data: { id: 'ses_dream' } });
    }
    if (method === 'POST' && pathname.endsWith('/prompt')) {
      runningLooks = 0;
      await onPrompt(body);
      return json({ data: {} });
    }
    if (method === 'POST' && pathname.endsWith('/wait')) {
      if (hangWait) {
        await new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
      }
      return json({ data: {} });
    }
    if (method === 'GET' && pathname.endsWith('/message')) {
      return json({ data: [{ type: 'assistant', content: [{ type: 'text', text: reply }] }] });
    }
    return json({});
  };
  return { calls, fetchImpl };
};

const createDreaming = ({ openCode, settings = {}, clock = { now: Date.now() }, hiddenSessions = createHiddenSessionRegistry(), passTimeoutMs, resolveProjectId = async () => PROJECT_ID, log = () => {}, memorySyncReady, measureIndex = () => ({ budget: 8000, used: 100, omitted: 0 }), chatsScope, resolveSessionDefaults = () => ({ providerID: 'zai', modelID: 'glm', variant: null, agent: null }) } = {}) => createMemoryDreaming({
  agentMemoryRuntime: memory,
  readSettings: async () => ({
    agentMemoryToolEnabled: true,
    agentMemoryDreamingEnabled: true,
    projects: [{ id: 'acme', path: PROJECT_DIR }],
    ...settings,
  }),
  resolveProjectId,
  measureIndex,
  hiddenSessions,
  buildOpenCodeUrl: (pathname) => `http://opencode.test${pathname}`,
  getOpenCodeAuthHeaders: () => ({}),
  resolveSessionDefaults,
  fetchImpl: openCode.fetchImpl,
  now: () => clock.now,
  setTimer: (callback, ms) => setTimeout(callback, Math.min(ms, passTimeoutMs ?? ms)),
  passTimeoutMs,
  pollIntervalMs: 1,
  log,
  memorySyncReady,
  chatsScope,
});

describe('when a pass runs', () => {
  const prompts = (openCode) => openCode.calls.filter(({ method, pathname }) => method === 'POST' && pathname.endsWith('/prompt')).length;
  const moveMemory = async () => {
    const file = memory.resolveTarget(PROJECT).filePath;
    const moved = path.join(rootDir, 'moved-memory.json');
    await fsPromises.rename(file, moved);
    await fsPromises.symlink(moved, file);
    return async () => {
      await fsPromises.unlink(file);
      await fsPromises.rename(moved, file);
    };
  };

  test('retargeted memory has an independent dream cycle and switching back restores its own undo', async () => {
    await fill(12);
    const file = memory.resolveTarget(PROJECT).filePath;
    const dreamFile = path.join(path.dirname(file), 'memory-dream.json');
    const original = (await memory.read(PROJECT)).entries;
    await memory.remove(PROJECT, original[0].id);
    const after = original.slice(1).map(({ id, updatedAt }) => ({ id, updatedAt }));
    await memory.recordDream(PROJECT, { lastRunAt: 123, record: { finishedAt: 123 }, snapshot: original, after });
    const prior = await fsPromises.readFile(dreamFile, 'utf8');
    const restore = await moveMemory();
    expect((await memory.readDreamState(PROJECT)).record).toBeNull();
    expect(await memory.undoDream(PROJECT)).toBeNull();
    expect((await memory.read(PROJECT)).entries).toHaveLength(11);
    const clock = { now: Date.now() + DAY };
    const openCode = createOpenCode();
    const dreaming = createDreaming({ openCode, clock });
    await dreaming.check();
    clock.now += 60 * 60 * 1000;
    await createDreaming({ openCode, clock }).check();
    expect(prompts(openCode)).toBe(1);
    expect((await memory.readDreamState(PROJECT)).record).toMatchObject({ status: 'done' });
    expect(await fsPromises.readFile(dreamFile, 'utf8')).toBe(prior);
    await restore();
    expect((await memory.readDreamState(PROJECT)).lastRunAt).toBe(123);
    expect((await memory.undoDream(PROJECT)).entries.map(({ id }) => id).sort()).toEqual(original.map(({ id }) => id).sort());
  });

  test('checks the dream binding immediately before prompting and after the model returns', async () => {
    await fill(12);
    const clock = { now: Date.now() + DAY };
    let restore;
    const beforePrompt = createOpenCode({ onCreate: async () => { restore = await moveMemory(); } });
    await createDreaming({ openCode: beforePrompt, clock }).check();
    expect(prompts(beforePrompt)).toBe(0);
    expect(beforePrompt.calls.some(({ method }) => method === 'DELETE')).toBe(true);
    await restore();

    const duringPrompt = createOpenCode({ onPrompt: moveMemory });
    await createDreaming({ openCode: duringPrompt, clock }).check();
    expect(prompts(duringPrompt)).toBe(1);
    expect((await memory.readDreamState(PROJECT)).record).toBeNull();
    const next = createOpenCode();
    const dreaming = createDreaming({ openCode: next, clock });
    await dreaming.check();
    clock.now += 60 * 60 * 1000;
    await dreaming.check();
    expect(prompts(next)).toBe(1);
    expect((await memory.readDreamState(PROJECT)).record).toMatchObject({ status: 'done' });
  });

  for (const action of ['memory.save', 'memory.delete']) {
    test(`refuses ${action} after rebind and records only the actions on the original store`, async () => {
      await fill(12);
      const file = memory.resolveTarget(PROJECT).filePath;
      const original = path.join(rootDir, 'original.json');
      const replacement = path.join(rootDir, 'replacement.json');
      const oldBytes = await fsPromises.readFile(file, 'utf8');
      await fsPromises.rename(file, original);
      await fsPromises.symlink(original, file);
      await fsPromises.writeFile(replacement, oldBytes);
      const [first, second] = (await memory.read(PROJECT)).entries;
      let committed;
      const logs = [];
      const openCode = createOpenCode({ onPrompt: async () => {
        await memoryAction('memory.delete', { memoryId: first.id });
        committed = await fsPromises.readFile(original, 'utf8');
        await fsPromises.unlink(file);
        await fsPromises.symlink(replacement, file);
        await expect(memoryAction(action, { memoryId: second.id, title: second.title, body: 'Must not reach replacement.' }))
          .rejects.toMatchObject({ status: 409 });
      } });
      await createDreaming({ openCode, log: (line) => logs.push(line) }).check();
      expect(prompts(openCode)).toBe(1);
      expect(await fsPromises.readFile(original, 'utf8')).toBe(committed);
      expect(await fsPromises.readFile(replacement, 'utf8')).toBe(oldBytes);
      expect((await memory.readDreamState(PROJECT)).record).toBeNull();
      expect(logs).toContain(`pass in ${PROJECT_DIR} failed: Memory target changed or is outside the dreaming pass`);
      expect(await memory.undoDream(PROJECT)).toBeNull();
      await expect(memoryAction('memory.delete', { memoryId: second.id })).rejects.toMatchObject({ status: 409 });
      expect(await fsPromises.readFile(replacement, 'utf8')).toBe(oldBytes);
      await memory.update(PROJECT, second.id, { body: 'Manual edit is allowed.' }, { origin: 'user' });
      expect((await memory.read(PROJECT)).entries.find(({ id }) => id === second.id)?.body).toBe('Manual edit is allowed.');
      await fsPromises.unlink(file);
      await fsPromises.symlink(original, file);
      expect((await memory.readDreamState(PROJECT)).record).toMatchObject({ status: 'failed', removed: 1, rewritten: 0 });
      const undo = await memory.undoDream(PROJECT);
      expect(undo.entries.find(({ id }) => id === first.id)).toEqual(first);
    });
  }

  test('refuses to commit the prepared memory write if the link changes before rename', async () => {
    await fill(12);
    const file = memory.resolveTarget(PROJECT).filePath;
    const original = path.join(rootDir, 'pinned.json');
    const replacement = path.join(rootDir, 'other.json');
    const bytes = await fsPromises.readFile(file, 'utf8');
    await fsPromises.rename(file, original);
    await fsPromises.symlink(original, file);
    await fsPromises.writeFile(replacement, bytes);
    const [entry] = (await memory.read(PROJECT)).entries;
    const openCode = createOpenCode({ onPrompt: async () => {
      afterTempWrite = async (temporary) => {
        if (!temporary.startsWith(`${original}.tmp-`)) return;
        await fsPromises.unlink(file);
        await fsPromises.symlink(replacement, file);
      };
      await expect(memoryAction('memory.delete', { memoryId: entry.id })).rejects.toMatchObject({ status: 409 });
    } });
    await createDreaming({ openCode }).check();
    expect(await fsPromises.readFile(original, 'utf8')).toBe(bytes);
    expect(await fsPromises.readFile(replacement, 'utf8')).toBe(bytes);
    expect((await fsPromises.readdir(rootDir)).some((name) => name.includes('.tmp-'))).toBe(false);
  });

  test('does nothing while dreaming is off', async () => {
    await fill(12);
    const openCode = createOpenCode();
    await createDreaming({ openCode, settings: { agentMemoryDreamingEnabled: false } }).check();
    // Only the look for sessions an earlier server left behind.
    expect(openCode.calls.map((call) => `${call.method} ${call.pathname}`)).toEqual(['GET /api/session']);
  });

  test('waits while a session is running', async () => {
    await fill(12);
    const openCode = createOpenCode({ active: { ses_user: { type: 'busy' } } });
    await createDreaming({ openCode }).check();
    expect(openCode.calls.some((call) => call.method === 'POST' && call.pathname === '/api/session')).toBe(false);
  });

  test('waits until memory sync has reconciled the account copy', async () => {
    await fill(12);
    const openCode = createOpenCode();
    let ready = false;
    const dreaming = createDreaming({ openCode, memorySyncReady: () => ready });
    await dreaming.check();
    expect(openCode.calls.some((call) => call.method === 'POST' && call.pathname === '/api/session')).toBe(false);
    ready = true;
    await dreaming.check();
    expect(openCode.calls.some((call) => call.method === 'POST' && call.pathname === '/api/session')).toBe(true);
  });

  test('reads memory sync as reconciled only after a round or while it is off', () => {
    const status = (memory) => ({ state: 'idle', lastSyncedAt: null, namespaces: memory ? { memory } : {} });
    expect(isMemorySyncReconciled(null)).toBe(true);
    expect(isMemorySyncReconciled(status(null))).toBe(true);
    expect(isMemorySyncReconciled(status({ state: 'idle', lastSyncedAt: null }))).toBe(false);
    expect(isMemorySyncReconciled(status({ state: 'needs-choice', lastSyncedAt: null }))).toBe(false);
    expect(isMemorySyncReconciled(status({ state: 'error', lastSyncedAt: null }))).toBe(false);
    expect(isMemorySyncReconciled(status({ state: 'error', lastSyncedAt: 5 }))).toBe(true);
    expect(isMemorySyncReconciled(status({ state: 'disabled', lastSyncedAt: null }))).toBe(true);
    expect(isMemorySyncReconciled(status({ state: 'blocked-by-policy', lastSyncedAt: null }))).toBe(true);
  });

  test('skips a store with too few changes', async () => {
    await fill(3);
    const openCode = createOpenCode();
    await createDreaming({ openCode }).check();
    expect(openCode.calls.some((call) => call.pathname === '/api/session' && call.method === 'POST')).toBe(false);
  });

  test('runs again only a day after the last pass', async () => {
    await fill(12);
    const clock = { now: Date.now() };
    await memory.recordDream(PROJECT, { lastRunAt: clock.now - DAY / 2, record: { finishedAt: clock.now - DAY / 2 }, snapshot: null });
    const openCode = createOpenCode();
    await createDreaming({ openCode, clock }).check();
    expect(openCode.calls.some((call) => call.pathname === '/api/session' && call.method === 'POST')).toBe(false);

    clock.now += DAY;
    await createDreaming({ openCode, clock }).check();
    expect(openCode.calls.some((call) => call.pathname === '/api/session' && call.method === 'POST')).toBe(true);
  });

  test('an overflowing index waits the day after a pass, also when an undo brought the overflow back', async () => {
    await fill(12);
    const clock = { now: Date.now() };
    const measureIndex = ({ project }) => ({ budget: 8000, used: 8000, omitted: Math.max(0, project.length - 11) });
    const first = createOpenCode({ onPrompt: async () => {
      await memoryAction('memory.delete', { memoryId: (await memory.read(PROJECT)).entries[0].id });
    } });
    await createDreaming({ openCode: first, clock, measureIndex }).check();
    expect(prompts(first)).toBe(1);
    expect((await memory.readDreamState(PROJECT)).record).toMatchObject({ status: 'done', removed: 0, merged: 1 });
    expect((await memory.read(PROJECT)).entries).toHaveLength(11);

    expect((await memory.undoDream(PROJECT)).record.undone).toBe(true);
    expect((await memory.read(PROJECT)).entries).toHaveLength(12);

    clock.now += DAY - 60 * 1000;
    const sameDay = createOpenCode();
    await createDreaming({ openCode: sameDay, clock, measureIndex }).check();
    expect(sameDay.calls.some((call) => call.pathname === '/api/session' && call.method === 'POST')).toBe(false);
    expect((await memory.read(PROJECT)).entries).toHaveLength(12);

    clock.now += 2 * 60 * 1000;
    const nextDay = createOpenCode();
    await createDreaming({ openCode: nextDay, clock, measureIndex }).check();
    expect(prompts(nextDay)).toBe(1);
  });
});

describe('the managed chats folder', () => {
  const CHATS_DIR = '/work/chats';
  const CHATS = { scope: 'project', projectId: 'path_chats' };
  const GLOBAL = { scope: 'global' };

  test('is a candidate even when the settings do not list it, with the global store paired to it', async () => {
    await fill(12, CHATS);
    await fill(12, GLOBAL);
    const openCode = createOpenCode();
    await createDreaming({
      openCode,
      settings: { projects: [] },
      resolveProjectId: async (directory) => (directory === CHATS_DIR ? CHATS.projectId : PROJECT_ID),
      chatsScope: { id: CHATS.projectId, root: CHATS_DIR },
    }).check();
    const create = openCode.calls.find((call) => call.method === 'POST' && call.pathname === '/api/session');
    expect(create?.body.location.directory).toBe(CHATS_DIR);
    const [prompt] = openCode.calls.filter((call) => call.method === 'POST' && call.pathname.endsWith('/prompt'));
    expect(prompt.body.text).toContain(`## Project memory (scope "project", project at ${CHATS_DIR})`);
    expect(prompt.body.text).toContain('## The user\'s memory (scope "global")');
    expect((await memory.readDreamState(CHATS)).record).toMatchObject({ status: 'done' });
    expect((await memory.readDreamState(GLOBAL)).record).toMatchObject({ status: 'done' });
  });

  test('runs on the dreaming model, else the Chats defaults, else the global ones', async () => {
    await fill(12, CHATS);
    const clock = { now: Date.now() };
    const defaults = { projects: [], defaultModel: 'anthropic/global', defaultVariant: 'high' };
    const chats = { chatsDefaultModel: 'openai/chats', chatsDefaultVariant: 'low' };
    const modelWith = async (settings) => {
      await memory.recordDream(CHATS, { lastRunAt: null, record: null, snapshot: null });
      const openCode = createOpenCode();
      await createDreaming({
        openCode,
        clock,
        settings: { ...defaults, ...settings },
        resolveProjectId: async () => CHATS.projectId,
        resolveSessionDefaults: resolveRealSessionDefaults,
        chatsScope: { id: CHATS.projectId, root: CHATS_DIR },
      }).check();
      return openCode.calls.find((call) => call.method === 'POST' && call.pathname === '/api/session')?.body.model;
    };
    expect(await modelWith(chats)).toEqual({ providerID: 'openai', id: 'chats', variant: 'low' });
    expect(await modelWith({ chatsDefaultModel: '', chatsDefaultVariant: '' })).toEqual({ providerID: 'anthropic', id: 'global', variant: 'high' });
    expect(await modelWith({ ...chats, agentMemoryDreamingModel: 'zai/dream' })).toEqual({ providerID: 'zai', id: 'dream' });
  });

  test('leaves a global-only pass to a configured project when the active one is unavailable', async () => {
    await fill(12, GLOBAL);
    const clock = { now: Date.now() };
    // Dreamed last, so the chats folder is the newest candidate.
    await memory.recordDream(CHATS, { lastRunAt: clock.now - 1000, record: { finishedAt: clock.now - 1000 }, snapshot: null });
    const openCode = createOpenCode();
    await createDreaming({
      openCode,
      clock,
      settings: { activeProjectId: 'gone', projects: [{ id: 'acme', path: PROJECT_DIR, defaultModel: 'openai/project-model' }] },
      resolveProjectId: async (directory) => (directory === CHATS_DIR ? CHATS.projectId : PROJECT_ID),
      resolveSessionDefaults: resolveRealSessionDefaults,
      chatsScope: { id: CHATS.projectId, root: CHATS_DIR },
    }).check();
    const create = openCode.calls.find((call) => call.method === 'POST' && call.pathname === '/api/session');
    expect(create?.body.location.directory).toBe(PROJECT_DIR);
    expect(create?.body.model).toEqual({ providerID: 'openai', id: 'project-model' });
    expect((await memory.readDreamState(GLOBAL)).record).toMatchObject({ status: 'done' });
  });
});

describe('a pass', () => {
  test('runs hidden, records what changed and removes its session', async () => {
    await fill(12);
    const hiddenSessions = createHiddenSessionRegistry();
    let hiddenDuringRun = false;
    const openCode = createOpenCode({
      onPrompt: async () => {
        // The agent folds Fact 0 into Fact 1, drops Fact 2, rewrites Fact 3.
        const entries = (await memory.read(PROJECT)).entries;
        const byTitle = (title) => entries.find((entry) => entry.title === title);
        hiddenDuringRun = hiddenSessions.has('ses_dream');
        await memoryAction('memory.save', { memoryId: byTitle('Fact 1').id, title: 'Fact 1', body: 'Facts 0 and 1 together.' });
        await memoryAction('memory.delete', { memoryId: byTitle('Fact 0').id });
        await memoryAction('memory.delete', { memoryId: byTitle('Fact 2').id });
        await memoryAction('memory.save', { memoryId: byTitle('Fact 3').id, title: 'Fact 3', body: 'True now.' });
      },
    });
    await createDreaming({ openCode, hiddenSessions }).check();

    const create = openCode.calls.find((call) => call.method === 'POST' && call.pathname === '/api/session');
    expect(create.body.metadata).toEqual({ hidden: true, openchamber: { kind: 'memory-dream' } });
    expect(create.body.model).toEqual({ providerID: 'zai', id: 'glm' });
    expect(create.body.permissions[0]).toEqual({ action: '*', resource: '*', effect: 'deny' });
    expect(create.body.permissions).toContainEqual({ action: 'execute', resource: '*', effect: 'allow' });
    expect(hiddenDuringRun).toBe(true);
    // Still hidden after the pass: events that trail the delete stay unseen.
    expect(hiddenSessions.has('ses_dream')).toBe(true);
    expect(openCode.calls.some((call) => call.method === 'DELETE' && call.pathname === '/api/session/ses_dream')).toBe(true);

    const state = await memory.readDreamState(PROJECT);
    expect(state.record).toMatchObject({ status: 'done', merged: 1, removed: 1, rewritten: 2 });
    // Fact 2 (mem-3) was deleted by the pass, so only the entry still there is offered for the docs.
    expect(state.record.toDocs).toEqual(['mem-6']);
    expect(state.snapshot).toHaveLength(12);
  });

  test('uses the model chosen for dreaming', async () => {
    await fill(12);
    const openCode = createOpenCode();
    await createDreaming({ openCode, settings: { agentMemoryDreamingModel: 'openai/gpt-mini', agentMemoryDreamingVariant: 'low' } }).check();
    const create = openCode.calls.find((call) => call.method === 'POST' && call.pathname === '/api/session');
    expect(create.body.model).toEqual({ providerID: 'openai', id: 'gpt-mini', variant: 'low' });
  });

  test('a pass that does not finish in time is stopped and recorded as failed', async () => {
    await fill(12);
    const openCode = createOpenCode({ hangWait: true, onPrompt: async () => {
      const entries = (await memory.read(PROJECT)).entries;
      await memoryAction('memory.delete', { memoryId: entries[0].id });
    } });
    await createDreaming({ openCode, passTimeoutMs: 20 }).check();

    expect(openCode.calls.some((call) => call.pathname.endsWith('/interrupt'))).toBe(true);
    const state = await memory.readDreamState(PROJECT);
    expect(state.record).toMatchObject({ status: 'failed', error: 'The pass did not finish in time', removed: 1 });
    // What it changed before stopping can still be undone.
    expect(state.snapshot).toHaveLength(12);
  });
});

describe('a store that cannot be read', () => {
  const BROKEN_DIR = '/work/broken';
  const BROKEN = { scope: 'project', projectId: 'path_broken' };
  const GLOBAL = { scope: 'global' };
  const twoProjects = {
    settings: { projects: [{ id: 'broken', path: BROKEN_DIR }, { id: 'acme', path: PROJECT_DIR }] },
    resolveProjectId: async (directory) => (directory === BROKEN_DIR ? BROKEN.projectId : PROJECT_ID),
  };
  const passes = (openCode) => openCode.calls.filter((call) => call.method === 'POST' && call.pathname.endsWith('/prompt'));
  const passDirectory = (openCode) => openCode.calls.find((call) => call.method === 'POST' && call.pathname === '/api/session')?.body.location.directory;

  /** Fills a scope, then replaces its store with a valid-JSON document missing its entries; returns both byte sets. */
  const corrupt = async (target) => {
    await fill(12, target);
    const filePath = memory.resolveTarget(target).filePath;
    const valid = await fsPromises.readFile(filePath);
    await fsPromises.writeFile(filePath, '{}');
    return { filePath, valid, broken: await fsPromises.readFile(filePath) };
  };

  test('a broken project store is skipped, a healthy project still dreams, and the repaired one dreams later', async () => {
    const broken = await corrupt(BROKEN);
    await fill(12);
    const logged = [];
    const clock = { now: Date.now() };
    const openCode = createOpenCode();
    await createDreaming({ openCode, clock, ...twoProjects, log: (line) => logged.push(line) }).check();

    expect(passDirectory(openCode)).toBe(PROJECT_DIR);
    expect(await fsPromises.readFile(broken.filePath)).toEqual(broken.broken);
    expect(logged.some((line) => line.includes(`skipped project memory of ${BROKEN_DIR}`))).toBe(true);
    expect((await memory.readDreamState(BROKEN)).record).toBeNull();

    await fsPromises.writeFile(broken.filePath, broken.valid);
    clock.now += 1000;
    const afterRepair = createOpenCode();
    await createDreaming({ openCode: afterRepair, clock, ...twoProjects }).check();
    expect(passDirectory(afterRepair)).toBe(BROKEN_DIR);
    expect((await memory.readDreamState(BROKEN)).record).toMatchObject({ status: 'done' });
  });

  test('a broken global store stays out of the pass, the project still dreams, and the repaired one dreams later', async () => {
    const broken = await corrupt(GLOBAL);
    await fill(12);
    const logged = [];
    const clock = { now: Date.now() };
    const openCode = createOpenCode();
    await createDreaming({ openCode, clock, log: (line) => logged.push(line) }).check();

    const [prompt] = passes(openCode);
    expect(prompt.body.text).toContain('## Project memory');
    expect(prompt.body.text).not.toContain('The user\'s memory (scope "global")');
    expect(await fsPromises.readFile(broken.filePath)).toEqual(broken.broken);
    expect(logged.some((line) => line.includes('skipped global memory'))).toBe(true);
    expect((await memory.readDreamState(GLOBAL)).record).toBeNull();
    expect((await memory.readDreamState(PROJECT)).record).toMatchObject({ status: 'done' });

    await fsPromises.writeFile(broken.filePath, broken.valid);
    const afterRepair = createOpenCode({ reply: 'Done.\nDREAM {"project": 0, "global": 0, "toDocs": []}' });
    await createDreaming({ openCode: afterRepair, clock }).check();
    const [repaired] = passes(afterRepair);
    expect(repaired.body.text).toContain('The user\'s memory (scope "global")');
    expect((await memory.readDreamState(GLOBAL)).record).toMatchObject({ status: 'done' });
  });
});

describe('a failed turn', () => {
  test('a provider error is recorded as a failure, not as nothing to tidy', async () => {
    await fill(12);
    const openCode = createOpenCode();
    const fetchImpl = openCode.fetchImpl;
    openCode.fetchImpl = async (url, init = {}) => {
      if (new URL(url).pathname.endsWith('/message')) {
        return new Response(JSON.stringify({ data: [
          { type: 'idle', outcome: 'failed', error: { message: 'Free usage limit reached.' } },
          { type: 'assistant', finish: 'error', content: [] },
        ] }), { status: 200 });
      }
      return fetchImpl(url, init);
    };
    await createDreaming({ openCode }).check();
    const state = await memory.readDreamState(PROJECT);
    expect(state.record).toMatchObject({ status: 'failed', error: 'Free usage limit reached.' });
    expect(state.snapshot).toBeNull();
  });
});

describe('pieces', () => {
  test('diffDream counts deleted and rewritten entries', () => {
    const before = [{ id: 'a', title: 'A', body: 'x', type: 'fact' }, { id: 'b', title: 'B', body: 'y', type: 'fact' }, { id: 'c', title: 'C', body: 'z', type: 'fact' }];
    const after = [{ id: 'a', title: 'A', body: 'x', type: 'fact' }, { id: 'b', title: 'B', body: 'changed', type: 'fact' }];
    expect(diffDream(before, after)).toEqual({ deleted: 1, rewritten: 1 });
  });

  test('the prompt names the overflow and carries every entry with its id', () => {
    const prompt = buildDreamPrompt({
      directory: PROJECT_DIR,
      project: [{ id: 'mem-1', type: 'fact', title: 'Uses bun', body: 'Tests run with bun.', updatedAt: 0 }],
      global: null,
      index: { budget: 8000, used: 9000, omitted: 12 },
    });
    expect(prompt).toContain('"memoryId":"mem-1"');
    expect(prompt).toContain('12 titles do not fit now');
    expect(prompt).not.toContain('The user\'s memory (scope "global")');
    expect(prompt).toContain('belong in the project\'s agent docs');
  });
});
