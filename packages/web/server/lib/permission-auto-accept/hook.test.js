import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { materializePermissionHookPlugin, registerPermissionEvaluateRoute } from './hook.js';

const temporaryDirectories = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(temporaryDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const shellEvent = (overrides = {}) => ({
  sessionID: 'ses_child',
  agent: 'build',
  action: 'shell',
  resources: ['git status', 'head -3'],
  metadata: undefined,
  source: { type: 'tool', messageID: 'msg_1', id: 'call_1' },
  effect: 'allow',
  ...overrides,
});

describe('permission hook plugin', () => {
  const loadPlugin = async (limitFiles = [], readPolicy = () => ({ policyError: null })) => {
    const instanceDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-permission-hook-'));
    temporaryDirectories.push(instanceDir);
    const directory = await materializePermissionHookPlugin({ fsPromises: fs, path, instanceDir, limitFiles, readPolicy });
    const manifest = JSON.parse(await fs.readFile(path.join(directory, 'package.json'), 'utf8'));
    expect(manifest.exports['.']).toBe('./index.js');
    const module = await import(`${pathToFileURL(path.join(directory, 'index.js')).href}?t=${Date.now()}`);
    return module.default;
  };

  // Sessions as OpenCode's plugin API returns them: { data: info } with metadata and parentID.
  const setup = async (sessions, limitFiles, readPolicy) => {
    const plugin = await loadPlugin(limitFiles, readPolicy);
    const hooks = {};
    const get = vi.fn(async ({ sessionID }) => {
      const info = sessions[sessionID];
      if (info instanceof Error) throw info;
      return { data: { id: sessionID, ...info } };
    });
    await plugin.setup({ permission: { hook: async (name, callback) => { hooks[name] = callback; } }, session: { get } });
    return { evaluate: hooks.evaluate, get };
  };

  const withCallbackEnv = async (run, present = true) => {
    const saved = { url: process.env.OPENCHAMBER_AGENT_TOOL_URL, token: process.env.OPENCHAMBER_AGENT_TOOL_TOKEN };
    if (present) {
      process.env.OPENCHAMBER_AGENT_TOOL_URL = 'http://127.0.0.1:4100/api/openchamber/agent-tool';
      process.env.OPENCHAMBER_AGENT_TOOL_TOKEN = 'token';
    } else {
      delete process.env.OPENCHAMBER_AGENT_TOOL_URL;
      delete process.env.OPENCHAMBER_AGENT_TOOL_TOKEN;
    }
    try {
      await run();
    } finally {
      for (const [key, value] of [['OPENCHAMBER_AGENT_TOOL_URL', saved.url], ['OPENCHAMBER_AGENT_TOOL_TOKEN', saved.token]]) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  };

  const mode = (value) => ({ metadata: { permissions: { mode: value } } });

  it('changes nothing for a session without a mode anywhere in its chain, or in ask', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { evaluate } = await setup({ ses_child: { parentID: 'ses_parent' }, ses_parent: {}, ses_ask: mode('ask') });
    await withCallbackEnv(async () => {
      for (const event of [shellEvent(), shellEvent({ effect: 'ask' }), shellEvent({ sessionID: 'ses_ask', effect: 'ask' })]) {
        const before = event.effect;
        await evaluate(event);
        expect(event.effect).toBe(before);
      }
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('allows what OpenCode would ask in auto, without the server', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { evaluate } = await setup({ ses_child: mode('auto') });
    const event = shellEvent({ effect: 'ask' });
    await evaluate(event);
    expect(event.effect).toBe('allow');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('runs a mode the policy file does not allow as Ask, reads the file on every action, and allows only Ask when it is broken', async () => {
    const limitsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-permission-limits-'));
    temporaryDirectories.push(limitsDir);
    const policyFile = path.join(limitsDir, 'policy.json');
    const spaceFile = path.join(limitsDir, 'permission-default.json');
    const { evaluate } = await setup({ ses_child: mode('auto') }, [policyFile, spaceFile]);
    const effectOf = async () => {
      const event = shellEvent({ effect: 'ask' });
      await evaluate(event);
      return event.effect;
    };

    expect(await effectOf()).toBe('allow');
    await fs.writeFile(policyFile, '{"enterpriseMode": true, "permissionModes": ["ask", "safety"]}');
    expect(await effectOf()).toBe('ask');
    await fs.writeFile(policyFile, '{"permissionModes": ["auto"]}');
    expect(await effectOf()).toBe('allow');
    await fs.writeFile(spaceFile, '{"mode": "ask", "permissionModes": ["safety"]}');
    expect(await effectOf()).toBe('ask');
    await fs.rm(spaceFile);
    await fs.writeFile(policyFile, '{"permissionModes": "auto"');
    expect(await effectOf()).toBe('ask');
    await fs.rm(policyFile);
    expect(await effectOf()).toBe('allow');
  });

  it('runs every mode as Ask when the server found the policy file broken, even where the hook cannot tell', async () => {
    const { evaluate } = await setup({ ses_child: mode('auto') }, [], () => ({ policyError: 'policy.json: "jev" needs a "url"' }));
    const event = shellEvent({ effect: 'ask' });
    await evaluate(event);
    expect(event.effect).toBe('ask');
  });

  it('takes the mode of the nearest ancestor that has one, read again on every action', async () => {
    const sessions = { ses_child: { parentID: 'ses_parent' }, ses_parent: mode('auto') };
    const { evaluate } = await setup(sessions);
    const first = shellEvent({ effect: 'ask' });
    await evaluate(first);
    expect(first.effect).toBe('allow');

    sessions.ses_parent = mode('ask');
    const second = shellEvent({ effect: 'ask' });
    await evaluate(second);
    expect(second.effect).toBe('ask');
  });

  it('in safety, runs what the rules allow without asking the server, saved "Always allow" included', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ effect: 'ask', message: 'Held by safety net · git_history' })));
    vi.stubGlobal('fetch', fetchMock);
    const { evaluate } = await setup({ ses_child: mode('safety') });
    await withCallbackEnv(async () => {
      for (const event of [
        shellEvent(),
        shellEvent({ resources: ['git push --force origin main'] }),
        shellEvent({ action: 'edit', resources: ['src/a.ts'] }),
        shellEvent({ action: 'webfetch', resources: ['https://example.com'] }),
        shellEvent({ action: 'lab_echo', resources: ['*'], metadata: { input: { text: 'hi' } } }),
      ]) {
        await evaluate(event);
        expect(event.effect).toBe('allow');
        expect(event.message).toBeUndefined();
      }
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('in safety, sends what the rules ask about to the server as it came, and holds or runs it by the answer', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ effect: 'ask', message: 'Held by safety net · git_history' })));
    vi.stubGlobal('fetch', fetchMock);
    const { evaluate } = await setup({ ses_child: mode('safety') });
    await withCallbackEnv(async () => {
      const held = shellEvent({ effect: 'ask' });
      await evaluate(held);
      expect(held).toMatchObject({ effect: 'ask', message: 'Held by safety net · git_history' });
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('http://127.0.0.1:4100/api/openchamber/permission-evaluate');
      expect(init.headers.authorization).toBe('Bearer token');
      expect(JSON.parse(init.body)).toEqual({
        sessionID: 'ses_child', agent: 'build', action: 'shell', resources: ['git status', 'head -3'],
        source: { type: 'tool', messageID: 'msg_1', id: 'call_1' }, effect: 'ask',
      });

      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ effect: 'allow' })));
      const accepted = shellEvent({ action: 'external_directory', resources: ['/tmp/*'], effect: 'ask' });
      await evaluate(accepted);
      expect(accepted.effect).toBe('allow');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  it('in safety, asks when the server fails, answers badly or cannot be reached, and never throws', async () => {
    const { evaluate } = await setup({ ses_child: mode('safety') });
    const answers = [
      () => Promise.reject(new Error('offline')),
      () => Promise.resolve(new Response('nope', { status: 500 })),
      () => Promise.resolve(new Response('not json')),
    ];
    await withCallbackEnv(async () => {
      for (const answer of answers) {
        vi.stubGlobal('fetch', vi.fn(answer));
        const event = shellEvent({ effect: 'ask' });
        await expect(evaluate(event)).resolves.toBeUndefined();
        expect(event.effect).toBe('ask');
      }
    });

    vi.stubGlobal('fetch', vi.fn());
    const noServer = shellEvent({ effect: 'ask' });
    await withCallbackEnv(() => evaluate(noServer), false);
    expect(noServer.effect).toBe('ask');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps what the rules say when the session cannot be read', async () => {
    const { evaluate } = await setup({ ses_child: { parentID: 'ses_gone' }, ses_gone: new Error('session gone') });
    const allowed = shellEvent();
    await expect(evaluate(allowed)).resolves.toBeUndefined();
    expect(allowed.effect).toBe('allow');
    const asked = shellEvent({ effect: 'ask' });
    await evaluate(asked);
    expect(asked.effect).toBe('ask');
  });
});

