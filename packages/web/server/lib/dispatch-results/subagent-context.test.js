import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createAgentToolRuntime } from '../agent-tool/runtime.js';
import { createSubagentContextCallback } from './subagent-context.js';

const LINE = 'Context: 142k/200k (71%) · 1 compaction';
const step = {
  type: 'assistant', model: { providerID: 'fixture', id: 'large' },
  tokens: { input: 50000, cache: { read: 50000, write: 0 }, output: 30000, reasoning: 12000 },
};
const envelope = (body) => `<background-result kind="subagent" sessionID="ses_sub" state="completed" description="Check a > b">\n${body}\n</background-result>`;
const report = (id, text = envelope('done')) => ({
  id, role: 'user', content: [{ type: 'text', text }], metadata: { source: 'subagent', childID: 'ses_sub' },
});
const answer = { id: 'msg_answer', role: 'assistant', content: [{ type: 'text', text: 'ok' }] };

let dir;
let server;
let records;
let reads;
let stored;
let hooks;
const savedEnv = {};

const loadPlugin = async () => {
  hooks = {};
  const plugin = await import(`${pathToFileURL(path.join(dir, 'agent-tool', 'openchamber-agent-tool', 'index.js')).href}?${crypto.randomUUID()}`);
  await plugin.default.setup({
    tool: { transform: () => {} },
    session: { get: async () => null, hook: async (name, hook) => { (hooks[name] ??= []).push(hook); } },
    storage: {
      get: async (key) => stored.get(key), set: async (key, value) => { stored.set(key, value); }, remove: async (key) => { stored.delete(key); },
      scan: async ({ prefix }) => ({ entries: [...stored].filter(([key]) => key.startsWith(prefix)).map(([key, value]) => ({ key, value })) }),
    },
  });
};
const send = async (messages, kind = 'context') => {
  const draft = { sessionID: 'ses_parent', tools: {}, messages: [...messages] };
  for (const hook of hooks[kind]) await hook(draft);
  return draft.messages.map(({ content }) => content[0].text);
};

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'subagent-context-'));
  records = [step, { type: 'compaction', status: 'completed' }];
  reads = 0;
  stored = new Map();
  const app = express();
  server = await new Promise((resolve) => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)); });
  const runtime = createAgentToolRuntime({ crypto, fsPromises: fs, path, instanceDir: dir, getActivePort: () => server.address().port });
  createSubagentContextCallback({
    resolveDirectory: async () => '/project',
    client: () => ({
      message: { list: async () => { reads += 1; if (!records) throw new Error('down'); return { data: records }; } },
      model: { list: async () => ({ data: [{ providerID: 'fixture', id: 'large', limit: { context: 200000 } }] }) },
    }),
  }).registerRoutes(app, express, runtime.authorizeRequest);
  await runtime.materializePlugin({ includeControl: false, includeWeb: true });
  for (const [key, value] of Object.entries(runtime.createChildEnv())) { savedEnv[key] = process.env[key]; process.env[key] = value; }
  await loadPlugin();
});

afterEach(async () => {
  for (const [key, value] of Object.entries(savedEnv)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  await new Promise((resolve) => server.close(resolve));
  await fs.rm(dir, { recursive: true, force: true });
});

it('starts a new report with the reading and leaves the stored message alone', async () => {
  const message = report('msg_1');
  expect(await send([message])).toEqual([envelope(`${LINE}\ndone`)]);
  expect(message.content[0].text).toBe(envelope('done'));
});

it('sends the same text on later requests, after a restart, in a fork and to compaction', async () => {
  const [first] = await send([report('msg_1')]);
  records = [{ ...step, tokens: { ...step.tokens, input: 90000 } }];
  await loadPlugin();
  for (const kind of ['context', 'compaction']) expect((await send([report('msg_1'), answer], kind))[0]).toBe(first);
  expect((await send([report('msg_fork_1'), answer]))[0]).toBe(first);
  expect(reads).toBe(1);
});

it('reads again for a repeated report with the same words', async () => {
  const [first] = await send([report('msg_1')]);
  records = [{ ...step, tokens: { ...step.tokens, input: 90000 } }];
  expect(await send([report('msg_1'), answer, report('msg_2')])).toEqual([first, 'ok', envelope('Context: 182k/200k (91%) · 0 compactions\ndone')]);
});

it('never rewrites a report the model already answered without a reading', async () => {
  records = null;
  expect(await send([report('msg_1')])).toEqual([envelope('done')]);
  records = [step];
  expect(await send([report('msg_1'), answer])).toEqual([envelope('done'), 'ok']);
});

it('leaves other messages and reports that already carry a reading as they are', async () => {
  const typed = { id: 'msg_user', role: 'user', content: [{ type: 'text', text: envelope('typed') }] };
  const old = report('msg_old', envelope('Context: 10k\ndone'));
  expect(await send([typed, old])).toEqual([envelope('typed'), envelope('Context: 10k\ndone')]);
  expect(reads).toBe(0);
});

it('forgets readings older than a month', async () => {
  await send([report('msg_1')]);
  for (const [key, value] of stored) stored.set(key, { ...value, at: 0 });
  await loadPlugin();
  await expect.poll(() => stored.size).toBe(0);
});
