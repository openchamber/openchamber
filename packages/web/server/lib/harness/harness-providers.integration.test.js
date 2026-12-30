import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createHarnessService } from './index.js';
import { PiHarnessAdapter } from './adapters/pi/adapter.js';
import { ClaudeHarnessAdapter } from './adapters/claude/adapter.js';
import { CodexHarnessAdapter } from './adapters/codex/adapter.js';
import { AcpHarnessAdapter } from './adapters/acp/adapter.js';
import { OmpHarnessAdapter } from './adapters/omp/adapter.js';
import { MuseHarnessAdapter } from './adapters/muse/adapter.js';
import { BUILTIN_HARNESS_PROVIDERS } from './providers.js';

const fixture = (name) => fileURLToPath(new URL(`./test-fixtures/${name}`, import.meta.url));
const FIXTURES = {
  pi: fixture('fake-pi.mjs'),
  claude: fixture('fake-claude.mjs'),
  codex: fixture('fake-codex.mjs'),
  acp: fixture('fake-acp.mjs'),
  omp: fixture('fake-omp.mjs'),
  muse: fixture('fake-muse.mjs'),
};
const CORE_IDS = ['pi', 'claude', 'codex', 'antigravity', 'copilot', 'mistral-vibe', 'fx', 'hoplite', 'omp', 'muse'];
const CORE_KINDS = {
  pi: 'pi',
  claude: 'claude',
  codex: 'codex',
  antigravity: 'acp',
  copilot: 'acp',
  'mistral-vibe': 'acp',
  fx: 'acp',
  hoplite: 'acp',
  omp: 'omp',
  muse: 'muse',
};

const fixtureFor = (id) => {
  if (id === 'claude') return FIXTURES.claude;
  if (id === 'codex') return FIXTURES.codex;
  if (id === 'omp') return FIXTURES.omp;
  if (id === 'muse') return FIXTURES.muse;
  if (id === 'pi') return FIXTURES.pi;
  return FIXTURES.acp;
};

const makeSettings = (enabledIds) => ({
  agentHarnesses: CORE_IDS.map((id) => ({
    id,
    kind: CORE_KINDS[id],
    command: [process.execPath, fixtureFor(id)],
    enabled: enabledIds.includes(id),
  })),
});

const buildAdapter = (config) => {
  const command = config.command;
  if (config.kind === 'pi') return new PiHarnessAdapter({ id: config.id, command });
  if (config.kind === 'claude') return new ClaudeHarnessAdapter({ id: config.id, command });
  if (config.kind === 'codex') return new CodexHarnessAdapter({ id: config.id, command });
  if (config.kind === 'acp') return new AcpHarnessAdapter({ id: config.id, kind: 'acp', command, defaultCommand: command ?? [] });
  if (config.kind === 'omp') return new OmpHarnessAdapter({ id: config.id, command });
  if (config.kind === 'muse') return new MuseHarnessAdapter({ id: config.id, command });
  throw new Error(`Unsupported kind ${config.kind}`);
};

const createTestHarness = async (enabledIds, existingDataDir) => {
  const dataDir = existingDataDir ?? await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-harness-providers-'));
  const events = [];
  const settings = makeSettings(enabledIds);
  const service = createHarnessService({
    dataDir,
    readSettings: () => settings,
    adapterFactory: buildAdapter,
    publish: (event) => {
      events.push({ type: event.type, properties: event.properties });
    },
  });
  const app = express();
  service.registerRoutes(app);
  return { dataDir, service, app, events, enabledIds };
};

const cleanup = async (testHarness) => {
  if (!testHarness) return;
  await testHarness.service.close();
  await fs.rm(testHarness.dataDir, { recursive: true, force: true });
};

const waitFor = async (check, timeoutMs = 8_000) => {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const result = await check();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw lastError ?? new Error('Timed out waiting for condition');
};

const createSession = async (testHarness, body) => {
  const response = await request(testHarness.app)
    .post('/api/harness/sessions')
    .send({ directory: testHarness.dataDir, ...body })
    .expect(201);
  return response.body;
};