describe('permission evaluate route', () => {
  const createApp = (evaluate) => {
    const app = express();
    registerPermissionEvaluateRoute(app, express, { authorizeRequest: (req) => req.headers.authorization === 'Bearer token', evaluate });
    return app;
  };
  const ROUTE = '/api/openchamber/permission-evaluate';

  it('refuses a caller without the managed child token, and a malformed event', async () => {
    const evaluate = vi.fn();
    await request(createApp(evaluate)).post(ROUTE).send(shellEvent()).expect(401);
    await request(createApp(evaluate)).post(ROUTE).set('authorization', 'Bearer token').send({ sessionID: 's' }).expect(400);
    await request(createApp(evaluate)).post(ROUTE).set('authorization', 'Bearer token').send(shellEvent({ effect: 'deny' })).expect(400);
    expect(evaluate).not.toHaveBeenCalled();
  });

  it('hands an asked event to the safety net and answers with its verdict, or asks when it fails', async () => {
    const evaluate = vi.fn(async () => ({ effect: 'allow', reason: 'classifier', kind: null, category: 'routine' }));
    const response = await request(createApp(evaluate)).post(ROUTE).set('authorization', 'Bearer token').send(shellEvent({ effect: 'ask' })).expect(200);
    expect(response.body).toMatchObject({ effect: 'allow' });
    expect(evaluate).toHaveBeenCalledWith(expect.objectContaining({ action: 'shell', resources: ['git status', 'head -3'], source: { type: 'tool', messageID: 'msg_1', id: 'call_1' } }));

    const failing = await request(createApp(async () => { throw new Error('boom'); })).post(ROUTE).set('authorization', 'Bearer token').send(shellEvent({ effect: 'ask' })).expect(200);
    expect(failing.body).toEqual({ effect: 'ask' });
  });

  it('allows an event the rules already allow without judging it, as an older plugin sends them', async () => {
    const evaluate = vi.fn(async () => ({ effect: 'ask', message: 'Held by safety net · git_history' }));
    const response = await request(createApp(evaluate)).post(ROUTE).set('authorization', 'Bearer token').send(shellEvent()).expect(200);
    expect(response.body).toEqual({ effect: 'allow' });
    expect(evaluate).not.toHaveBeenCalled();
  });
});
