import { EventEmitter, once } from 'node:events';
import http from 'node:http';
import { createRequire } from 'node:module';
import net from 'node:net';
import crypto from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';

import { createTerminalRuntime, loadTerminalPtyProvider } from './runtime.js';
import { createTerminalWsControlFrame, readTerminalWsControlFrame } from './terminal-ws-protocol.js';
import { createTunnelAuth } from '../tunnels/tunnel-auth.js';
import { createRequestSecurityRuntime } from '../security/request-security.js';

const unsetHostVariables = ['-u', 'ARGV0', '-u', 'NODE_CHANNEL_FD', '-u', 'OPENCHAMBER_UI_PASSWORD', '-u', 'OPENCHAMBER_UI_PASSWORD_FILE'];

// Drives the raw upgrade handler by hand. A `ws` client hides the HTTP response
// once the 101 lands, and a real client cannot be made to upgrade one socket
// twice, so the test emits the `upgrade` event directly on a real socket.
function manualUpgradeRequest(port) {
  const key = crypto.randomBytes(16).toString('base64');
  return {
    url: '/api/terminal/ws',
    method: 'GET',
    headers: {
      host: `127.0.0.1:${port}`,
      upgrade: 'websocket',
      connection: 'Upgrade',
      'sec-websocket-key': key,
      'sec-websocket-version': '13',
    },
  };
}

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

async function openTerminalSocket(socketUrl) {
  const socket = new WebSocket(socketUrl);
  const messages = [];
  socket.on('message', (raw) => messages.push(raw[0] === 2
    ? { ...JSON.parse(gunzipSync(raw.subarray(1)).toString('utf8')), gzipped: true }
    : readTerminalWsControlFrame(raw)));
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  const next = async (type, sessionId) => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const index = messages.findIndex((message) => message?.t === type && (!sessionId || message.s === sessionId));
      if (index >= 0) return messages.splice(index, 1)[0];
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    throw new Error(`Timed out waiting for ${type}`);
  };
  await next('hello');
  return { socket, next, messages };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createHttpTestApp() {
  const routes = { GET: [], POST: [], DELETE: [] };
  const app = (req, res) => {
    const methodRoutes = routes[req.method] ?? [];
    const url = new URL(req.url, 'http://127.0.0.1');
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', async () => {
      const bodyText = Buffer.concat(chunks).toString('utf8');
      const route = methodRoutes.find(({ pattern }) => pattern.test(url.pathname));
      if (!route) {
        res.statusCode = 404;
        res.end('Not found');
        return;
      }
      const match = route.pattern.exec(url.pathname);
      const response = {
        statusCode: 200,
        headers: { 'content-type': 'application/json' },
        body: null,
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(payload) {
          this.body = payload;
          return this;
        },
      };
      try {
        await route.handler({
          method: req.method,
          url: req.url,
          query: Object.fromEntries(url.searchParams.entries()),
          params: route.params.reduce((acc, name, index) => ({ ...acc, [name]: match[index + 1] }), {}),
          body: bodyText ? JSON.parse(bodyText) : {},
        }, response);
      } catch (error) {
        response.status(500).json({ error: error?.message || 'Route failed' });
      }
      res.writeHead(response.statusCode, response.headers);
      res.end(JSON.stringify(response.body));
    });
  };
  const register = (method, route, handler) => {
    const params = [];
    const escaped = route.replace(/:([^/]+)/g, (_, name) => {
      params.push(name);
      return '([^/]+)';
    });
    routes[method].push({
      pattern: new RegExp(`^${escaped}$`),
      params,
      handler,
    });
  };
  app.get = (route, handler) => register('GET', route, handler);
  app.post = (route, handler) => register('POST', route, handler);
  app.delete = (route, handler) => register('DELETE', route, handler);
  return app;
}

function createRuntime(server, overrides = {}) {
  const app = overrides.app ?? {
    post() {},
    get() {},
    delete() {},
  };

  return createTerminalRuntime({
    app,
    server,
    express: { text: () => (_req, _res, next) => next?.() },
    fs,
    path,
    uiAuthController: null,
    buildAugmentedPath: () => process.env.PATH || '',
    searchPathFor: () => null,
    isExecutable: () => false,
    isRequestOriginAllowed: async () => true,
    rejectWebSocketUpgrade() {},
    shutdownProcesses: async terminals => { for (const terminal of terminals) terminal.process.kill('SIGKILL'); },
    TERMINAL_INPUT_WS_HEARTBEAT_INTERVAL_MS: 30_000,
    ...overrides,
  });
}