const sendPrompt = async (testHarness, sessionId, text, extra = {}) => {
  const response = await request(testHarness.app)
    .post(`/api/harness/sessions/${sessionId}/prompt`)
    .send({ content: [{ type: 'text', text }], ...extra })
    .expect(202);
  return response.body;
};

const waitForIdle = async (testHarness, sessionId) => waitFor(async () => {
  const response = await request(testHarness.app).get(`/api/harness/sessions/${sessionId}`).expect(200);
  if (response.body.status === 'error') throw new Error(`Session failed: ${response.body.lastError?.message}`);
  return response.body.status === 'idle' ? response.body : null;
});

const waitForTimeline = async (testHarness, sessionId, predicate) => waitFor(async () => {
  const response = await request(testHarness.app).get(`/api/harness/sessions/${sessionId}/timeline?limit=500`).expect(200);
  return predicate(response.body.entries) ? response.body.entries : null;
});

const waitForPending = async (testHarness, sessionId) => waitFor(async () => {
  const response = await request(testHarness.app).get(`/api/harness/sessions/${sessionId}`).expect(200);
  return response.body.pendingRequests.length > 0 ? response.body.pendingRequests[0] : null;
});

const timelineEntries = async (testHarness, sessionId) => {
  const response = await request(testHarness.app).get(`/api/harness/sessions/${sessionId}/timeline?limit=500`).expect(200);
  return response.body.entries;
};

describe('harness providers', () => {
  let testHarness = null;

  afterEach(async () => {
    await cleanup(testHarness);
    testHarness = null;
  });

  it('lists built-in providers and catalogs with per-provider snapshots', async () => {
    testHarness = await createTestHarness(['claude', 'codex', 'antigravity', 'omp', 'muse']);
    const response = await request(testHarness.app).get('/api/harnesses').expect(200);
    const byId = new Map(response.body.harnesses.map((entry) => [entry.id, entry]));
    expect(byId.size).toBe(BUILTIN_HARNESS_PROVIDERS.length);
    expect([...byId.keys()]).toEqual(expect.arrayContaining(['pi', 'claude', 'codex', 'antigravity', 'copilot', 'mistral-vibe', 'fx', 'hoplite', 'omp', 'muse', 'cursor', 'gemini', 'qwen-code']));

    const claude = byId.get('claude');
    expect(claude).toMatchObject({ kind: 'claude', source: 'builtin', status: 'ready', enabled: true });
    expect(claude.catalog.models.map((model) => model.id)).toEqual(['default', 'sonnet']);
    expect(claude.catalog.models[0]).toMatchObject({
      contextWindowMaxTokens: 200000,
      maxOutputTokens: 128000,
      inputModalities: ['text', 'image'],
    });
    expect(claude.catalog.modes.map((mode) => mode.id)).toEqual(['plan', 'default', 'acceptEdits', 'auto', 'bypassPermissions']);
    expect(claude.catalog.defaultModeId).toBe('auto');
    expect(claude.catalog.thinkingOptions.map((option) => option.id)).toEqual(['low', 'medium', 'high']);

    const codex = byId.get('codex');
    expect(codex).toMatchObject({ kind: 'codex', status: 'ready' });
    expect(codex.catalog.models.map((model) => model.id)).toEqual(['gpt-5', 'gpt-5-mini']);
    expect(codex.catalog.models[0]).toMatchObject({
      contextWindowMaxTokens: 272000,
      inputModalities: ['text', 'image'],
    });
    expect(codex.catalog.models[1].contextWindowMaxTokens).toBe(128000);
    expect(codex.catalog.models[0].thinkingOptions.map((option) => option.id)).toEqual(['low', 'medium', 'high']);
    expect(codex.catalog.modes.map((mode) => mode.id)).toEqual(['auto', 'auto-review', 'full-access']);
    expect(codex.catalog.defaultModelId).toBe('gpt-5');

    const acp = byId.get('antigravity');
    expect(acp).toMatchObject({ kind: 'acp', status: 'ready' });
    expect(acp.catalog.models.map((model) => model.id)).toEqual(['fake/model-a', 'fake/model-b']);
    expect(acp.catalog.modes.map((mode) => mode.id)).toEqual(['ask', 'allow']);
    expect(acp.catalog.thinkingOptions.map((option) => option.id)).toEqual(['low', 'medium', 'high']);
    expect(acp.catalog.defaultModeId).toBe('ask');
    expect(acp.catalog.defaultModelId).toBe('fake/model-a');

    const omp = byId.get('omp');
    expect(omp).toMatchObject({ kind: 'omp', status: 'ready' });
    expect(omp.catalog.models.map((model) => model.id)).toEqual(['fake/model-a', 'fake/model-b']);
    expect(omp.catalog.models[0]).toMatchObject({
      contextWindowMaxTokens: 128000,
      maxOutputTokens: 32768,
    });
    expect(omp.catalog.modes.map((mode) => mode.id)).toEqual(['full', 'write', 'ask']);
    expect(omp.catalog.defaultThinkingOptionId).toBe('medium');

    const muse = byId.get('muse');
    expect(muse).toMatchObject({ kind: 'muse', status: 'ready' });
    expect(muse.catalog.models.map((model) => model.id)).toEqual(['muse/pro', 'muse/fast']);
    expect(muse.catalog.models[0]).toMatchObject({
      description: 'Muse flagship model',
      contextWindowMaxTokens: 128000,
      maxOutputTokens: 32768,
    });
    expect(muse.catalog.modes.map((mode) => mode.id)).toEqual(['onRequest', 'promptUnmatched', 'denyUnmatched', 'allowAll']);
    expect(muse.catalog.defaultModelId).toBe('muse/pro');

    const disabled = byId.get('copilot');
    expect(disabled).toMatchObject({ status: 'unavailable', enabled: false });

    const catalogOnly = byId.get('cursor');
    expect(catalogOnly).toMatchObject({ kind: 'acp', status: 'unavailable', enabled: true });
    expect(catalogOnly.error).toMatchObject({ code: 'HARNESS_UNAVAILABLE' });
    expect(catalogOnly.command).toEqual(['cursor-agent', 'acp']);
    expect(byId.get('claude').command).toEqual([process.execPath, FIXTURES.claude]);

    const diagnostic = await request(testHarness.app).get('/api/harnesses/antigravity/diagnostic').expect(200);
    expect(diagnostic.body.version).toBe('fake-acp 1.2.3');
    const claudeDiagnostic = await request(testHarness.app).get('/api/harnesses/claude/diagnostic').expect(200);
    expect(claudeDiagnostic.body.version).toBe('2.1.86 (fake-claude)');
  }, 20_000);

  it('runs an ACP session through create, prompt, tools, permissions, modes, interrupt, and resume', async () => {
    testHarness = await createTestHarness(['antigravity']);
    const created = await createSession(testHarness, {
      harnessId: 'antigravity',
      model: 'fake/model-b',
      thinkingOption: 'high',
      title: 'ACP session',
    });
    expect(created).toMatchObject({ harnessId: 'antigravity', title: 'ACP session', status: 'idle' });
    expect(created.config).toMatchObject({ model: 'fake/model-b', mode: 'ask', thinkingOption: 'high' });
    const sessionId = created.id;

    await sendPrompt(testHarness, sessionId, 'hello');
    await waitForIdle(testHarness, sessionId);
    let entries = await timelineEntries(testHarness, sessionId);
    expect(entries.find((entry) => entry.item.type === 'assistant_message')?.item.text).toBe('echo:hello');

    const configured = await request(testHarness.app)
      .patch(`/api/harness/sessions/${sessionId}`)
      .send({ mode: 'allow', model: 'fake/model-a', thinkingOption: 'low' })
      .expect(200);
    expect(configured.body.config).toMatchObject({ model: 'fake/model-a', mode: 'allow', thinkingOption: 'low' });

    await sendPrompt(testHarness, sessionId, 'tool');
    await waitForIdle(testHarness, sessionId);
    entries = await timelineEntries(testHarness, sessionId);
    const tool = entries.find((entry) => entry.item.type === 'tool_call' && entry.item.callId === 'tool-1' && entry.item.status === 'completed');
    expect(tool?.item).toMatchObject({ name: 'Run echo', output: 'hi' });

    await sendPrompt(testHarness, sessionId, 'permission');
    const pending = await waitForPending(testHarness, sessionId);
    expect(pending).toMatchObject({ kind: 'permission', title: 'Allow Bash?' });
    await request(testHarness.app)
      .post(`/api/harness/sessions/${sessionId}/requests/${encodeURIComponent(pending.id)}/respond`)
      .send({ kind: 'permission', behavior: 'allow' })
      .expect(200);
    await waitForIdle(testHarness, sessionId);
    entries = await timelineEntries(testHarness, sessionId);
    expect(entries.some((entry) => entry.item.type === 'assistant_message' && entry.item.text === 'selected:allow-once')).toBe(true);

    await sendPrompt(testHarness, sessionId, 'slow');
    await waitForTimeline(testHarness, sessionId, (items) => items.some((entry) => entry.item.text === 'partial'));
    await request(testHarness.app).post(`/api/harness/sessions/${sessionId}/interrupt`).expect(200);
    await waitForIdle(testHarness, sessionId);
    await sendPrompt(testHarness, sessionId, 'after-interrupt');
    await waitForIdle(testHarness, sessionId);
    entries = await timelineEntries(testHarness, sessionId);
    expect(entries.some((entry) => entry.item.text === 'echo:after-interrupt')).toBe(true);

    const dataDir = testHarness.dataDir;
    await testHarness.service.close();
    testHarness = await createTestHarness(['antigravity'], dataDir);
    const listed = await request(testHarness.app).get('/api/harness/sessions').expect(200);
    expect(listed.body.sessions.map((entry) => entry.id)).toContain(sessionId);
    await sendPrompt(testHarness, sessionId, 'resumed');
    await waitForIdle(testHarness, sessionId);
    entries = await timelineEntries(testHarness, sessionId);
    expect(entries.some((entry) => entry.item.text === 'echo:resumed')).toBe(true);
  }, 20_000);

  it('runs a Claude session through streaming, tools, live config, permissions, questions, and interrupt', async () => {
    testHarness = await createTestHarness(['claude']);
    const created = await createSession(testHarness, {
      harnessId: 'claude',
      model: 'default',
      thinkingOption: 'high',
    });
    expect(created.config).toMatchObject({ model: 'default', mode: 'auto', thinkingOption: 'high' });
    const sessionId = created.id;

    await sendPrompt(testHarness, sessionId, 'hello');
    await waitForIdle(testHarness, sessionId);
    let entries = await timelineEntries(testHarness, sessionId);
    expect(entries.some((entry) => entry.item.type === 'reasoning' && entry.item.text === 'thinking')).toBe(true);
    expect(entries.some((entry) => entry.item.type === 'assistant_message' && entry.item.text === 'Hello')).toBe(true);
    const tool = entries.find((entry) => entry.item.type === 'tool_call' && entry.item.callId === 'tool-1' && entry.item.status === 'completed');
    expect(tool?.item).toMatchObject({ name: 'Bash', output: 'hi' });

    const configured = await request(testHarness.app)
      .patch(`/api/harness/sessions/${sessionId}`)
      .send({ model: 'sonnet', mode: 'plan', thinkingOption: 'low' })
      .expect(200);
    expect(configured.body.config).toMatchObject({ model: 'sonnet', mode: 'plan', thinkingOption: 'low' });

    await sendPrompt(testHarness, sessionId, 'permission');
    const permission = await waitForPending(testHarness, sessionId);
    expect(permission).toMatchObject({ kind: 'permission', title: 'Allow Bash?' });
    await request(testHarness.app)
      .post(`/api/harness/sessions/${sessionId}/requests/${encodeURIComponent(permission.id)}/respond`)
      .send({ kind: 'permission', behavior: 'allow' })
      .expect(200);
    await waitForIdle(testHarness, sessionId);
    entries = await timelineEntries(testHarness, sessionId);
    expect(entries.some((entry) => entry.item.text === 'behavior:allow')).toBe(true);

    await sendPrompt(testHarness, sessionId, 'question');
    const question = await waitForPending(testHarness, sessionId);
    expect(question).toMatchObject({ kind: 'question', message: 'Pick?' });
    expect(question.choices.map((choice) => choice.id)).toEqual(['A', 'B']);
    await request(testHarness.app)
      .post(`/api/harness/sessions/${sessionId}/requests/${encodeURIComponent(question.id)}/respond`)
      .send({ kind: 'question', answers: ['B'] })
      .expect(200);
    await waitForIdle(testHarness, sessionId);
    entries = await timelineEntries(testHarness, sessionId);
    expect(entries.some((entry) => entry.item.text === 'answer:B')).toBe(true);

    await sendPrompt(testHarness, sessionId, 'slow');
    await waitForTimeline(testHarness, sessionId, (items) => items.some((entry) => entry.item.text === 'partial'));
    await request(testHarness.app).post(`/api/harness/sessions/${sessionId}/interrupt`).expect(200);
    await waitForIdle(testHarness, sessionId);
    await sendPrompt(testHarness, sessionId, 'again');
    await waitForIdle(testHarness, sessionId);

    const dataDir = testHarness.dataDir;
    await testHarness.service.close();
    testHarness = await createTestHarness(['claude'], dataDir);
    await sendPrompt(testHarness, sessionId, 'resumed');
    await waitForIdle(testHarness, sessionId);
    entries = await timelineEntries(testHarness, sessionId);
    expect(entries.filter((entry) => entry.item.text === 'Hello').length).toBeGreaterThanOrEqual(2);
  }, 20_000);

  it('runs a Codex session through catalog models, tools, permissions, questions, steer, and resume', async () => {
    testHarness = await createTestHarness(['codex']);
    const created = await createSession(testHarness, {
      harnessId: 'codex',
      model: 'gpt-5',
      thinkingOption: 'medium',
    });
    expect(created.config).toMatchObject({ model: 'gpt-5', mode: 'auto', thinkingOption: 'medium' });
    const sessionId = created.id;

    await sendPrompt(testHarness, sessionId, 'hello');
    await waitForIdle(testHarness, sessionId);
    let entries = await timelineEntries(testHarness, sessionId);
    expect(entries.some((entry) => entry.item.type === 'assistant_message' && entry.item.text === 'hello world')).toBe(true);
    expect(entries.some((entry) => entry.item.type === 'reasoning' && entry.item.text === 'thinking')).toBe(true);
    const tool = entries.find((entry) => entry.item.type === 'tool_call' && entry.item.name === 'shell' && entry.item.status === 'completed');
    expect(tool?.item).toMatchObject({ name: 'shell', output: 'file.txt' });

    const configured = await request(testHarness.app)
      .patch(`/api/harness/sessions/${sessionId}`)
      .send({ model: 'gpt-5-mini', mode: 'full-access', thinkingOption: 'low' })
      .expect(200);
    expect(configured.body.config).toMatchObject({ model: 'gpt-5-mini', mode: 'full-access', thinkingOption: 'low' });

    await sendPrompt(testHarness, sessionId, 'permission');
    const permission = await waitForPending(testHarness, sessionId);
    expect(permission).toMatchObject({ kind: 'permission', title: 'Run command: rm -rf tmp' });
    await request(testHarness.app)
      .post(`/api/harness/sessions/${sessionId}/requests/${encodeURIComponent(permission.id)}/respond`)
      .send({ kind: 'permission', behavior: 'allow' })
      .expect(200);
    await waitForIdle(testHarness, sessionId);
    entries = await timelineEntries(testHarness, sessionId);
    expect(entries.some((entry) => entry.item.text === 'decision:accept')).toBe(true);

    await sendPrompt(testHarness, sessionId, 'question');
    const question = await waitForPending(testHarness, sessionId);
    expect(question).toMatchObject({ kind: 'question', message: 'Which?' });
    expect(question.choices.map((choice) => choice.id)).toEqual(['A', 'B']);
    await request(testHarness.app)
      .post(`/api/harness/sessions/${sessionId}/requests/${encodeURIComponent(question.id)}/respond`)
      .send({ kind: 'question', answers: ['B'] })
      .expect(200);
    await waitForIdle(testHarness, sessionId);
    entries = await timelineEntries(testHarness, sessionId);
    expect(entries.some((entry) => entry.item.text === 'answer:B')).toBe(true);

    await sendPrompt(testHarness, sessionId, 'slow');
    await waitForTimeline(testHarness, sessionId, (items) => items.some((entry) => entry.item.text === 'partial'));
    await request(testHarness.app)
      .post(`/api/harness/sessions/${sessionId}/prompt`)
      .send({ delivery: 'steer', content: [{ type: 'text', text: 'steer me' }] })
      .expect(202);
    await request(testHarness.app).post(`/api/harness/sessions/${sessionId}/interrupt`).expect(200);
    await waitForIdle(testHarness, sessionId);
    await sendPrompt(testHarness, sessionId, 'after-interrupt');
    await waitForIdle(testHarness, sessionId);

    const dataDir = testHarness.dataDir;
    await testHarness.service.close();
    testHarness = await createTestHarness(['codex'], dataDir);
    await sendPrompt(testHarness, sessionId, 'resumed');
    await waitForIdle(testHarness, sessionId);
    entries = await timelineEntries(testHarness, sessionId);
    expect(entries.filter((entry) => entry.item.type === 'assistant_message' && entry.item.text === 'hello world').length).toBeGreaterThanOrEqual(2);
  }, 20_000);

  it('runs an OMP session with modes, tools, permissions, and interrupt', async () => {
    testHarness = await createTestHarness(['omp']);
    const created = await createSession(testHarness, {
      harnessId: 'omp',
      model: 'fake/model-b',
      thinkingOption: 'high',
      mode: 'write',
    });
    expect(created.config).toMatchObject({ model: 'fake/model-b', mode: 'write', thinkingOption: 'high' });
    const sessionId = created.id;

    await sendPrompt(testHarness, sessionId, 'hello');
    await waitForIdle(testHarness, sessionId);
    let entries = await timelineEntries(testHarness, sessionId);
    expect(entries.some((entry) => entry.item.type === 'assistant_message' && entry.item.text === 'omp:write:hello')).toBe(true);
    const tool = entries.find((entry) => entry.item.type === 'tool_call' && entry.item.callId === 't1' && entry.item.status === 'completed');
    expect(tool?.item).toMatchObject({ name: 'bash' });

    const configured = await request(testHarness.app)
      .patch(`/api/harness/sessions/${sessionId}`)
      .send({ model: 'fake/model-a', thinkingOption: 'low' })
      .expect(200);
    expect(configured.body.config).toMatchObject({ model: 'fake/model-a', thinkingOption: 'low', mode: 'write' });

    await sendPrompt(testHarness, sessionId, 'permission');
    const permission = await waitForPending(testHarness, sessionId);
    expect(permission).toMatchObject({ kind: 'permission', title: 'Allow tool: bash' });
    await request(testHarness.app)
      .post(`/api/harness/sessions/${sessionId}/requests/${encodeURIComponent(permission.id)}/respond`)
      .send({ kind: 'permission', behavior: 'allow' })
      .expect(200);
    await waitForIdle(testHarness, sessionId);
    entries = await timelineEntries(testHarness, sessionId);
    expect(entries.some((entry) => entry.item.text === 'decision:Approve')).toBe(true);

    await sendPrompt(testHarness, sessionId, 'slow');
    await waitForTimeline(testHarness, sessionId, (items) => items.some((entry) => entry.item.text === 'partial'));
    await request(testHarness.app).post(`/api/harness/sessions/${sessionId}/interrupt`).expect(200);
    await waitForIdle(testHarness, sessionId);
    await sendPrompt(testHarness, sessionId, 'after');
    await waitForIdle(testHarness, sessionId);
    entries = await timelineEntries(testHarness, sessionId);
    expect(entries.some((entry) => entry.item.text === 'omp:write:after')).toBe(true);
  }, 20_000);

  it('runs a Muse session through catalog, streaming, tools, approvals, questions, modes, and resume', async () => {
    testHarness = await createTestHarness(['muse']);
    const created = await createSession(testHarness, {
      harnessId: 'muse',
      model: 'muse/pro',
      thinkingOption: 'medium',
      mode: 'allowAll',
    });
    expect(created.config).toMatchObject({ model: 'muse/pro', mode: 'allowAll', thinkingOption: 'medium' });
    const sessionId = created.id;

    await sendPrompt(testHarness, sessionId, 'hello');
    await waitForIdle(testHarness, sessionId);
    let entries = await timelineEntries(testHarness, sessionId);
    expect(entries.some((entry) => entry.item.type === 'assistant_message' && entry.item.text === 'hi there')).toBe(true);
    const tool = entries.find((entry) => entry.item.type === 'tool_call' && entry.item.name === 'shell' && entry.item.status === 'completed');
    expect(tool?.item).toMatchObject({ name: 'shell', output: 'out' });

    await sendPrompt(testHarness, sessionId, 'permission');
    await waitForIdle(testHarness, sessionId);
    entries = await timelineEntries(testHarness, sessionId);
    expect(entries.some((entry) => entry.item.text === 'decision:allow-once')).toBe(true);

    const configured = await request(testHarness.app)
      .patch(`/api/harness/sessions/${sessionId}`)
      .send({ model: 'muse/fast', mode: 'onRequest', thinkingOption: 'high' })
      .expect(200);
    expect(configured.body.config).toMatchObject({ model: 'muse/fast', mode: 'onRequest', thinkingOption: 'high' });

    await sendPrompt(testHarness, sessionId, 'permission');
    const permission = await waitForPending(testHarness, sessionId);
    expect(permission).toMatchObject({ kind: 'permission', title: 'Allow shell?' });
    await request(testHarness.app)
      .post(`/api/harness/sessions/${sessionId}/requests/${encodeURIComponent(permission.id)}/respond`)
      .send({ kind: 'permission', behavior: 'allow' })
      .expect(200);
    await waitForIdle(testHarness, sessionId);
    entries = await timelineEntries(testHarness, sessionId);
    expect(entries.some((entry) => entry.item.text === 'decision:allow-once')).toBe(true);

    await sendPrompt(testHarness, sessionId, 'question');
    const question = await waitForPending(testHarness, sessionId);
    expect(question).toMatchObject({ kind: 'question', message: 'Which?' });
    expect(question.choices.map((choice) => choice.id)).toEqual(['A', 'B']);
    await request(testHarness.app)
      .post(`/api/harness/sessions/${sessionId}/requests/${encodeURIComponent(question.id)}/respond`)
      .send({ kind: 'question', answers: ['B'] })
      .expect(200);
    await waitForIdle(testHarness, sessionId);
    entries = await timelineEntries(testHarness, sessionId);
    expect(entries.some((entry) => entry.item.text === 'answer:B')).toBe(true);

    await sendPrompt(testHarness, sessionId, 'slow');
    await waitForTimeline(testHarness, sessionId, (items) => items.some((entry) => entry.item.text === 'partial'));
    await request(testHarness.app).post(`/api/harness/sessions/${sessionId}/interrupt`).expect(200);
    await waitForIdle(testHarness, sessionId);

    const dataDir = testHarness.dataDir;
    await testHarness.service.close();
    testHarness = await createTestHarness(['muse'], dataDir);
    await sendPrompt(testHarness, sessionId, 'resumed');
    await waitForIdle(testHarness, sessionId);
    entries = await timelineEntries(testHarness, sessionId);
    expect(entries.filter((entry) => entry.item.text === 'hi there').length).toBeGreaterThanOrEqual(2);
  }, 20_000);
});