describe('terminal runtime', () => {
  const createHarness = (overrides = {}) => {
    const routes = { get: new Map(), post: new Map(), delete: new Map() };
    const processes = [];
    const spawnDeferred = overrides.spawnDeferred ?? null;
    const app = {
      post(route, handler) { routes.post.set(route, handler); },
      get(route, handler) { routes.get.set(route, handler); },
      delete(route, handler) { routes.delete.set(route, handler); },
    };
    const loadPtyProvider = async () => ({
      backend: 'fake-pty',
      spawn: async (shell, args, options) => {
        await spawnDeferred?.promise;
        const dataHandlers = new Set();
        const exitHandlers = new Set();
        const process = {
          pid: 123 + processes.length,
          shell,
          args,
          options,
          writes: [],
          resizes: [],
          killed: false,
          kills: [],
          write(data) { this.writes.push(data); },
          resize(cols, rows) { this.resizes.push([cols, rows]); },
          kill(signal) { this.killed = true; this.kills.push(signal ?? 'SIGTERM'); },
          onData(handler) { dataHandlers.add(handler); return { dispose: () => dataHandlers.delete(handler) }; },
          onExit(handler) { exitHandlers.add(handler); return { dispose: () => exitHandlers.delete(handler) }; },
          emitData(data) { for (const handler of dataHandlers) handler(data); },
          emitExit(exitCode = 0, signal = 0) { for (const handler of exitHandlers) handler({ exitCode, signal }); },
        };
        processes.push(process);
        return process;
      },
    });
    const server = new EventEmitter();
    const runtime = createRuntime(server, {
      app,
      loadPtyProvider,
      terminalTerminationGraceMs: 10,
      fs: { promises: { stat: async () => ({ isDirectory: () => true }) } },
      searchPathFor: () => '/bin/sh',
      isExecutable: () => true,
      ...overrides,
    });
    return { routes, processes, runtime };
  };

  it.each([
    [undefined, 'node-pty'],
    ['1.3.14', 'node-pty'],
    ['1.4.0-canary.1', 'node-pty'],
    ['1.4.0', 'bun-pty'],
    ['1.10.0', 'bun-pty'],
    ['2.0.0', 'bun-pty'],
  ])('selects %s Bun terminals through %s before caching the provider', async (version, expectedBackend) => {
    const spawn = () => {};
    const importPty = vi.fn(async () => ({ spawn }));
    const loadBinding = vi.fn();
    const provider = await loadTerminalPtyProvider(version, importPty, () => false, loadBinding);
    expect(loadBinding).not.toHaveBeenCalled();
    expect(provider).toEqual({ backend: expectedBackend, spawn });
    expect(importPty).toHaveBeenCalledExactlyOnceWith(expectedBackend);
  });

  it('uses node-pty when bun-pty cannot import on a supported Bun', async () => {
    const spawn = () => {};
    const importPty = vi.fn(async (name) => {
      if (name === 'bun-pty') throw new Error('Native backend unavailable');
      return { spawn };
    });
    expect(await loadTerminalPtyProvider('1.4.0', importPty, () => false)).toEqual({ backend: 'node-pty', spawn });
    expect(importPty.mock.calls).toEqual([['bun-pty'], ['node-pty']]);
  });

  it.each([
    ['Release', ['Release']],
    ['Debug', ['Release', 'Debug']],
    [null, ['Release', 'Debug']],
  ])('only imports node-pty on musl with a working local binding (%s)', async (working, attempts) => {
    const root = path.dirname(createRequire(import.meta.url).resolve('node-pty/package.json'));
    const binding = (mode) => path.join(root, 'build', mode, 'pty.node');
    const load = vi.fn((file) => {
      if (!working || file !== binding(working)) throw new Error('dlopen failed');
    });
    const spawn = vi.fn();
    const importPty = vi.fn(async () => ({ spawn }));
    const provider = loadTerminalPtyProvider(null, importPty, () => true, load);
    if (working) {
      await expect(provider).resolves.toEqual({ backend: 'node-pty', spawn });
      expect(load).toHaveBeenCalledBefore(importPty);
    } else {
      await expect(provider).rejects.toThrow('Rebuild node-pty from source');
      expect(importPty).not.toHaveBeenCalled();
    }
    expect(load.mock.calls).toEqual(attempts.map((mode) => [binding(mode)]));
  });

  it('releases Windows PTY pipes on exit and cancels a shell before its first output', async () => {
    const platform = Object.getOwnPropertyDescriptor(process, 'platform');
    const children = [];
    const harness = createHarness({
      loadPtyProvider: () => ({
        backend: 'node-pty',
        spawn() {
          const events = new EventEmitter();
          const child = {
            pid: 0,
            _deferreds: [],
            resize() { this._deferreds.push(() => { throw new Error('Resize after exit'); }); },
            _agent: {
              inSocket: { destroy() { child.inputClosed = true; } },
              _conoutSocketWorker: { dispose() { child.workerClosed = true; } },
              kill() { child.cancelled = true; },
            },
            onData(fn) { events.on('data', fn); },
            onExit(fn) { events.on('exit', fn); },
            kill() { throw new Error('Waiting for first output'); },
            events,
          };
          children.push(child);
          return child;
        },
      }),
    });
    try {
      Object.defineProperty(process, 'platform', { value: 'win32' });
      const id = await harness.runtime.createSession({ cwd: '/repo' });
      children[0].events.emit('data', 'last line');
      children[0].events.emit('exit', { exitCode: 37 });
      expect(harness.runtime.readTerminal(id)).toMatchObject({ text: 'last line', exitCode: 37 });
      expect(children[0]).toMatchObject({ inputClosed: true, workerClosed: true });
      expect(children[0].cancelled).toBeUndefined();
      const sessionId = await harness.runtime.createSession({ cwd: '/repo' });
      children[1].resize(120, 42);
      harness.routes.post.get('/api/terminal/force-kill')({ body: { sessionId } }, createResponse());
      for (const resize of children[1]._deferreds) resize();
      expect(children[1]).toMatchObject({ inputClosed: true, workerClosed: true, cancelled: true });
    } finally {
      Object.defineProperty(process, 'platform', platform);
      await harness.runtime.shutdown();
    }
  });

  it('replaces only exited action runs and keeps session capacity available across reruns', async () => {
    const harness = createHarness();
    try {
      const create = harness.routes.post.get('/api/terminal/create');
      await create({ body: { sessionId: 'interactive', cwd: '/repo' } }, createResponse());
      for (let index = 0; index < 25; index += 1) {
        const id = `execution-${index}`;
        const response = createResponse();
        await create({ body: { sessionId: id, cwd: '/repo', mode: 'command', command: 'echo hello', purpose: { type: 'project-action', actionId: 'build', executionId: id } } }, response);
        expect(response.statusCode).toBe(200);
        const listed = createResponse();
        harness.routes.get.get('/api/terminal/sessions')({ query: { cwd: '/repo' } }, listed);
        expect(listed.body.sessions.map(session => session.sessionId)).toEqual(['interactive', id]);
        expect(harness.processes[0].killed).toBe(false);
        harness.processes.at(-1).emitExit(0);
      }
    } finally { await harness.runtime.shutdown(); }
  });

  it('reaps a pending create during shutdown and rejects later creates', async () => {
    const gate = deferred();
    const harness = createHarness({ spawnDeferred: gate });
    const create = harness.routes.post.get('/api/terminal/create');
    const response = createResponse();
    const creation = create({ body: { sessionId: 'pending', cwd: '/repo' } }, response);
    const closing = harness.runtime.shutdown();
    gate.resolve();
    await Promise.all([creation, closing]);
    expect(harness.processes).toHaveLength(1);
    expect(harness.processes[0].killed).toBe(true);
    expect(response.statusCode).toBe(400);
    const later = createResponse();
    await create({ body: { sessionId: 'later', cwd: '/repo' } }, later);
    expect(later.statusCode).toBe(400);
    expect(harness.processes).toHaveLength(1);
    await harness.runtime.shutdown();
  });

  it('joins terminal cleanup and retires sessions before waiting for shutdown', async () => {
    const gate = deferred();
    let terminals;
    const harness = createHarness({ shutdownProcesses: async current => { terminals = current; await gate.promise; } });
    await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'running', cwd: '/repo' } }, createResponse());
    let done = false;
    const closing = harness.runtime.shutdown();
    expect(harness.runtime.shutdown()).toBe(closing);
    closing.then(() => { done = true; });
    await new Promise(resolve => setImmediate(resolve));
    expect(terminals).toHaveLength(1);
    expect(terminals[0].process).toBe(harness.processes[0]);
    expect(done).toBe(false);
    const later = createResponse();
    await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'later', cwd: '/repo' } }, later);
    expect(later.statusCode).toBe(400);
    gate.resolve();
    await closing;
    expect(done).toBe(true);
  });

  for (const removal of ['close', 'force-kill']) {
    it(`reaps a replacement PTY when ${removal} wins a pending restart`, async () => {
      const gate = { promise: Promise.resolve() };
      const harness = createHarness({ spawnDeferred: gate });
      try {
        await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'terminal', cwd: '/repo' } }, createResponse());
        const replacement = deferred();
        gate.promise = replacement.promise;
        const response = createResponse();
        const restarting = harness.routes.post.get('/api/terminal/:sessionId/restart')({ params: { sessionId: 'terminal' }, body: {} }, response);
        await new Promise((resolve) => setImmediate(resolve));
        const removed = createResponse();
        if (removal === 'close') {
          await harness.routes.delete.get('/api/terminal/:sessionId')({ params: { sessionId: 'terminal' } }, removed);
        } else {
          harness.routes.post.get('/api/terminal/force-kill')({ body: { sessionId: 'terminal' } }, removed);
        }
        replacement.resolve();
        await restarting;
        expect(harness.processes).toHaveLength(2);
        expect(harness.processes.every((child) => child.killed)).toBe(true);
        expect(response.statusCode).toBe(400);
      } finally { await harness.runtime.shutdown(); }
    });
  }

  it('rejects regular files as terminal working directories', async () => {
    const postRoutes = new Map();
    const app = {
      post(route, ...handlers) {
        postRoutes.set(route, handlers.at(-1));
      },
      get() {},
      delete() {},
    };
    const server = new EventEmitter();
    const runtime = createRuntime(server, {
      app,
      fs: {
        promises: {
          stat: async () => ({ isDirectory: () => false }),
        },
      },
      uiAuthController: { enabled: false, socketCredentialOf: async () => ({ clientId: null }) },
      buildAugmentedPath: () => '',
      TERMINAL_INPUT_WS_HEARTBEAT_INTERVAL_MS: 1000,
    });

    try {
      const createRoute = postRoutes.get('/api/terminal/create');
      const res = createResponse();

      await createRoute({ body: { cwd: '/tmp/not-a-directory' } }, res);

      expect(res.statusCode).toBe(400);
      expect(res.body).toEqual({ error: 'Invalid working directory' });
    } finally {
      await runtime.shutdown();
    }
  });

  it('names a missing working directory so the client can recover the session', async () => {
    let cwdMissing = false;
    const harness = createHarness({
      fs: {
        promises: {
          stat: async () => {
            if (cwdMissing) throw Object.assign(new Error('ENOENT: no such file or directory'), { code: 'ENOENT' });
            return { isDirectory: () => true };
          },
        },
      },
    });
    try {
      const create = harness.routes.post.get('/api/terminal/create');
      const created = createResponse();
      await create({ body: { sessionId: 'worktree-terminal', cwd: '/repo/.worktrees/feature' } }, created);
      expect(created.statusCode).toBe(200);

      cwdMissing = true;
      const recreated = createResponse();
      await create({ body: { sessionId: 'worktree-terminal-2', cwd: '/repo/.worktrees/feature' } }, recreated);
      expect(recreated.statusCode).toBe(400);
      expect(recreated.body).toEqual({ error: 'Invalid working directory', code: 'TERMINAL_CWD_MISSING' });

      const restarted = createResponse();
      await harness.routes.post.get('/api/terminal/:sessionId/restart')(
        { params: { sessionId: 'worktree-terminal' }, body: { cwd: '/repo/.worktrees/feature' } },
        restarted,
      );
      expect(restarted.statusCode).toBe(400);
      expect(restarted.body).toEqual({ error: 'Invalid working directory', code: 'TERMINAL_CWD_MISSING' });
    } finally { await harness.runtime.shutdown(); }
  });

  it('removes its websocket upgrade listener on shutdown', async () => {
    const server = new EventEmitter();
    const runtime = createRuntime(server);

    expect(server.listenerCount('upgrade')).toBe(1);

    await runtime.shutdown();

    expect(server.listenerCount('upgrade')).toBe(0);
  });

  it('gives the shell the directory variables from Settings without bringing back what it strips', async () => {
    const applyToDirectory = vi.fn(async (_directory, env) => ({
      ...env,
      PROJECT_TOOL: 'from-project',
      TERM: 'dumb',
      NODE_CHANNEL_FD: '3',
      OPENCHAMBER_UI_PASSWORD: 'test',
      OPENCHAMBER_UI_PASSWORD_FILE: '/test/path',
    }));
    const harness = createHarness({ environmentRuntime: { applyToDirectory } });
    try {
      await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'term-env', cwd: '/repo' } }, createResponse());
      expect(applyToDirectory).toHaveBeenCalledWith('/repo', expect.objectContaining({ PATH: expect.any(String) }), { refresh: true });
      const { env } = harness.processes[0].options;
      expect(env.PROJECT_TOOL).toBe('from-project');
      expect(env.TERM).toBe('xterm-256color');
      expect(env).not.toHaveProperty('NODE_CHANNEL_FD');
      expect(env).not.toHaveProperty('OPENCHAMBER_UI_PASSWORD');
      expect(env).not.toHaveProperty('OPENCHAMBER_UI_PASSWORD_FILE');
    } finally { await harness.runtime.shutdown(); }
  });

  it('creates client-identified sessions and forwards bounded resize operations', async () => {
    const harness = createHarness();
    try {
      const response = createResponse();
      await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'term-1', cwd: '/repo', cols: 120, rows: 40, themeMode: 'light', terminalBackground: '#faf8f0', terminalForeground: '#1b1b1b' } }, response);
      expect(response.body).toEqual({ sessionId: 'term-1', cols: 120, rows: 40, status: 'running', mode: 'interactive', purpose: { type: 'terminal' } });
      expect(harness.processes[0].options.cwd).toBe('/repo');
      expect(harness.processes[0].options.env.COLORFGBG).toBe('0;15');
      expect(harness.processes[0].options.env).not.toHaveProperty('NODE_CHANNEL_FD');
      expect(harness.processes[0].options.env).not.toHaveProperty('ARGV0');
      expect(harness.processes[0].options.env).not.toHaveProperty('ELECTRON_RUN_AS_NODE');
      if (process.platform !== 'win32') {
        expect(harness.processes[0].shell).toMatch(/\/env$/);
        expect(harness.processes[0].args.slice(0, unsetHostVariables.length + 1)).toEqual([...unsetHostVariables, expect.any(String)]);
      }
      harness.processes[0].emitData('\u001b[?2031h\u001b]10;?\u0007\u001b]11;?\u0007\u001b[0c');
      expect(harness.processes[0].writes).toEqual(['\u001b]10;rgb:1b1b/1b1b/1b1b\u001b\\', '\u001b]11;rgb:fafa/f8f8/f0f0\u001b\\', '\u001b[?1;2c']);

      const appearance = createResponse();
      harness.routes.post.get('/api/terminal/:sessionId/appearance')({ params: { sessionId: 'term-1' }, body: { themeMode: 'dark' } }, appearance);
      expect(appearance.body).toEqual({ success: true });
      expect(harness.processes[0].writes.at(-1)).toBe('\u001b[?997;1n');

      const resize = createResponse();
      harness.routes.post.get('/api/terminal/:sessionId/resize')({ params: { sessionId: 'term-1' }, body: { cols: 200, rows: 60 } }, resize);
      expect(resize.statusCode).toBe(200);
      expect(harness.processes[0].resizes).toEqual([[200, 60]]);

      const invalid = createResponse();
      harness.routes.post.get('/api/terminal/:sessionId/resize')({ params: { sessionId: 'term-1' }, body: { cols: 1001, rows: 60 } }, invalid);
      expect(invalid.statusCode).toBe(400);
    } finally { await harness.runtime.shutdown(); }
  });

  it('strips AppImage ARGV0 from PTY child environments', async () => {
    const previousArgv0 = process.env.ARGV0;
    process.env.ARGV0 = '/path/to/OpenChamber/OpenChamber-1.17.2-linux-x86_64.AppImage';
    const harness = createHarness();
    try {
      const response = createResponse();
      await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'term-argv0', cwd: '/repo', cols: 80, rows: 24 } }, response);
      expect(response.statusCode).toBe(200);
      expect(harness.processes[0].options.env).not.toHaveProperty('ARGV0');
      if (process.platform !== 'win32') {
        expect(harness.processes[0].shell).toMatch(/\/env$/);
        expect(harness.processes[0].args[0]).toBe('-u');
        expect(harness.processes[0].args[1]).toBe('ARGV0');
      }
    } finally {
      if (previousArgv0 === undefined) delete process.env.ARGV0;
      else process.env.ARGV0 = previousArgv0;
      await harness.runtime.shutdown();
    }
  });

  it('removes the AppImage launcher entries from the PTY environment', async () => {
    const previous = { APPDIR: process.env.APPDIR, LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH };
    process.env.APPDIR = '/tmp/.mount_OpenChAbC123';
    process.env.LD_LIBRARY_PATH = '/tmp/.mount_OpenChAbC123/usr/lib:/opt/cuda/lib64:';
    const harness = createHarness();
    try {
      const response = createResponse();
      await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'term-ld-path', cwd: '/repo', cols: 80, rows: 24 } }, response);
      expect(response.statusCode).toBe(200);
      expect(harness.processes[0].options.env.LD_LIBRARY_PATH).toBe('/opt/cuda/lib64');
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      await harness.runtime.shutdown();
    }
  });

  it('lists available shells and uses the selected shell for create and restart', async () => {
    const previousShell = process.env.OPENCHAMBER_TERMINAL_SHELL;
    process.env.OPENCHAMBER_TERMINAL_SHELL = '/bin/zsh';
    const executables = new Set(['/bin/zsh', '/bin/bash', '/bin/sh']);
    const harness = createHarness({
      fs: {
        promises: {
          stat: async () => ({ isDirectory: () => true }),
          readFile: async () => '/bin/zsh\n/bin/bash\n/bin/false\n',
        },
      },
      searchPathFor: (name) => executables.has(`/bin/${name}`) ? `/bin/${name}` : null,
      isExecutable: (candidate) => executables.has(candidate),
    });
    try {
      const listed = createResponse();
      await harness.routes.get.get('/api/terminal/shells')({}, listed);
      expect(listed.body).toEqual(expect.arrayContaining([
        { id: 'auto', name: 'Auto', supportsLogin: true },
        { id: 'zsh', name: 'zsh', supportsLogin: true },
        { id: 'bash', name: 'bash', supportsLogin: true },
        { id: 'sh', name: 'sh', supportsLogin: false },
      ]));

      const created = createResponse();
      await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'term-shell', cwd: '/repo', shell: 'zsh', loginShell: true } }, created);
      expect(created.statusCode).toBe(200);
      if (process.platform !== 'win32') {
        expect(harness.processes[0].shell).toMatch(/\/env$/);
        expect(harness.processes[0].args).toEqual([...unsetHostVariables, '/bin/zsh', '-l']);
      } else {
        expect(harness.processes[0].shell).toBe('/bin/zsh');
        expect(harness.processes[0].args).toEqual(['-l']);
      }

      const restarted = createResponse();
      await harness.routes.post.get('/api/terminal/:sessionId/restart')({ params: { sessionId: 'term-shell' }, body: { shell: 'bash', loginShell: true } }, restarted);
      expect(restarted.statusCode).toBe(200);
      if (process.platform !== 'win32') {
        expect(harness.processes[1].shell).toMatch(/\/env$/);
        expect(harness.processes[1].args).toEqual([...unsetHostVariables, '/bin/bash', '-l']);
      } else {
        expect(harness.processes[1].shell).toBe('/bin/bash');
        expect(harness.processes[1].args).toEqual(['-l']);
      }
    } finally {
      if (previousShell === undefined) delete process.env.OPENCHAMBER_TERMINAL_SHELL;
      else process.env.OPENCHAMBER_TERMINAL_SHELL = previousShell;
      await harness.runtime.shutdown();
    }
  });

  it('rejects invalid and unavailable explicit shells', async () => {
    const harness = createHarness({
      fs: {
        promises: {
          stat: async () => ({ isDirectory: () => true }),
          readFile: async () => '/bin/sh\n',
        },
      },
      searchPathFor: (name) => name === 'sh' ? '/bin/sh' : null,
      isExecutable: (candidate) => candidate === '/bin/sh',
    });
    try {
      for (const [shell, error] of [
        ['zsh -c whoami', 'Invalid terminal shell'],
        ['fish', 'Terminal shell "fish" is not available'],
      ]) {
        const response = createResponse();
        await harness.routes.post.get('/api/terminal/create')({ body: { cwd: '/repo', shell } }, response);
        expect(response.statusCode).toBe(400);
        expect(response.body).toEqual({ error });
      }
      expect(harness.processes).toHaveLength(0);
    } finally { await harness.runtime.shutdown(); }
  });

  it('rejects invalid login modes and an explicit shell without login mode', async () => {
    const harness = createHarness({
      fs: {
        promises: {
          stat: async () => ({ isDirectory: () => true }),
          readFile: async () => '/bin/sh\n',
        },
      },
      searchPathFor: (name) => name === 'sh' ? '/bin/sh' : null,
      isExecutable: (candidate) => candidate === '/bin/sh',
    });
    try {
      for (const [loginShell, error] of [
        ['true', 'Invalid terminal login mode'],
        [true, 'Terminal shell "sh" does not support login mode'],
      ]) {
        const response = createResponse();
        await harness.routes.post.get('/api/terminal/create')({ body: { cwd: '/repo', shell: 'sh', loginShell } }, response);
        expect(response.statusCode).toBe(400);
        expect(response.body).toEqual({ error });
      }
      expect(harness.processes).toHaveLength(0);
    } finally { await harness.runtime.shutdown(); }
  });

  it('starts the first Auto shell with login mode before shells without it', async () => {
    const previousShell = process.env.OPENCHAMBER_TERMINAL_SHELL;
    const previousUserShell = process.env.SHELL;
    process.env.OPENCHAMBER_TERMINAL_SHELL = '/bin/sh';
    process.env.SHELL = '/bin/zsh';
    const executables = new Set(['/bin/sh', '/bin/zsh']);
    const harness = createHarness({
      searchPathFor: (name) => executables.has(`/bin/${name}`) ? `/bin/${name}` : null,
      isExecutable: (candidate) => executables.has(candidate),
    });
    const shellOf = (spawned) => process.platform === 'win32' ? spawned.shell : spawned.args[unsetHostVariables.length];
    const argsOf = (spawned) => process.platform === 'win32' ? spawned.args : spawned.args.slice(unsetHostVariables.length + 1);
    try {
      const created = createResponse();
      await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'term-auto-login', cwd: '/repo', shell: 'auto', loginShell: true } }, created);
      expect(created.statusCode).toBe(200);
      expect(harness.processes).toHaveLength(1);
      expect(shellOf(harness.processes[0])).toBe('/bin/zsh');
      expect(argsOf(harness.processes[0])).toEqual(['-l']);

      const plain = createResponse();
      await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'term-auto-plain', cwd: '/repo', shell: 'auto', loginShell: false } }, plain);
      expect(plain.statusCode).toBe(200);
      expect(shellOf(harness.processes[1])).toBe('/bin/sh');
      expect(argsOf(harness.processes[1])).toEqual([]);
    } finally {
      if (previousShell === undefined) delete process.env.OPENCHAMBER_TERMINAL_SHELL;
      else process.env.OPENCHAMBER_TERMINAL_SHELL = previousShell;
      if (previousUserShell === undefined) delete process.env.SHELL;
      else process.env.SHELL = previousUserShell;
      await harness.runtime.shutdown();
    }
  });

  it('falls back to an Auto shell without login mode when none can log in', async () => {
    const previousShell = process.env.OPENCHAMBER_TERMINAL_SHELL;
    process.env.OPENCHAMBER_TERMINAL_SHELL = '/bin/sh';
    const harness = createHarness({
      searchPathFor: (name) => name === 'sh' ? '/bin/sh' : null,
      isExecutable: (candidate) => candidate === '/bin/sh',
    });
    try {
      const created = createResponse();
      await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'term-auto-fallback', cwd: '/repo', shell: 'auto', loginShell: true } }, created);
      expect(created.statusCode).toBe(200);
      expect(harness.processes).toHaveLength(1);
      expect(harness.processes[0].args).not.toContain('-l');

      const restarted = createResponse();
      await harness.routes.post.get('/api/terminal/:sessionId/restart')({ params: { sessionId: 'term-auto-fallback' }, body: { shell: 'auto', loginShell: true } }, restarted);
      expect(restarted.statusCode).toBe(200);
      expect(harness.processes).toHaveLength(2);
      expect(harness.processes[1].args).not.toContain('-l');

      const command = createResponse();
      await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'term-auto-command', cwd: '/repo', mode: 'command', command: 'printf ready', shell: 'auto', loginShell: true } }, command);
      expect(command.statusCode).toBe(200);
      expect(harness.processes).toHaveLength(3);
      expect(harness.processes[2].args).not.toContain('-l');
      expect(harness.processes[2].args).toContain('-c');
    } finally {
      if (previousShell === undefined) delete process.env.OPENCHAMBER_TERMINAL_SHELL;
      else process.env.OPENCHAMBER_TERMINAL_SHELL = previousShell;
      await harness.runtime.shutdown();
    }
  });

  it('preserves the running process when a replacement shell is unavailable', async () => {
    const harness = createHarness({
      fs: {
        promises: {
          stat: async () => ({ isDirectory: () => true }),
          readFile: async () => '/bin/sh\n',
        },
      },
      searchPathFor: (name) => name === 'sh' ? '/bin/sh' : null,
      isExecutable: (candidate) => candidate === '/bin/sh',
    });
    try {
      await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'term-1', cwd: '/repo', shell: 'sh' } }, createResponse());
      const restarted = createResponse();

      await harness.routes.post.get('/api/terminal/:sessionId/restart')({ params: { sessionId: 'term-1' }, body: { shell: 'fish' } }, restarted);

      expect(restarted.statusCode).toBe(400);
      expect(restarted.body.error).toBe('Terminal shell "fish" is not available');
      expect(harness.processes).toHaveLength(1);
      expect(harness.processes[0].killed).toBe(false);
    } finally { await harness.runtime.shutdown(); }
  });

  it('deduplicates concurrent creates and rejects cross-directory id reuse', async () => {
    const harness = createHarness();
    try {
      const create = harness.routes.post.get('/api/terminal/create');
      const first = createResponse();
      const second = createResponse();
      await Promise.all([
        create({ body: { sessionId: 'term-shared', cwd: '/repo' } }, first),
        create({ body: { sessionId: 'term-shared', cwd: '/repo' } }, second),
      ]);
      expect(harness.processes).toHaveLength(1);
      expect(first.body.sessionId).toBe('term-shared');
      expect(second.body.sessionId).toBe('term-shared');

      const conflicting = createResponse();
      await create({ body: { sessionId: 'term-shared', cwd: '/other' } }, conflicting);
      expect(conflicting.statusCode).toBe(400);
      expect(conflicting.body.error).toBe('Terminal session belongs to a different working directory');
      expect(harness.processes).toHaveLength(1);
    } finally { await harness.runtime.shutdown(); }
  });

  it('rejects concurrent creates with conflicting shell preferences', async () => {
    const harness = createHarness();
    try {
      const create = harness.routes.post.get('/api/terminal/create');
      const first = createResponse();
      const conflicting = createResponse();
      await Promise.all([
        create({ body: { sessionId: 'term-shared', cwd: '/repo', shell: 'auto' } }, first),
        create({ body: { sessionId: 'term-shared', cwd: '/repo', shell: 'zsh' } }, conflicting),
      ]);

      expect(first.statusCode).toBe(200);
      expect(conflicting.statusCode).toBe(400);
      expect(conflicting.body.error).toBe('Terminal session is already being created with a different shell');
      expect(harness.processes).toHaveLength(1);
    } finally { await harness.runtime.shutdown(); }
  });

  it('rejects concurrent creates with conflicting login modes', async () => {
    const harness = createHarness();
    try {
      const create = harness.routes.post.get('/api/terminal/create');
      const first = createResponse();
      const conflicting = createResponse();
      await Promise.all([
        create({ body: { sessionId: 'term-shared', cwd: '/repo', shell: 'auto', loginShell: false } }, first),
        create({ body: { sessionId: 'term-shared', cwd: '/repo', shell: 'auto', loginShell: true } }, conflicting),
      ]);

      expect(first.statusCode).toBe(200);
      expect(conflicting.statusCode).toBe(400);
      expect(conflicting.body.error).toBe('Terminal session is already being created with a different login mode');
      expect(harness.processes).toHaveLength(1);
    } finally { await harness.runtime.shutdown(); }
  });

  it('restarts atomically with the same identity and closes the previous process', async () => {
    const harness = createHarness();
    try {
      await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'term-1', cwd: '/repo' } }, createResponse());
      const restarted = createResponse();
      await harness.routes.post.get('/api/terminal/:sessionId/restart')({ params: { sessionId: 'term-1' }, body: { cwd: '/other', cols: 90, rows: 30 } }, restarted);
      expect(restarted.body).toEqual({ sessionId: 'term-1', cols: 90, rows: 30, status: 'running' });
      expect(harness.processes).toHaveLength(2);
      expect(harness.processes[0].killed).toBe(true);
      expect(harness.processes[1].options.cwd).toBe('/other');
    } finally { await harness.runtime.shutdown(); }
  });

  it('serializes concurrent restarts without orphaning replacement processes', async () => {
    const harness = createHarness();
    try {
      const create = harness.routes.post.get('/api/terminal/create');
      const restart = harness.routes.post.get('/api/terminal/:sessionId/restart');
      await create({ body: { sessionId: 'term-1', cwd: '/repo' } }, createResponse());
      const first = createResponse();
      const second = createResponse();

      await Promise.all([
        restart({ params: { sessionId: 'term-1' }, body: { cwd: '/first' } }, first),
        restart({ params: { sessionId: 'term-1' }, body: { cwd: '/second' } }, second),
      ]);

      expect(first.statusCode).toBe(200);
      expect(second.statusCode).toBe(200);
      expect(harness.processes).toHaveLength(3);
      expect(harness.processes[0].killed).toBe(true);
      expect(harness.processes[1].killed).toBe(true);
      expect(harness.processes[2].killed).toBe(false);
      expect(harness.processes[2].options.cwd).toBe('/second');
    } finally { await harness.runtime.shutdown(); }
  });

  it('retains exited sessions until explicit close', async () => {
    const broadcastUiEvent = vi.fn();
    const harness = createHarness({ broadcastUiEvent });
    try {
      await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'term-1', cwd: '/repo' } }, createResponse());
      expect(broadcastUiEvent.mock.calls).toEqual([[{ type: 'openchamber:terminal-sessions-changed', properties: {} }]]);
      harness.processes[0].emitData('last output');
      expect(broadcastUiEvent).toHaveBeenCalledTimes(1);
      harness.processes[0].emitExit(7, 0);
      expect(broadcastUiEvent).toHaveBeenCalledTimes(2);
      const resize = createResponse();
      harness.routes.post.get('/api/terminal/:sessionId/resize')({ params: { sessionId: 'term-1' }, body: { cols: 80, rows: 24 } }, resize);
      expect(resize.statusCode).toBe(200);
      const closed = createResponse();
      await harness.routes.delete.get('/api/terminal/:sessionId')({ params: { sessionId: 'term-1' } }, closed);
      expect(closed.body).toEqual({ success: true });
      expect(broadcastUiEvent).toHaveBeenCalledTimes(3);
    } finally { await harness.runtime.shutdown(); }
  });

  it('stays closed when an exited session is closed while it is being created again', async () => {
    const gates = [Promise.resolve(), deferred()];
    const harness = createHarness({ spawnDeferred: { get promise() { return gates.length > 1 ? gates.shift() : gates[0].promise; } } });
    try {
      const create = harness.routes.post.get('/api/terminal/create');
      await create({ body: { sessionId: 'term-1', cwd: '/repo' } }, createResponse());
      harness.processes[0].emitExit(0, 0);

      const recreated = createResponse();
      const closed = createResponse();
      const creating = create({ body: { sessionId: 'term-1', cwd: '/repo' } }, recreated);
      await Promise.resolve();
      const closing = harness.routes.delete.get('/api/terminal/:sessionId')({ params: { sessionId: 'term-1' } }, closed);
      gates[0].resolve();
      await Promise.all([creating, closing]);

      expect(closed.body).toEqual({ success: true });
      expect(recreated.body).toEqual({ error: 'Terminal session was closed during creation' });
      const again = createResponse();
      await harness.routes.delete.get('/api/terminal/:sessionId')({ params: { sessionId: 'term-1' } }, again);
      expect(again.statusCode).toBe(404);
    } finally { await harness.runtime.shutdown(); }
  });

  it('escalates close to SIGKILL when a running process ignores SIGTERM', async () => {
    const harness = createHarness();
    try {
      await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'term-1', cwd: '/repo' } }, createResponse());
      await harness.routes.delete.get('/api/terminal/:sessionId')({ params: { sessionId: 'term-1' } }, createResponse());
      expect(harness.processes[0].kills).toEqual(['SIGTERM', 'SIGKILL']);
    } finally { await harness.runtime.shutdown(); }
  });

  it('refuses a sandboxed page (Origin: null) even when the UI has no password', async () => {
    const server = http.createServer();
    const refused = [];
    const runtime = createRuntime(server, {
      rejectWebSocketUpgrade(socket, status) {
        refused.push(status);
        socket.write(`HTTP/1.1 ${status} Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
        socket.destroy();
      },
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const socketUrl = `ws://127.0.0.1:${server.address().port}/api/terminal/ws`;
    const handshake = (headers) => new Promise((resolve) => {
      const socket = new WebSocket(socketUrl, { headers });
      socket.once('open', () => { socket.close(); resolve('open'); });
      socket.once('unexpected-response', (_req, res) => resolve(res.statusCode));
      socket.once('error', () => resolve('error'));
    });
    try {
      expect(await handshake({ Origin: 'null' })).toBe(403);
      expect(refused).toEqual([403]);
      // Native clients send no Origin and keep working without a password.
      expect(await handshake({})).toBe('open');
    } finally {
      await runtime.shutdown();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('does not write an HTTP rejection onto a socket that already completed its upgrade', async () => {
    const server = http.createServer();
    const refused = [];
    const logged = [];
    const runtime = createRuntime(server, {
      logger: { warn: (...args) => logged.push(args.join(' ')) },
      rejectWebSocketUpgrade(socket, status, reason) {
        refused.push({ status, reason });
        if (!socket || socket.destroyed) return;
        // Mirrors the real helper: it writes an HTTP status line, which is only
        // valid before the handshake switches protocols.
        try { socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\n\r\n`); } catch { /* closed */ }
        try { socket.destroy(); } catch { /* closed */ }
      },
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const socket = net.connect(port, '127.0.0.1');
    await new Promise((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('error', reject);
    });
    let bytes = '';
    socket.on('data', (chunk) => { bytes += chunk.toString('latin1'); });
    try {
      // First upgrade completes and writes the 101. The second one hits ws's
      // "called more than once" throw, which used to land in the bare catch and
      // append a 500 status line to a connection that is no longer HTTP.
      const req = manualUpgradeRequest(port);
      server.emit('upgrade', req, socket, Buffer.alloc(0));
      server.emit('upgrade', req, socket, Buffer.alloc(0));
      await new Promise((resolve) => setTimeout(resolve, 150));

      // The socket was destroyed by the failure path, and no HTTP rejection was
      // written for a connection that had already switched protocols.
      expect(refused).toEqual([]);
      expect(bytes).not.toContain('500');
      // The upgrade error was not swallowed: it reached the logger.
      expect(logged.some((line) => /terminal/i.test(line) && /upgrade/i.test(line))).toBe(true);
    } finally {
      socket.destroy();
      await runtime.shutdown();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('runs snapshot-first attach, scoped I/O, replay, reconnect, and close over a real websocket', async () => {
    const app = createHttpTestApp();
    const server = http.createServer(app);
    const processes = [];
    const loadPtyProvider = async () => ({
      backend: 'fake-pty',
      spawn: () => {
        const data = new Set();
        const exits = new Set();
        const process = {
          pid: 99123,
          killed: false,
          writes: [],
          write(value) { this.writes.push(value); }, resize() {}, kill() { this.killed = true; },
          onData(handler) { data.add(handler); return { dispose: () => data.delete(handler) }; },
          onExit(handler) { exits.add(handler); return { dispose: () => exits.delete(handler) }; },
          emitData(value) { for (const handler of data) handler(value); },
          emitExit(exitCode) { for (const handler of exits) handler({ exitCode, signal: 0 }); },
        };
        processes.push(process);
        return process;
      },
    });
    const runtime = createRuntime(server, {
      app, loadPtyProvider,
      terminalTerminationGraceMs: 10,
      fs: { promises: { stat: async () => ({ isDirectory: () => true }) } },
      searchPathFor: () => '/bin/sh', isExecutable: () => true,
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const base = `http://127.0.0.1:${address.port}`;
    const socketUrl = `ws://127.0.0.1:${address.port}/api/terminal/ws`;
    const sockets = [];

    try {
      const created = await fetch(`${base}/api/terminal/create`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: 'term-live', cwd: '/repo', cols: 80, rows: 24 }),
      });
      expect(created.status).toBe(200);
      const secondCreated = await fetch(`${base}/api/terminal/create`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: 'term-second', cwd: '/other', cols: 80, rows: 24 }),
      });
      expect(secondCreated.status).toBe(200);

      const first = await openTerminalSocket(socketUrl);
      sockets.push(first.socket);
      first.socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'term-live' }));
      first.socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'term-second' }));
      expect(await first.next('snapshot', 'term-live')).toMatchObject({ s: 'term-live', q: 0, history: '', status: 'running', cols: 80, rows: 24 });
      expect(await first.next('snapshot', 'term-second')).toMatchObject({ s: 'term-second', q: 0, history: '', status: 'running', cols: 80, rows: 24 });
      first.socket.send(createTerminalWsControlFrame({ t: 'write', v: 3, s: 'term-live', d: 'echo ok\r' }));
      first.socket.send(createTerminalWsControlFrame({ t: 'write', v: 3, s: 'term-second', d: 'pwd\r' }));
      first.socket.send(createTerminalWsControlFrame({ t: 'write', v: 3, s: 'term-live', d: 'echo next\r' }));
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(processes[0].writes).toEqual(['echo ok\r', 'echo next\r']);
      expect(processes[1].writes).toEqual(['pwd\r']);

      processes[1].emitData('/other\r\n');
      expect(await first.next('output', 'term-second')).toMatchObject({ s: 'term-second', q: 1, d: '/other\r\n' });
      first.socket.send(createTerminalWsControlFrame({ t: 'detach', v: 3, s: 'term-second' }));
      await new Promise((resolve) => setTimeout(resolve, 5));
      processes[1].emitData('detached\r\n');
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(first.messages.some((message) => message?.t === 'output' && message.s === 'term-second')).toBe(false);

      // Output after a quiet spell goes out at once; what follows within the
      // batch window joins one frame.
      processes[0].emitData('ok\r\n');
      processes[0].emitData('\u001b[6n');
      for (let index = 0; index < 8193; index += 1) processes[0].emitData('x');
      expect(await first.next('output', 'term-live')).toMatchObject({ s: 'term-live', q: 1, d: 'ok\r\n' });
      expect(await first.next('output', 'term-live')).toMatchObject({ s: 'term-live', q: 2, d: `\u001b[6n${'x'.repeat(8193)}`, r: 'x'.repeat(8193) });
      await new Promise(resolve => setTimeout(resolve, 40));
      expect(first.messages.some(message => message?.t === 'output' && message.s === 'term-live')).toBe(false);
      processes[0].emitData('before\u001b[');
      processes[0].emitData('6nafter');
      expect(await first.next('output', 'term-live')).toMatchObject({ s: 'term-live', q: 3, d: 'before\u001b[', r: 'before' });
      expect(await first.next('output', 'term-live')).toMatchObject({ s: 'term-live', q: 4, d: '6nafter', r: 'after' });
      await new Promise(resolve => setTimeout(resolve, 40));
      const sizedChunk = 's'.repeat(32 * 1024);
      const originalSetTimeout = globalThis.setTimeout;
      const delayedBatchTimer = vi.spyOn(globalThis, 'setTimeout').mockImplementation((callback, delay, ...args) =>
        originalSetTimeout(callback, delay === 12 ? 1000 : delay, ...args));
      try {
        // A full batch goes out without waiting for the window to close.
        processes[0].emitData('lead');
        processes[0].emitData(sizedChunk);
        expect(await first.next('output', 'term-live')).toMatchObject({ s: 'term-live', q: 5, d: 'lead' });
        expect(await first.next('output', 'term-live')).toMatchObject({ s: 'term-live', q: 6, d: sizedChunk });
      } finally { delayedBatchTimer.mockRestore(); }
      await new Promise(resolve => setTimeout(resolve, 25));
      expect(first.messages.some(message => message?.t === 'output' && message.s === 'term-live')).toBe(false);
      const secondClosed = await fetch(`${base}/api/terminal/term-second`, { method: 'DELETE' });
      expect(secondClosed.status).toBe(200);
      first.socket.close();

      // A reconnecting client replays history at the size the PTY currently has.
      const resized = await fetch(`${base}/api/terminal/term-live/resize`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ cols: 120, rows: 40 }),
      });
      expect(resized.status).toBe(200);

      const second = await openTerminalSocket(socketUrl);
      sockets.push(second.socket);
      second.socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'term-live' }));
      expect(await second.next('snapshot')).toMatchObject({ s: 'term-live', q: 6, history: `ok\r\n${'x'.repeat(8193)}beforeafterlead${sizedChunk}`, status: 'running', cols: 120, rows: 40 });
      // Compare snapshots to the old whole-string trim rule, including UTF-16
      // pairs split across PTY callbacks and a boundary inside UTF-8 bytes.
      let expectedHistory = `ok\r\n${'x'.repeat(8193)}beforeafterlead${sizedChunk}`;
      const appendExpected = (text, chunks = [text]) => {
        expectedHistory += text;
        const bytes = Buffer.from(expectedHistory);
        if (bytes.length > 512 * 1024) {
          let start = bytes.length - 512 * 1024;
          while (start < bytes.length && (bytes[start] & 0xc0) === 0x80) start += 1;
          expectedHistory = bytes.subarray(start).toString('utf8');
        }
        for (const chunk of chunks) processes[0].emitData(chunk);
      };
      for (const text of ['\uD83D', '\uDE00', 'a'.repeat(512 * 1024 + 32), '\uD83D', '\uDE00', '', '€'.repeat(300), 'tail']) appendExpected(text);
      appendExpected('x'.repeat(8193), Array(8193).fill('x'));
      second.socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'term-live' }));
      expect((await second.next('snapshot')).history).toBe(expectedHistory);
      appendExpected('b'.repeat(512 * 1024 + 128) + '€');
      second.socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'term-live' }));
      const bounded = await second.next('snapshot');
      expect(bounded.history).toBe(expectedHistory);
      expect(Buffer.byteLength(bounded.history)).toBeLessThanOrEqual(512 * 1024);
      expect(bounded.gzipped).toBeUndefined();
      second.socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'term-live', z: 1 }));
      expect(await second.next('snapshot')).toMatchObject({ gzipped: true, q: bounded.q, history: expectedHistory });
      processes[0].emitExit(7);
      expect(await second.next('exit')).toMatchObject({ s: 'term-live', q: bounded.q + 1, exitCode: 7 });

      const closed = await fetch(`${base}/api/terminal/term-live`, { method: 'DELETE' });
      expect(closed.status).toBe(200);
      expect(await second.next('error')).toMatchObject({ s: 'term-live', code: 'CLOSED', fatal: true });

      await fetch(`${base}/api/terminal/create`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: 'term-kill', cwd: '/repo' }),
      });
      second.socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'term-kill' }));
      await second.next('snapshot');
      processes[2].emitData('sent at once ');
      processes[2].emitData('pending before kill');
      expect(await second.next('output', 'term-kill')).toMatchObject({ s: 'term-kill', d: 'sent at once ' });
      const killed = await fetch(`${base}/api/terminal/force-kill`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ cwd: '/repo' }),
      });
      expect(await killed.json()).toEqual({ success: true, killedCount: 1, killedSessionIds: ['term-kill'] });
      expect(await second.next('output', 'term-kill')).toMatchObject({ s: 'term-kill', d: 'pending before kill' });
      expect(await second.next('error')).toMatchObject({ s: 'term-kill', code: 'KILLED', fatal: true });
      expect(processes[2].killed).toBe(true);
    } finally {
      for (const socket of sockets) socket.terminate();
      await runtime.shutdown();
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  }, 15_000);

  it('keeps raw overflow output unchanged and reconnects with safe history after exit', async () => {
    const server = http.createServer();
    const harness = createHarness({ server });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    let client;
    try {
      await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'overflow', cwd: '/repo' } }, createResponse());
      client = await openTerminalSocket(`ws://127.0.0.1:${server.address().port}/api/terminal/ws`);
      client.socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'overflow' }));
      await client.next('snapshot');
      const first = 'before\u001b]0;';
      const chunks = ['x'.repeat(16 * 1024), 'hidden\u001b', '\\after\u001b[31mred\u001b[0m\u001b]11;?'];
      harness.processes[0].emitData(first);
      for (const chunk of chunks) harness.processes[0].emitData(chunk);
      harness.processes[0].emitExit(7);
      expect(await client.next('output')).toMatchObject({ q: 1, d: first, r: 'before' });
      expect(await client.next('output')).toMatchObject({ q: 2, d: chunks.join(''), r: 'after\u001b[31mred\u001b[0m' });
      expect(await client.next('exit')).toMatchObject({ q: 3, exitCode: 7 });

      client.socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'overflow' }));
      expect(await client.next('snapshot')).toMatchObject({ q: 3, status: 'exited', history: 'beforeafter\u001b[31mred\u001b[0m' });
      await harness.routes.post.get('/api/terminal/:sessionId/restart')({ params: { sessionId: 'overflow' }, body: {} }, createResponse());
      expect(await client.next('restarted')).toMatchObject({ history: '' });
      harness.processes[0].emitData('stale\u0007');
      harness.processes[1].emitData('new output');
      expect(await client.next('output')).toMatchObject({ d: 'new output' });
      client.socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'overflow' }));
      expect(await client.next('snapshot')).toMatchObject({ status: 'running', history: 'new output' });
    } finally {
      client?.socket.terminate();
      await harness.runtime.shutdown();
      await new Promise(resolve => server.close(resolve));
    }
  });

  it('disconnects a slow terminal socket and replays the bounded history on reconnect', async () => {
    const app = createHttpTestApp();
    const server = http.createServer(app);
    let emitData;
    const runtime = createRuntime(server, {
      app,
      loadPtyProvider: async () => ({ backend: 'fake-pty', spawn: async () => ({
        pid: 42, write() {}, resize() {}, kill() {},
        onData(handler) { emitData = handler; return { dispose() {} }; },
        onExit() { return { dispose() {} }; },
      }) }),
      fs: { promises: { stat: async () => ({ isDirectory: () => true }) } },
      searchPathFor: () => '/bin/sh', isExecutable: () => true,
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = `ws://127.0.0.1:${server.address().port}/api/terminal/ws`;
    const sockets = [];
    try {
      const created = await fetch(`http://127.0.0.1:${server.address().port}/api/terminal/create`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: 'slow', cwd: '/repo' }),
      });
      expect(created.status).toBe(200);
      const slow = await openTerminalSocket(url);
      sockets.push(slow.socket);
      slow.socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'slow' }));
      await slow.next('snapshot');
      const healthy = await openTerminalSocket(url);
      sockets.push(healthy.socket);
      healthy.socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'slow' }));
      await healthy.next('snapshot');
      const closed = new Promise(resolve => slow.socket.once('close', resolve));
      slow.socket.pause();
      const chunk = crypto.randomBytes(192 * 1024).toString('base64');
      for (let index = 0; index < 80; index += 1) {
        emitData(chunk);
        expect((await healthy.next('output', 'slow')).q).toBe(index + 1);
      }
      slow.socket.resume();
      await closed;
      expect(healthy.socket.readyState).toBe(WebSocket.OPEN);

      const resumed = await openTerminalSocket(url);
      sockets.push(resumed.socket);
      resumed.socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'slow' }));
      const snapshot = await resumed.next('snapshot');
      expect(snapshot.history).toBe((chunk.repeat(2)).slice(-512 * 1024));
      expect(snapshot.q).toBeGreaterThan(0);
    } finally {
      for (const socket of sockets) socket.terminate();
      await runtime.shutdown();
      server.closeAllConnections?.();
      await new Promise(resolve => server.close(resolve));
    }
  }, 15_000);

  it('binds tunnel-authenticated terminal sockets to session expiry and revocation', async () => {
    const { createUiAuth } = await import('../ui-auth/ui-auth.js');
    const uiAuthController = createUiAuth({ password: crypto.randomBytes(24).toString('hex') });
    const tunnelAuthController = createTunnelAuth();
    const publicUrl = 'https://terminal-tunnel.example.test';
    const tunnelId = 'terminal-test-tunnel';
    tunnelAuthController.setActiveTunnel({ tunnelId, publicUrl });
    const exchange = (sessionTtlMs) => {
      const { token } = tunnelAuthController.issueBootstrapToken({ ttlMs: 60_000 });
      const response = { cookie: null, setHeader(_name, value) { this.cookie = value.split(';')[0]; } };
      const result = tunnelAuthController.exchangeBootstrapToken({
        req: { headers: { host: new URL(publicUrl).host }, socket: { remoteAddress: '127.0.0.1' } },
        res: response,
        token,
        sessionTtlMs,
      });
      expect(result.ok).toBe(true);
      return response.cookie;
    };

    const server = http.createServer();
    const otherUiOrigin = `${publicUrl}:8443`;
    const security = createRequestSecurityRuntime({ readSettingsFromDiskMigrated: async () => ({ publicOrigin: otherUiOrigin }) });
    // Stands in for a paired client's URL token, which the UI auth controller accepts on its own.
    const pairedAwareUiAuth = {
      enabled: true,
      socketCredentialOf: async (req) => (req.url.endsWith('?pairedToken=valid') ? { clientId: 'paired' } : uiAuthController.socketCredentialOf(req)),
    };
    const { routes, processes, runtime } = createHarness({ server, uiAuthController: pairedAwareUiAuth, tunnelAuthController, ...security });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const socketUrl = `ws://127.0.0.1:${server.address().port}/api/terminal/ws`;
    const sockets = [];
    try {
      await routes.post.get('/api/terminal/create')({ body: { sessionId: 'tunnel-terminal', cwd: '/repo' } }, createResponse());
      expect(processes).toHaveLength(1);

      const connect = (cookie, origin = publicUrl) => {
        const socket = new WebSocket(socketUrl, {
          origin,
          headers: { Host: 'terminal-tunnel.example.test', Cookie: cookie },
        });
        sockets.push(socket);
        const hello = new Promise(resolve => socket.once('message', raw => resolve(readTerminalWsControlFrame(raw))));
        return new Promise((resolve, reject) => {
          socket.once('error', reject);
          socket.once('unexpected-response', (_request, response) => {
            response.resume();
            resolve({ socket, status: response.statusCode });
          });
          socket.once('open', () => {
            resolve({ socket, status: 101, hello });
          });
        });
      };
      const opened = async (cookie) => {
        const result = await connect(cookie);
        expect(result.status).toBe(101);
        expect(await result.hello).toEqual({ t: 'hello', v: 3 });
        return result.socket;
      };
      const closed = socket => new Promise(resolve => socket.once('close', resolve));
      const noSession = await connect('oc_tunnel_session=missing');
      expect(noSession.status).toBe(401);
      const paired = new WebSocket(`${socketUrl}?pairedToken=valid`, { origin: 'capacitor://localhost', headers: { Host: 'studio-mac.local' } });
      sockets.push(paired);
      await new Promise((resolve, reject) => { paired.once('open', resolve); paired.once('error', reject); });
      paired.terminate();
      const revocationCookie = exchange(60_000);
      const revocationSocket = await opened(revocationCookie);
      expect((await connect(revocationCookie, 'https://untrusted.example')).status).toBe(403);
      expect((await connect(revocationCookie, otherUiOrigin)).status).toBe(403);
      const revocationClose = closed(revocationSocket);
      tunnelAuthController.revokeTunnelArtifacts(tunnelId);
      await revocationClose;
      expect(revocationSocket.readyState).toBe(WebSocket.CLOSED);
      expect((await connect(revocationCookie)).status).toBe(401);
      expect(processes[0].killed).toBe(false);

      const expiring = exchange(500);
      const expiringSocket = await opened(expiring);
      await closed(expiringSocket);
      expect((await connect(expiring)).status).toBe(401);
      expect(processes[0].killed).toBe(false);
      const replacedCookie = exchange(60_000);
      const replacing = closed(await opened(replacedCookie));
      tunnelAuthController.setActiveTunnel({ tunnelId: 'replacement-tunnel', publicUrl });
      await replacing;
      expect((await connect(replacedCookie)).status).toBe(401);
      expect(processes[0].killed).toBe(false);
    } finally {
      for (const socket of sockets) socket.terminate();
      await runtime.shutdown();
      await new Promise(resolve => server.close(resolve));
      uiAuthController.dispose();
    }
  });

  it('creates command-mode sessions and echoes the effective mode', async () => {
    const harness = createHarness({
      searchPathFor: (name) => name === 'bash' ? '/bin/bash' : '/bin/sh',
      isExecutable: (candidate) => candidate === '/bin/bash' || candidate === '/bin/sh',
    });
    try {
      const response = createResponse();
      await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'term-command', cwd: '/repo', mode: 'command', command: 'printf ready', shell: 'bash', loginShell: true } }, response);

      expect(response.statusCode).toBe(200);
      expect(response.body).toEqual({ sessionId: 'term-command', cols: 80, rows: 24, status: 'running', mode: 'command', purpose: { type: 'terminal' } });
      if (process.platform !== 'win32') {
        expect(harness.processes[0].shell).toMatch(/\/env$/);
        expect(harness.processes[0].args).toEqual([...unsetHostVariables, '/bin/bash', '-l', '-i', '-c', 'printf ready']);
      } else {
        expect(harness.processes[0].args).toEqual(['-l', '-i', '-c', 'printf ready']);
      }
    } finally { await harness.runtime.shutdown(); }
  });

  it('rejects invalid terminal mode and command combinations', async () => {
    const harness = createHarness();
    try {
      for (const [body, error] of [
        [{ cwd: '/repo', mode: 'script' }, 'Invalid terminal mode'],
        [{ cwd: '/repo', mode: 'command' }, 'Terminal command is required'],
        [{ cwd: '/repo', mode: 'command', command: '   ' }, 'Terminal command is required'],
        [{ cwd: '/repo', mode: 'interactive', command: 'echo nope' }, 'Interactive terminal create does not accept a command'],
        [{ cwd: '/repo', mode: 'command', command: 'x'.repeat(65_537) }, 'Terminal command exceeds the input limit'],
      ]) {
        const response = createResponse();
        await harness.routes.post.get('/api/terminal/create')({ body }, response);
        expect(response.statusCode).toBe(400);
        expect(response.body).toEqual({ error });
      }
      expect(harness.processes).toHaveLength(0);
    } finally { await harness.runtime.shutdown(); }
  });

  it('rejects same-id running creates when mode or command do not match', async () => {
    const harness = createHarness();
    try {
      const create = harness.routes.post.get('/api/terminal/create');
      await create({ body: { sessionId: 'term-shared', cwd: '/repo' } }, createResponse());

      const modeMismatch = createResponse();
      await create({ body: { sessionId: 'term-shared', cwd: '/repo', mode: 'command', command: 'printf ready' } }, modeMismatch);
      expect(modeMismatch.statusCode).toBe(400);
      expect(modeMismatch.body).toEqual({ error: 'Terminal session is already running with a different mode' });

      await create({ body: { sessionId: 'term-command', cwd: '/repo', mode: 'command', command: 'printf ready' } }, createResponse());

      const commandMismatch = createResponse();
      await create({ body: { sessionId: 'term-command', cwd: '/repo', mode: 'command', command: 'printf other' } }, commandMismatch);
      expect(commandMismatch.statusCode).toBe(400);
      expect(commandMismatch.body).toEqual({ error: 'Terminal session is already running with a different command' });
    } finally { await harness.runtime.shutdown(); }
  });

  it('rejects pending creates when command mode does not match the in-flight request', async () => {
    const spawnDeferred = deferred();
    const harness = createHarness({ spawnDeferred });
    try {
      const create = harness.routes.post.get('/api/terminal/create');
      const first = createResponse();
      const conflictingMode = createResponse();
      const conflictingCommand = createResponse();

      const firstPromise = create({ body: { sessionId: 'term-pending', cwd: '/repo', mode: 'command', command: 'printf ready' } }, first);
      await Promise.resolve();
      const secondPromise = create({ body: { sessionId: 'term-pending', cwd: '/repo' } }, conflictingMode);
      const thirdPromise = create({ body: { sessionId: 'term-pending', cwd: '/repo', mode: 'command', command: 'printf other' } }, conflictingCommand);
      spawnDeferred.resolve();
      await Promise.all([firstPromise, secondPromise, thirdPromise]);

      expect(first.statusCode).toBe(200);
      expect(conflictingMode.statusCode).toBe(400);
      expect(conflictingMode.body).toEqual({ error: 'Terminal session is already being created with a different mode' });
      expect(conflictingCommand.statusCode).toBe(400);
      expect(conflictingCommand.body).toEqual({ error: 'Terminal session is already being created with a different command' });
      expect(harness.processes).toHaveLength(1);
    } finally { await harness.runtime.shutdown(); }
  });

  it('validates purpose payloads and round-trips purpose through create, list, and snapshot without listing command text', async () => {
    const app = createHttpTestApp();
    const server = http.createServer(app);
    const runtime = createRuntime(server, {
      app,
      loadPtyProvider: async () => ({
        backend: 'fake-pty',
        spawn: async () => ({
          pid: 42,
          write() {},
          resize() {},
          kill() {},
          onData() { return { dispose() {} }; },
          onExit() { return { dispose() {} }; },
        }),
      }),
      terminalTerminationGraceMs: 10,
      fs: { promises: { stat: async () => ({ isDirectory: () => true }) } },
      searchPathFor: () => '/bin/sh',
      isExecutable: () => true,
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    const socketUrl = `ws://127.0.0.1:${port}/api/terminal/ws`;
    const sockets = [];

    try {
      for (const [body, error] of [
        [{ cwd: '/repo', purpose: 'terminal' }, 'Invalid terminal purpose'],
        [{ cwd: '/repo', purpose: { type: 'project-action' } }, 'Terminal project action id is required'],
        [{ cwd: '/repo', purpose: { type: 'project-action', actionId: 'build' } }, 'Terminal execution id is required'],
        [{ cwd: '/repo', purpose: { type: 'project-action', actionId: ' ', executionId: 'exec-1' } }, 'Terminal project action id is required'],
        [{ cwd: '/repo', purpose: { type: 'project-action', actionId: 'build', executionId: ' ' } }, 'Terminal execution id is required'],
      ]) {
        const response = await fetch(`${base}/api/terminal/create`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error });
      }

      const created = await fetch(`${base}/api/terminal/create`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sessionId: 'action-tab',
          cwd: '/repo',
          mode: 'command',
          command: 'printf ready',
          purpose: { type: 'project-action', actionId: 'build', executionId: 'exec-1' },
        }),
      });
      expect(created.status).toBe(200);
      expect(await created.json()).toEqual({
        sessionId: 'action-tab',
        cols: 80,
        rows: 24,
        status: 'running',
        mode: 'command',
        purpose: { type: 'project-action', actionId: 'build', executionId: 'exec-1' },
      });

      const listed = await fetch(`${base}/api/terminal/sessions?cwd=%2Frepo`);
      expect(listed.status).toBe(200);
      expect(await listed.json()).toEqual({
        sessions: [{
          sessionId: 'action-tab',
          cwd: '/repo',
          status: 'running',
          createdAt: expect.any(Number),
          mode: 'command',
          purpose: { type: 'project-action', actionId: 'build', executionId: 'exec-1' },
        }],
      });

      const socket = await openTerminalSocket(socketUrl);
      sockets.push(socket.socket);
      socket.socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'action-tab' }));
      expect(await socket.next('snapshot', 'action-tab')).toMatchObject({
        s: 'action-tab',
        status: 'running',
        mode: 'command',
        purpose: { type: 'project-action', actionId: 'build', executionId: 'exec-1' },
      });
    } finally {
      for (const socket of sockets) socket.terminate();
      await runtime.shutdown();
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  }, 15_000);

  it('deduplicates running project actions by resolved cwd and action id across session ids and clients', async () => {
    const harness = createHarness();
    try {
      const create = harness.routes.post.get('/api/terminal/create');
      const first = createResponse();
      await create({
        body: {
          sessionId: 'action-a',
          cwd: '/repo/./nested/..',
          mode: 'command',
          command: 'npm run build',
          purpose: { type: 'project-action', actionId: 'build', executionId: 'exec-1' },
        },
      }, first);
      expect(first.statusCode).toBe(200);

      const adopted = createResponse();
      await create({
        body: {
          sessionId: 'action-b',
          cwd: '/repo',
          mode: 'command',
          command: 'npm run build --watch',
          purpose: { type: 'project-action', actionId: 'build', executionId: 'exec-2' },
        },
      }, adopted);

      expect(adopted.statusCode).toBe(200);
      expect(adopted.body).toEqual({
        sessionId: 'action-a',
        cols: 80,
        rows: 24,
        status: 'running',
        mode: 'command',
        purpose: { type: 'project-action', actionId: 'build', executionId: 'exec-1' },
      });
      expect(harness.processes).toHaveLength(1);
    } finally { await harness.runtime.shutdown(); }
  });

  it('rejects purpose mismatches when the same session id is reused for a different action', async () => {
    const harness = createHarness();
    try {
      const create = harness.routes.post.get('/api/terminal/create');
      await create({
        body: {
          sessionId: 'action-tab',
          cwd: '/repo',
          mode: 'command',
          command: 'npm run build',
          purpose: { type: 'project-action', actionId: 'build', executionId: 'exec-1' },
        },
      }, createResponse());

      const mismatch = createResponse();
      await create({
        body: {
          sessionId: 'action-tab',
          cwd: '/repo',
          mode: 'command',
          command: 'npm run test',
          purpose: { type: 'project-action', actionId: 'test', executionId: 'exec-2' },
        },
      }, mismatch);

      expect(mismatch.statusCode).toBe(400);
      expect(mismatch.body).toEqual({ error: 'Terminal session is already running with a different purpose' });
    } finally { await harness.runtime.shutdown(); }
  });

  it('keeps an immediately exited command session attachable once listeners are registered', async () => {
    const app = createHttpTestApp();
    const server = http.createServer(app);
    const runtime = createRuntime(server, {
      app,
      loadPtyProvider: async () => ({
        backend: 'fake-pty',
        spawn: async () => {
          const dataHandlers = new Set();
          const exitHandlers = new Set();
          return {
            pid: 404,
            write() {},
            resize() {},
            kill() {},
            onData(handler) { dataHandlers.add(handler); return { dispose: () => dataHandlers.delete(handler) }; },
            onExit(handler) {
              exitHandlers.add(handler);
              queueMicrotask(() => {
                for (const registered of exitHandlers) registered({ exitCode: 0, signal: 0 });
              });
              return { dispose: () => exitHandlers.delete(handler) };
            },
          };
        },
      }),
      terminalTerminationGraceMs: 10,
      fs: { promises: { stat: async () => ({ isDirectory: () => true }) } },
      searchPathFor: () => '/bin/sh',
      isExecutable: () => true,
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    const socketUrl = `ws://127.0.0.1:${port}/api/terminal/ws`;
    const sockets = [];

    try {
      const created = await fetch(`${base}/api/terminal/create`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sessionId: 'fast-exit',
          cwd: '/repo',
          mode: 'command',
          command: 'true',
          purpose: { type: 'project-action', actionId: 'build', executionId: 'exec-fast' },
        }),
      });
      expect(created.status).toBe(200);
      await new Promise((resolve) => setTimeout(resolve, 0));

      const socket = await openTerminalSocket(socketUrl);
      sockets.push(socket.socket);
      socket.socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'fast-exit' }));
      expect(await socket.next('snapshot', 'fast-exit')).toMatchObject({
        s: 'fast-exit',
        status: 'exited',
        exitCode: 0,
        purpose: { type: 'project-action', actionId: 'build', executionId: 'exec-fast' },
      });
    } finally {
      for (const socket of sockets) socket.terminate();
      await runtime.shutdown();
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  }, 15_000);

  it('tombstones a pending create when delete arrives first and kills the eventual pty', async () => {
    const spawnDeferred = deferred();
    const harness = createHarness({ spawnDeferred });
    try {
      const create = harness.routes.post.get('/api/terminal/create');
      const close = harness.routes.delete.get('/api/terminal/:sessionId');
      const created = createResponse();
      const closed = createResponse();

      const createPromise = create({
        body: {
          sessionId: 'pending-action',
          cwd: '/repo',
          mode: 'command',
          command: 'npm run build',
          purpose: { type: 'project-action', actionId: 'build', executionId: 'exec-pending' },
        },
      }, created);
      await Promise.resolve();

      const closePromise = close({ params: { sessionId: 'pending-action' } }, closed);
      spawnDeferred.resolve();
      await Promise.all([createPromise, closePromise]);

      expect(closed.statusCode).toBe(200);
      expect(closed.body).toEqual({ success: true });
      expect(created.statusCode).toBe(400);
      expect(created.body).toEqual({ error: 'Terminal session was closed during creation' });

      const listed = createResponse();
      harness.routes.get.get('/api/terminal/sessions')({ query: {} }, listed);
      expect(listed.body).toEqual({ sessions: [] });
      expect(harness.processes).toHaveLength(1);
      expect(harness.processes[0].killed).toBe(true);
    } finally { await harness.runtime.shutdown(); }
  });

  it('rejects restart for command-mode sessions', async () => {
    const harness = createHarness();
    try {
      await harness.routes.post.get('/api/terminal/create')({
        body: {
          sessionId: 'action-tab',
          cwd: '/repo',
          mode: 'command',
          command: 'npm run build',
          purpose: { type: 'project-action', actionId: 'build', executionId: 'exec-1' },
        },
      }, createResponse());

      const restarted = createResponse();
      await harness.routes.post.get('/api/terminal/:sessionId/restart')({ params: { sessionId: 'action-tab' }, body: {} }, restarted);

      expect(restarted.statusCode).toBe(400);
      expect(restarted.body).toEqual({ error: 'Command-mode terminal sessions cannot be restarted' });
      expect(harness.processes).toHaveLength(1);
      expect(harness.processes[0].killed).toBe(false);
    } finally { await harness.runtime.shutdown(); }
  });

  it('lists every terminal and filters the accessor by resolved working directory', async () => {
    const harness = createHarness();
    try {
      const create = harness.routes.post.get('/api/terminal/create');
      await create({
        body: {
          sessionId: 'term-repo',
          cwd: '/repo',
          mode: 'command',
          command: 'npm run build',
          purpose: { type: 'project-action', actionId: 'build', executionId: 'exec-1' },
        },
      }, createResponse());
      await create({ body: { sessionId: 'term-other', cwd: '/other' } }, createResponse());

      expect(harness.runtime.listTerminals().map((terminal) => terminal.sessionId).sort()).toEqual(['term-other', 'term-repo']);
      expect(harness.runtime.listTerminals({ directory: '/repo' })).toEqual([
        {
          sessionId: 'term-repo',
          cwd: '/repo',
          status: 'running',
          createdAt: expect.any(Number),
          mode: 'command',
          purpose: { type: 'project-action', actionId: 'build', executionId: 'exec-1' },
        },
      ]);
      expect(harness.runtime.listTerminals({ directory: '/repo/./nested/..' })).toHaveLength(1);
      expect(harness.runtime.listTerminals({ directory: '/elsewhere' })).toEqual([]);
      expect(harness.runtime.listTerminals({ directory: '   ' })).toHaveLength(2);

      // The HTTP route is the same list wrapped in `{ sessions }`.
      const routed = createResponse();
      harness.routes.get.get('/api/terminal/sessions')({ query: { cwd: '/repo' } }, routed);
      expect(routed.body).toEqual({ sessions: harness.runtime.listTerminals({ directory: '/repo' }) });
    } finally { await harness.runtime.shutdown(); }
  });

  it('reads a terminal history tail through the runtime accessor', async () => {
    const server = http.createServer();
    const harness = createHarness({ server });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    let client;
    try {
      await harness.routes.post.get('/api/terminal/create')({
        body: {
          sessionId: 'readable',
          cwd: '/repo',
          purpose: { type: 'project-action', actionId: 'build', executionId: 'exec-read' },
        },
      }, createResponse());
      client = await openTerminalSocket(`ws://127.0.0.1:${server.address().port}/api/terminal/ws`);
      client.socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'readable' }));
      await client.next('snapshot');

      const output = 'distinctive read output\r\n';
      harness.processes[0].emitData(output);
      expect(await client.next('output')).toMatchObject({ s: 'readable', d: output });

      const read = harness.runtime.readTerminal('readable');
      expect(read).toEqual({
        sessionId: 'readable',
        cwd: '/repo',
        status: 'running',
        exitCode: null,
        signal: null,
        createdAt: expect.any(Number),
        mode: 'interactive',
        purpose: { type: 'project-action', actionId: 'build', executionId: 'exec-read' },
        text: 'distinctive read output\n',
        truncated: false,
        retainedBytes: Buffer.byteLength(output),
      });
      // A read never writes to the PTY.
      expect(harness.processes[0].writes).toEqual([]);

      // An exited session stays readable from the same retained history.
      harness.processes[0].emitExit(7);
      await client.next('exit');
      expect(harness.runtime.readTerminal('readable')).toMatchObject({ status: 'exited', exitCode: 7, text: 'distinctive read output\n', truncated: false });
    } finally {
      client?.socket.terminate();
      await harness.runtime.shutdown();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('returns a line-aligned truncated tail and null for unknown terminals', async () => {
    const server = http.createServer();
    const harness = createHarness({ server });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    let client;
    try {
      await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'tail', cwd: '/repo' } }, createResponse());
      client = await openTerminalSocket(`ws://127.0.0.1:${server.address().port}/api/terminal/ws`);
      client.socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'tail' }));
      await client.next('snapshot');

      const output = 'alpha\nbravo\ncharlie\n';
      harness.processes[0].emitData(output);
      expect(await client.next('output')).toMatchObject({ s: 'tail', d: output });

      const read = harness.runtime.readTerminal('tail', { maxBytes: 16 });
      expect(read.truncated).toBe(true);
      expect(read.text).toBe('bravo\ncharlie\n');
      expect(read.retainedBytes).toBe(Buffer.byteLength(output));
      expect(harness.runtime.readTerminal('tail', { maxBytes: 14 }).text).toBe('bravo\ncharlie\n');

      expect(harness.runtime.readTerminal('no-such-terminal')).toBeNull();
    } finally {
      client?.socket.terminate();
      await harness.runtime.shutdown();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('reads plain text without VT controls while the panel replay keeps them', async () => {
    const server = http.createServer();
    const harness = createHarness({ server });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    let client;
    try {
      await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'colored', cwd: '/repo' } }, createResponse());
      client = await openTerminalSocket(`ws://127.0.0.1:${server.address().port}/api/terminal/ws`);
      client.socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'colored' }));
      await client.next('snapshot');

      const output = '\u001b]0;build \u2014 repo\u0007\u001b]8;;https://example.test\u001b\\link\u001b]8;;\u001b\\\r\n'
        + '\u001b[1;31merror\u001b[0m: \u001b[32mfailed\u001b[m\r\n'
        + 'progress 10%\r\u001b[Kdone\r\n'
        + '\u001b[?25lmarker-7f3a\u001b[?25h\r\n';
      harness.processes[0].emitData(output);
      expect(await client.next('output')).toMatchObject({ s: 'colored', d: output });

      const read = harness.runtime.readTerminal('colored');
      expect(read.text).toBe('link\nerror: failed\ndone\nmarker-7f3a\n');
      expect(read.text).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/);

      // The cap applies to the plain text: 18 bytes of it hold the last two lines.
      const capped = harness.runtime.readTerminal('colored', { maxBytes: 18 });
      expect(capped).toMatchObject({ text: 'done\nmarker-7f3a\n', truncated: true, retainedBytes: Buffer.byteLength(output) });

      // A newly attached panel still replays the colours and the title.
      const panel = await openTerminalSocket(`ws://127.0.0.1:${server.address().port}/api/terminal/ws`);
      try {
        panel.socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'colored' }));
        const snapshot = await panel.next('snapshot');
        expect(snapshot.history).toContain('\u001b[1;31merror\u001b[0m');
        expect(snapshot.history).toContain('\u001b]0;build \u2014 repo\u0007');
      } finally { panel.socket.terminate(); }
    } finally {
      client?.socket.terminate();
      await harness.runtime.shutdown();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('leaves an attached client stream untouched across a runtime read', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const server = http.createServer();
    const harness = createHarness({ server });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    let socket;
    try {
      await harness.routes.post.get('/api/terminal/create')({ body: { sessionId: 'attached', cwd: '/repo' } }, createResponse());
      socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/api/terminal/ws`);
      const messages = [];
      socket.on('message', (raw) => messages.push(readTerminalWsControlFrame(raw)));
      const hello = once(socket, 'message');
      await once(socket, 'open');
      await hello;
      expect(messages.splice(0)).toEqual([{ t: 'hello', v: 3 }]);

      const snapshot = once(socket, 'message');
      socket.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'attached' }));
      await snapshot;
      expect(messages.splice(0)).toMatchObject([{ t: 'snapshot', s: 'attached' }]);

      const beforeRead = once(socket, 'message');
      harness.processes[0].emitData('before read\r\n');
      await beforeRead;
      expect(messages.splice(0)).toMatchObject([{ t: 'output', s: 'attached', d: 'before read\r\n', q: 1 }]);

      expect(harness.runtime.readTerminal('attached').text).toBe('before read\n');
      // Pong arrives after any frames the read sent on this connection.
      const pong = once(socket, 'pong');
      socket.ping();
      await pong;
      expect(messages).toEqual([]);

      const afterRead = once(socket, 'message');
      harness.processes[0].emitData('after read\r\n');
      await vi.advanceTimersByTimeAsync(12);
      await afterRead;
      expect(messages.splice(0)).toMatchObject([{ t: 'output', s: 'attached', d: 'after read\r\n', q: 2 }]);
    } finally {
      socket?.terminate();
      try {
        await harness.runtime.shutdown();
        await new Promise((resolve) => server.close(resolve));
      } finally { vi.useRealTimers(); }
    }
  });
});
