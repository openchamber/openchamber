import { describe, it, expect, vi, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRemoteClientAuthRuntime } from '../client-auth/remote-clients.js';
import { rememberRequestAccount } from '../client-auth/client-connections.js';
import { createGitRepositoryCredentialRuntime } from '../git/repository-credential-runtime.js';
import { createTunnelAuth } from '../tunnels/tunnel-auth.js';
import { registerAuthAndAccessRoutes, registerCommonRequestMiddleware, registerHttpResponseDiagnostics, registerServerStatusRoutes, registerSettingsUtilityRoutes } from './core-routes.js';
import { registerAgentsOffRoute } from '../client-auth/agents-off-route.js';
import { registerHubExchangeRoute } from '../client-auth/hub-exchange-route.js';
import { createPluginNotificationEmitter, registerNotificationEmitRoutes } from '../notifications/emit-route.js';
import { createServerDiagnosticJournal } from '../diagnostics/server-journal.js';
import { createUiAuth } from '../ui-auth/ui-auth.js';
import { publishDockerHealthTarget } from './docker-health-target.js';

// A client such as a proxy sends the whole URL as the request target; supertest cannot.
const requestAbsoluteForm = async (app, method, path) => {
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address();
    return await new Promise((resolve, reject) => {
      const outgoing = http.request({ host: '127.0.0.1', port, method, path: `http://127.0.0.1:${port}${path}`, agent: false }, (response) => {
        response.resume();
        response.on('end', () => resolve(response.statusCode));
      });
      outgoing.on('error', reject);
      outgoing.end();
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
};

describe('core-routes', () => {
  it('captures the final response status, including missing routes and parser errors, without request data', async () => {
    const journal = createServerDiagnosticJournal();
    const app = express();
    registerHttpResponseDiagnostics(app, journal);
    app.use(express.json({ limit: '16b' }));
    app.get('/api/session/:sessionID', (_req, res) => res.sendStatus(404));
    await request(app).get('/api/session/ses_private?token=secret').expect(404);
    await request(app).post('/api/other').send({ prompt: 'private prompt private prompt' }).expect(413);
    const details = journal.snapshot().events.map((event) => event.detail);
    expect(details).toEqual([
      'method=GET route=/api/session/:sessionID stage=downstream_response http=404',
      'method=POST route=/api/other stage=downstream_response http=413',
    ]);
    expect(JSON.stringify(journal.snapshot())).not.toMatch(/ses_private|token|secret|prompt/);
  });

  it('does not report an aborted response as a completed HTTP status', async () => {
    const journal = createServerDiagnosticJournal();
    const app = express();
    registerHttpResponseDiagnostics(app, journal);
    app.get('/api/aborted', (_req, res) => res.destroy());
    await expect(request(app).get('/api/aborted')).rejects.toThrow();
    expect(journal.snapshot().events).toEqual([]);
  });

  it('retains the configuration reload error path for null and undefined rejections', async () => {
    for (const rejection of [null, undefined]) {
      const app = express();
      registerSettingsUtilityRoutes(app, {
        refreshOpenCodeAfterConfigChange: async () => { throw rejection; },
      });
      app.use((error, _req, res, _next) => {
        res.json({ status: res.statusCode, error: error.message, type: error.name });
      });
      const response = await request(app).post('/api/config/reload').expect(500);
      expect(response.body).toEqual({
        status: 500,
        error: `Cannot read properties of ${rejection} (reading 'message')`,
        type: 'TypeError',
      });
    }
  });

  it('requires authentication for local file diagnostics', async () => {
    const app = express();
    const requireAuth = vi.fn((_req, res) => res.status(401).json({ error: 'Unauthorized' }));
    registerServerStatusRoutes(app, {
      getHealthSnapshot: () => ({}),
      gracefulShutdown: vi.fn(),
      uiAuthController: { requireAuth },
    });
    await request(app).get('/api/diagnostics/local-files').expect(401);
    expect(requireAuth).toHaveBeenCalledTimes(1);
  });

  it('rejects tunneled diagnostics even when the proxy connects through loopback', async () => {
    const app = express();
    const requireAuth = vi.fn((_req, _res, next) => next());
    registerServerStatusRoutes(app, {
      getHealthSnapshot: () => ({}),
      gracefulShutdown: vi.fn(),
      tunnelAuthController: { classifyRequestScope: () => 'tunnel' },
      uiAuthController: { requireAuth },
    });
    await request(app).get('/api/diagnostics/local-files').expect(403);
    expect(requireAuth).not.toHaveBeenCalled();
  });

  it('rejects diagnostics forwarded by the private relay over loopback', async () => {
    const app = express();
    const requireAuth = vi.fn((_req, _res, next) => next());
    registerServerStatusRoutes(app, {
      getHealthSnapshot: () => ({}),
      gracefulShutdown: vi.fn(),
      tunnelAuthController: { classifyRequestScope: () => 'local' },
      uiAuthController: { requireAuth },
    });
    await request(app).get('/api/diagnostics/local-files').set('x-openchamber-relay-connection', 'conn-1').expect(403);
    expect(requireAuth).not.toHaveBeenCalled();
  });

  it('serves the OpenCode load under the same local-only gate', async () => {
    const app = express();
    const readOpenCodeLoad = vi.fn(async () => ({ locations: 2, processes: null }));
    registerServerStatusRoutes(app, {
      getHealthSnapshot: () => ({}),
      gracefulShutdown: vi.fn(),
      tunnelAuthController: { classifyRequestScope: () => 'local' },
      uiAuthController: { requireAuth: (_req, _res, next) => next() },
      readOpenCodeLoad,
    });
    await request(app).get('/api/diagnostics/opencode-load').set('x-openchamber-relay-connection', 'conn-1').expect(403);
    expect(readOpenCodeLoad).not.toHaveBeenCalled();
    const response = await request(app).get('/api/diagnostics/opencode-load').expect(200);
    expect(response.body).toEqual({ locations: 2, processes: null });
  });

  it('answers /health with machine details only to a direct loopback caller', async () => {
    const createApp = (remoteAddress) => {
      const app = express();
      if (remoteAddress) {
        app.use((req, _res, next) => {
          Object.defineProperty(req.socket, 'remoteAddress', { configurable: true, value: remoteAddress });
          next();
        });
      }
      registerServerStatusRoutes(app, {
        process,
        openchamberVersion: '1.2.3',
        runtimeName: 'web',
        getHealthSnapshot: () => ({ openCodeRunning: true, isOpenCodeReady: true, opencodeBinaryResolved: '/usr/bin/opencode' }),
        getServerId: async () => 'srv-1',
        gracefulShutdown: vi.fn(),
        tunnelAuthController: createTunnelAuth(),
        uiAuthController: { requireAuth: (_req, _res, next) => next() },
      });
      return app;
    };

    const direct = await request(createApp()).get('/health').expect(200);
    expect(direct.body).toMatchObject({ serverId: 'srv-1', openCodeRunning: true, opencodeBinaryResolved: '/usr/bin/opencode' });

    const lan = await request(createApp('192.168.1.20')).get('/health').expect(200);
    const proxied = await request(createApp()).get('/health')
      .set('Host', 'chamber.example.com')
      .set('X-Real-IP', '203.0.113.7')
      .set('X-Forwarded-For', '203.0.113.7')
      .set('X-Forwarded-Proto', 'https')
      .set('X-Forwarded-Host', 'chamber.example.com')
      .expect(200);
    const relayed = await request(createApp()).get('/health').set('x-openchamber-relay-connection', 'conn-1').expect(200);
    for (const response of [lan, proxied, relayed]) {
      expect(response.body).toMatchObject({ status: 'ok', serverId: 'srv-1', openCodeRunning: true, isOpenCodeReady: true });
      expect(response.body).not.toHaveProperty('opencodeBinaryResolved');
    }

    await request(createApp()).get('/api/diagnostics/opencode-load').set('X-Forwarded-For', '127.0.0.1').expect(403);
  });

  it('marks conversation-only rewind pending during startup/restart and advertises it only once OpenCode is ready', async () => {
    let snapshot = { openCodeRunning: false, opencodeBinarySource: null, opencodeLaunchWrapperType: null };
    let upstreamSupport = false;
    const app = express();
    registerServerStatusRoutes(app, {
      process,
      openchamberVersion: '1.2.3',
      runtimeName: 'web',
      getHealthSnapshot: () => snapshot,
      readConversationRewindSupport: async () => upstreamSupport,
      gracefulShutdown: vi.fn(),
    });

    const starting = await request(app).get('/api/version').expect(200);
    expect(starting.body.compatibility.capabilities).toContain('api.runtime-url.v1');
    expect(starting.body.compatibility.capabilities).not.toContain('api.session-revert-conversation-only.v1');
    expect(starting.body.compatibility.pendingCapabilities).toEqual(['api.session-revert-conversation-only.v1']);

    snapshot = { openCodeRunning: true, opencodeBinarySource: 'external', opencodeLaunchWrapperType: null };
    const stock = await request(app).get('/api/version').expect(200);
    expect(stock.body.compatibility.capabilities).not.toContain('api.session-revert-conversation-only.v1');
    expect(stock.body.compatibility.pendingCapabilities).toEqual([]);

    upstreamSupport = true;
    const capable = await request(app).get('/api/version').expect(200);
    expect(capable.body.compatibility.capabilities).toContain('api.session-revert-conversation-only.v1');

    snapshot = { openCodeRunning: true, opencodeBinarySource: 'bundled', opencodeLaunchWrapperType: 'bundled-server' };
    const extended = await request(app).get('/api/version').expect(200);
    expect(extended.body.compatibility.capabilities).toContain('api.session-revert-conversation-only.v1');
    expect(extended.body.compatibility.pendingCapabilities).toEqual([]);
    const health = await request(app).get('/health').expect(200);
    expect(health.body.compatibility.capabilities).toContain('api.session-revert-conversation-only.v1');
    expect(health.body.compatibility.pendingCapabilities).toEqual([]);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('should call gracefulShutdown with exitProcess: true on /api/system/shutdown', async () => {
    const app = express();
    let shutdownOpts = null;
    const dependencies = {
      gracefulShutdown: vi.fn(async (opts) => {
        shutdownOpts = opts;
      }),
      getHealthSnapshot: () => ({ status: 'ok' }),
      openchamberVersion: '1.0.0',
      runtimeName: 'test',
    };

    registerServerStatusRoutes(app, dependencies);

    await request(app).post('/api/system/shutdown');

    expect(dependencies.gracefulShutdown).toHaveBeenCalled();
    expect(shutdownOpts).toEqual({ exitProcess: true });
  });

  it('lets the agent credential helper past the UI session guard, and nothing else', async () => {
    const app = express();
    const requireAuth = vi.fn((_req, res) => res.status(401).json({ error: 'Unauthorized' }));
    registerAuthAndAccessRoutes(app, {
      express,
      tunnelAuthController: {
        classifyRequestScope: () => 'local',
        requireTunnelSession: vi.fn(),
        getTunnelSessionFromRequest: vi.fn(),
        clearTunnelSessionCookie: vi.fn(),
        exchangeBootstrapToken: vi.fn(),
      },
      uiAuthController: {
        requireAuth,
        handleSessionStatus: vi.fn(), handleSessionCreate: vi.fn(), handlePasskeyStatus: vi.fn(),
        handlePasskeyAuthenticationOptions: vi.fn(), handlePasskeyAuthenticationVerify: vi.fn(),
        handlePasskeyRegistrationOptions: vi.fn(), handlePasskeyRegistrationVerify: vi.fn(),
        handlePasskeyList: vi.fn(), handlePasskeyRevoke: vi.fn(), handleResetAuth: vi.fn(),
      },
      readSettingsFromDiskMigrated: vi.fn(async () => ({})),
      normalizeTunnelSessionTtlMs: vi.fn(),
    });
    // Registered after the guard, exactly as the git feature routes are.
    createGitRepositoryCredentialRuntime({
      readBinding: vi.fn(), credentialResolver: { resolve: vi.fn() },
      dataDir: '/unused', fsPromises: fs, getActivePort: () => null,
    }).registerRoutes(app);
    app.post('/api/git/identities', (_req, res) => res.json({ reached: true }));

    // Git's helper has no UI session and cannot get one; its own bearer secret
    // and same-machine check are what protect it, so the 403 is the helper's own refusal.
    await request(app).post('/api/git/repository-credential').send({}).expect(403);
    expect(requireAuth).not.toHaveBeenCalled();

    await request(app).post('/api/git/identities').send({}).expect(401);
    expect(requireAuth).toHaveBeenCalledTimes(1);

    // The exemption is for the exact URL the helper calls; other forms Express
    // would route to the same handler still need a session.
    const noncanonical = [
      '/API/git/repository-credential',
      '/api/git/Repository-Credential',
      '/api/git/repository-credential/',
      '/api/git/repository-credential/extra',
    ];
    for (const path of noncanonical) {
      await request(app).post(path).send({}).expect(401);
    }
    expect(await requestAbsoluteForm(app, 'POST', '/api/git/repository-credential')).toBe(401);
    expect(requireAuth).toHaveBeenCalledTimes(noncanonical.length + 2);
  });

  it('authenticates a notification emit once when both the /api gate and the route gate run', async () => {
    const app = express();
    // A paired client's bearer token: each check reads the credential store again,
    // and here the second read fails.
    let reads = 0;
    const requireAuth = vi.fn((req, res, next) => {
      reads += 1;
      if (reads === 1 && req.headers.authorization === 'Bearer client-token') return next();
      return res.status(401).json({ error: 'Unauthorized' });
    });
    const delivered = [];
    const emitRoutes = registerNotificationEmitRoutes(app, {
      express,
      isAgentToolRequestAuthorized: () => false,
      emitter: createPluginNotificationEmitter({
        readSettingsFromDiskMigrated: async () => ({ nativeNotificationsEnabled: true }),
        emitDesktopNotification: () => false,
        broadcastUiNotification: (payload) => delivered.push(payload),
        pushPluginNotification: async () => {},
        now: () => 0,
      }),
    });
    // Production order, as bootstrap-runtime registers them.
    emitRoutes.registerPluginRoute();
    const { requireApiAuth } = registerAuthAndAccessRoutes(app, {
      express,
      tunnelAuthController: {
        classifyRequestScope: () => 'local',
        requireTunnelSession: vi.fn(),
        getTunnelSessionFromRequest: vi.fn(),
        clearTunnelSessionCookie: vi.fn(),
        exchangeBootstrapToken: vi.fn(),
      },
      uiAuthController: {
        requireAuth,
        handleSessionStatus: vi.fn(), handleSessionCreate: vi.fn(), handlePasskeyStatus: vi.fn(),
        handlePasskeyAuthenticationOptions: vi.fn(), handlePasskeyAuthenticationVerify: vi.fn(),
        handlePasskeyRegistrationOptions: vi.fn(), handlePasskeyRegistrationVerify: vi.fn(),
        handlePasskeyList: vi.fn(), handlePasskeyRevoke: vi.fn(), handleResetAuth: vi.fn(),
      },
      readSettingsFromDiskMigrated: vi.fn(async () => ({})),
      normalizeTunnelSessionTtlMs: vi.fn(),
    });
    emitRoutes.registerApiRoute(requireApiAuth);

    await request(app)
      .post('/api/notifications/emit')
      .set('Authorization', 'Bearer client-token')
      .send({ title: 'Build done' })
      .expect(200, { delivered: true });
    expect(requireAuth).toHaveBeenCalledTimes(1);
    expect(delivered.map((payload) => payload.title)).toEqual(['Build done']);

    // The /api mount defers this POST to the route, and the route's gate still refuses.
    await request(app).post('/api/notifications/emit').send({ title: 'Anonymous' }).expect(401);
    expect(delivered.map((payload) => payload.title)).toEqual(['Build done']);
  });

  it('should require UI auth before /api/system/shutdown when auth is configured', async () => {
    const app = express();
    const dependencies = {
      gracefulShutdown: vi.fn(async () => {}),
      getHealthSnapshot: () => ({ status: 'ok' }),
      openchamberVersion: '1.0.0',
      runtimeName: 'test',
      tunnelAuthController: {
        classifyRequestScope: () => 'local',
        requireTunnelSession: vi.fn(),
      },
      uiAuthController: {
        requireAuth: vi.fn((_req, res) => res.status(401).json({ error: 'Unauthorized' })),
      },
    };

    registerServerStatusRoutes(app, dependencies);

    await request(app)
      .post('/api/system/shutdown')
      .expect(401, { error: 'Unauthorized' });

    expect(dependencies.uiAuthController.requireAuth).toHaveBeenCalledTimes(1);
    expect(dependencies.gracefulShutdown).not.toHaveBeenCalled();
  });

  it('should allow authenticated /api/system/shutdown requests', async () => {
    const app = express();
    const dependencies = {
      gracefulShutdown: vi.fn(async () => {}),
      getHealthSnapshot: () => ({ status: 'ok' }),
      openchamberVersion: '1.0.0',
      runtimeName: 'test',
      tunnelAuthController: {
        classifyRequestScope: () => 'local',
        requireTunnelSession: vi.fn(),
      },
      uiAuthController: {
        requireAuth: vi.fn((_req, _res, next) => next()),
      },
    };

    registerServerStatusRoutes(app, dependencies);

    await request(app)
      .post('/api/system/shutdown')
      .expect(200, { ok: true });

    expect(dependencies.uiAuthController.requireAuth).toHaveBeenCalledTimes(1);
    expect(dependencies.gracefulShutdown).toHaveBeenCalledWith({ exitProcess: true });
  });

  it('should require tunnel auth for tunneled /api/system/shutdown requests', async () => {
    const app = express();
    const dependencies = {
      gracefulShutdown: vi.fn(async () => {}),
      getHealthSnapshot: () => ({ status: 'ok' }),
      openchamberVersion: '1.0.0',
      runtimeName: 'test',
      tunnelAuthController: {
        classifyRequestScope: () => 'tunnel',
        requireTunnelSession: vi.fn((_req, res) => res.status(401).json({ error: 'Tunnel auth required' })),
      },
      uiAuthController: {
        requireAuth: vi.fn((_req, _res, next) => next()),
      },
    };

    registerServerStatusRoutes(app, dependencies);

    await request(app)
      .post('/api/system/shutdown')
      .expect(401, { error: 'Tunnel auth required' });

    expect(dependencies.tunnelAuthController.requireTunnelSession).toHaveBeenCalledTimes(1);
    expect(dependencies.uiAuthController.requireAuth).not.toHaveBeenCalled();
    expect(dependencies.gracefulShutdown).not.toHaveBeenCalled();
  });

  it('rejects browser writes before parsing forms or JSON, even with a cookie', async () => {
    const app = express();
    registerCommonRequestMiddleware(app, { express });
    app.use((_req, res) => res.sendStatus(204));
    for (const route of ['/api/terminal/create', '/api/fs/exec', '/auth/session', '/api/system/shutdown']) {
      await request(app).post(route).set('Origin', 'null').type('form').send('a=1').expect(403);
    }
    await request(app).post('/api/fs/exec').set('Origin', 'https://evil.example')
      .set('Cookie', 'oc_ui_session=present').type('json').send('{').expect(403);
    await request(app).post('/api/terminal/create').set('Sec-Fetch-Site', 'cross-site').expect(403);
    await request(app).patch('/api/config/settings').set('Host', 'app.example:3000')
      .set('Origin', 'https://app.example:4000').expect(403);
    await request(app).delete('/auth/session').set('Origin', 'null').expect(403);
  });

  it('accepts same-origin, native and CLI writes and leaves inbound hooks to signature verification', async () => {
    const app = express();
    registerCommonRequestMiddleware(app, { express });
    app.use((_req, res) => res.sendStatus(204));
    await request(app).post('/api/fs/exec').expect(204);
    await request(app).post('/auth/session').set('Host', 'localhost:3000').set('Origin', 'http://localhost:3000').expect(204);
    for (const origin of ['openchamber-ui://app', 'capacitor://localhost', 'http://localhost', 'https://localhost']) {
      await request(app).post('/auth/session').set('Origin', origin).set('Sec-Fetch-Site', 'cross-site').expect(204);
    }
    const hook = `/api/hooks/${'a'.repeat(22)}`;
    await request(app).post(hook).set('Sec-Fetch-Site', 'cross-site').expect(204);
    await request(app).post(`${hook}/extra`).set('Sec-Fetch-Site', 'cross-site').expect(403);
  });

  it('accepts writes from the built-in browser preview only on a development server', async () => {
    const post = (origin, devFlags) => {
      vi.stubEnv('OPENCHAMBER_ALLOW_DEV_ORIGINS', '');
      vi.stubEnv('OPENCHAMBER_ELECTRON_DEV', '');
      for (const flag of devFlags) vi.stubEnv(flag, '1');
      const app = express();
      registerCommonRequestMiddleware(app, { express });
      app.use((_req, res) => res.sendStatus(204));
      return request(app).post('/api/terminal/create').set('Host', 'localhost:3000').set('Origin', origin);
    };
    const preview = 'http://openchamber-preview.localhost:42889';
    try {
      for (const flag of ['OPENCHAMBER_ALLOW_DEV_ORIGINS', 'OPENCHAMBER_ELECTRON_DEV']) {
        await post(preview, [flag]).expect(204);
        await post('http://app.localhost:42889', [flag]).expect(403);
      }
      await post(preview, []).expect(403);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('requires a verified bearer for untrusted browser writes', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-origin-'));
    try {
      const clients = createRemoteClientAuthRuntime({ fsPromises: fs, path, crypto, storePath: path.join(dir, 'clients.json') });
      const { token } = await clients.createClient({ label: 'Origin test' });
      const app = express();
      registerCommonRequestMiddleware(app, { express, authenticateBearerToken: clients.authenticateBearerToken });
      app.use((_req, res) => res.sendStatus(204));
      const post = (origin, bearer) => request(app).post('/api/terminal/create').set('Origin', origin)
        .set('Sec-Fetch-Site', 'cross-site').set('Authorization', `Bearer ${bearer}`);
      await post('null', token).expect(204);
      await post('https://other.example', token).expect(204);
      await post('null', `${token}x`).expect(403);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('should parse JSON bodies for snippet config routes', async () => {
    const app = express();
    registerCommonRequestMiddleware(app, { express });
    app.post('/api/config/snippets/example', (req, res) => {
      res.json({ body: req.body });
    });

    const response = await request(app)
      .post('/api/config/snippets/example')
      .send({ content: 'Snippet body' })
      .expect(200);

    expect(response.body).toEqual({ body: { content: 'Snippet body' } });
  });

  it('leaves the body of a request alone when told to, for both parsers', async () => {
    const app = express();
    registerCommonRequestMiddleware(app, { express, skipBodyParsing: (req) => req.path.startsWith('/api/spaces/') });
    const raw = (req, res) => {
      // A body a parser read is complete already, and its stream ends no second time.
      if (req.complete) {
        res.json({ body: req.body ?? null, raw: '' });
        return;
      }
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => res.json({ body: req.body ?? null, raw: Buffer.concat(chunks).toString('utf8') }));
    };
    app.post('/api/spaces/abc/form', raw);
    app.post('/api/spaces/abc/config/snippets/x', raw);
    app.post('/api/other/form', raw);

    const kept = await request(app).post('/api/spaces/abc/form').type('form').send('a=1&b=2').expect(200);
    expect(kept.body).toEqual({ body: null, raw: 'a=1&b=2' });
    const keptJson = await request(app).post('/api/spaces/abc/config/snippets/x').send({ content: 'x' }).expect(200);
    expect(keptJson.body).toEqual({ body: null, raw: '{"content":"x"}' });
    // Elsewhere the parsers still run, and a parsed body leaves nothing to read.
    const parsed = await request(app).post('/api/other/form').type('form').send('a=1&b=2').expect(200);
    expect(parsed.body).toEqual({ body: { a: '1', b: '2' }, raw: '' });
  });

  it('should parse JSON bodies for the web search config route', async () => {
    const app = express();
    registerCommonRequestMiddleware(app, { express });
    app.put('/api/config/websearch', (req, res) => {
      res.json({ body: req.body });
    });

    const response = await request(app)
      .put('/api/config/websearch')
      .send({ selection: 'random' })
      .expect(200);

    expect(response.body).toEqual({ body: { selection: 'random' } });
  });

  it('should parse JSON bodies for custom provider upsert routes', async () => {
    const app = express();
    registerCommonRequestMiddleware(app, { express });
    app.put('/api/provider', (req, res) => {
      res.json({ body: req.body });
    });

    const response = await request(app)
      .put('/api/provider')
      .send({
        providerID: 'campus-llm',
        config: {
          name: 'Campus LLM',
          options: { baseURL: 'https://llm.example.edu/v1' },
          models: { fast: { name: 'Fast' } },
        },
      })
      .expect(200);

    expect(response.body).toEqual({
      body: {
        providerID: 'campus-llm',
        config: {
          name: 'Campus LLM',
          options: { baseURL: 'https://llm.example.edu/v1' },
          models: { fast: { name: 'Fast' } },
        },
      },
    });
  });

  it('should require API auth before probing loopback preview URLs', async () => {
    const app = express();
    const originalFetch = globalThis.fetch;
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock;

    registerAuthAndAccessRoutes(app, {
      express,
      tunnelAuthController: {
        classifyRequestScope: () => 'local',
        requireTunnelSession: vi.fn(),
        getTunnelSessionFromRequest: vi.fn(),
        clearTunnelSessionCookie: vi.fn(),
        exchangeBootstrapToken: vi.fn(),
      },
      uiAuthController: {
        requireAuth: (_req, res) => res.status(401).json({ error: 'Unauthorized' }),
        handleSessionStatus: vi.fn(),
        handleSessionCreate: vi.fn(),
        handlePasskeyStatus: vi.fn(),
        handlePasskeyAuthenticationOptions: vi.fn(),
        handlePasskeyAuthenticationVerify: vi.fn(),
        handlePasskeyRegistrationOptions: vi.fn(),
        handlePasskeyRegistrationVerify: vi.fn(),
        handlePasskeyList: vi.fn(),
        handlePasskeyRevoke: vi.fn(),
        handleResetAuth: vi.fn(),
      },
      readSettingsFromDiskMigrated: vi.fn(async () => ({})),
      normalizeTunnelSessionTtlMs: vi.fn(),
    });

    try {
      await request(app)
        .post('/api/system/probe-url')
        .send({ url: 'http://127.0.0.1:5173/' })
        .expect(401);

      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('lets only GET html-preview, extension-frame file reads and OAuth callbacks past API auth; the owning route checks the grant or state', async () => {
    const app = express();
    const requireAuth = vi.fn((_req, res) => res.status(401).json({ error: 'Unauthorized' }));
    registerAuthAndAccessRoutes(app, {
      express,
      tunnelAuthController: {
        classifyRequestScope: () => 'local',
        requireTunnelSession: vi.fn(),
        getTunnelSessionFromRequest: vi.fn(),
        clearTunnelSessionCookie: vi.fn(),
        exchangeBootstrapToken: vi.fn(),
      },
      uiAuthController: {
        requireAuth,
        handleSessionStatus: vi.fn(),
        handleSessionCreate: vi.fn(),
        handlePasskeyStatus: vi.fn(),
        handlePasskeyAuthenticationOptions: vi.fn(),
        handlePasskeyAuthenticationVerify: vi.fn(),
        handlePasskeyRegistrationOptions: vi.fn(),
        handlePasskeyRegistrationVerify: vi.fn(),
        handlePasskeyList: vi.fn(),
        handlePasskeyRevoke: vi.fn(),
        handleResetAuth: vi.fn(),
      },
      readSettingsFromDiskMigrated: vi.fn(async () => ({})),
      normalizeTunnelSessionTtlMs: vi.fn(),
    });
    app.get(/^\/api\/fs\/preview\/([^/]+)\/(.+)$/, (_req, res) => res.json({ reached: true }));
    app.post('/api/fs/preview', (_req, res) => res.json({ reached: true }));
    app.get('/api/fs/read', (_req, res) => res.json({ reached: true }));
    app.get('/api/guest-files/:grant/{*filePath}', (_req, res) => res.json({ reached: true }));
    app.post(/^\/api\/guest-files\/.+$/, (_req, res) => res.json({ reached: true }));
    app.post('/api/guests/panel/frame-grant', (_req, res) => res.json({ reached: true }));
    app.get('/api/mcp/oauth/:name/callback', (_req, res) => res.json({ reached: true }));
    app.get('/api/guests/:id/oauth/callback', (_req, res) => res.json({ reached: true }));
    app.get('/api/tracker/:provider/oauth/callback', (_req, res) => res.json({ reached: true }));

    await request(app).get('/api/fs/preview/grant-1/repo/index.html').expect(200, { reached: true });
    await request(app).post('/api/fs/preview').send({ path: '/repo/index.html' }).expect(401);
    await request(app).get('/api/fs/preview/grant-1').expect(401);
    await request(app).get('/api/fs/read?path=/repo/index.html').expect(401);
    // An extension frame reads its package by the grant in its path, and nothing more.
    await request(app).get('/api/guest-files/grant-1/index.html').expect(200, { reached: true });
    await request(app).get('/api/guest-files/grant-1').expect(401);
    await request(app).post('/api/guest-files/grant-1/index.html').expect(401);
    await request(app).post('/api/guests/panel/frame-grant').expect(401);
    // An MCP sign-in callback arrives without a UI session, and only the exact
    // GET shape is let through.
    await request(app).get('/api/mcp/oauth/docs/callback?code=1&state=2').expect(200, { reached: true });
    await request(app).get('/api/mcp/oauth/Docs/callback?code=1&state=2').expect(401);
    await request(app).get('/api/mcp/oauth/docs/callback/extra').expect(401);
    await request(app).post('/api/mcp/oauth/docs/callback').expect(401);
    expect(requireAuth).toHaveBeenCalledTimes(9);

    const eligible = [
      '/fs/preview/grant-1/repo/index.html',
      '/guest-files/grant-1/index.html',
      '/mcp/oauth/docs/callback',
      '/guests/panel/oauth/callback',
      '/tracker/ext-panel/oauth/callback',
    ];
    for (const path of eligible) {
      await request(app).get(`/api${path}`).expect(200, { reached: true });
      // The preview route is a case-sensitive pattern, so its mixed-case form passes the gate and finds no route.
      await request(app).get(`/API${path}`).expect(path.startsWith('/fs/preview/') ? 404 : 200);
      expect(await requestAbsoluteForm(app, 'GET', `/api${path}?code=1`), path).toBe(200);
    }
    expect(requireAuth).toHaveBeenCalledTimes(9);

    const nearMisses = [
      ...eligible.map((path) => `/api/api${path}`),
      ...eligible.map((path) => `/api/${path}`),
      '/api/guests/panel/oauth/callback/extra',
      '/api/guests/Panel/oauth/callback',
      '/api/tracker/panel/oauth/callback',
      '/api/tracker/ext-panel/oauth/callback/extra',
      '/API/mcp/oauth/Docs/callback',
      '/API/fs/preview/grant-1',
      '/API/guest-files/grant-1',
    ];
    for (const path of nearMisses) {
      expect((await request(app).get(path)).status, path).toBe(401);
    }
    expect(await requestAbsoluteForm(app, 'GET', '/api/guest-files/grant-1')).toBe(401);
    for (const path of eligible) {
      await request(app).post(`/API${path}`).expect(401);
    }
  });

  it('should probe loopback preview URLs and return ok: true for status codes 200-599', async () => {
    const app = express();
    const originalFetch = globalThis.fetch;
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock;

    registerAuthAndAccessRoutes(app, {
      express,
      tunnelAuthController: {
        classifyRequestScope: () => 'local',
        requireTunnelSession: vi.fn(),
        getTunnelSessionFromRequest: vi.fn(),
        clearTunnelSessionCookie: vi.fn(),
        exchangeBootstrapToken: vi.fn(),
      },
      uiAuthController: {
        requireAuth: (_req, _res, next) => next(),
        handleSessionStatus: vi.fn(),
        handleSessionCreate: vi.fn(),
        handlePasskeyStatus: vi.fn(),
        handlePasskeyAuthenticationOptions: vi.fn(),
        handlePasskeyAuthenticationVerify: vi.fn(),
        handlePasskeyRegistrationOptions: vi.fn(),
        handlePasskeyRegistrationVerify: vi.fn(),
        handlePasskeyList: vi.fn(),
        handlePasskeyRevoke: vi.fn(),
        handleResetAuth: vi.fn(),
      },
      readSettingsFromDiskMigrated: vi.fn(async () => ({})),
      normalizeTunnelSessionTtlMs: vi.fn(),
    });

    try {
      const testCases = [
        { status: 200, expectedOk: true },
        { status: 302, expectedOk: true },
        { status: 404, expectedOk: true },
        { status: 500, expectedOk: true },
        { status: 600, expectedOk: false },
      ];

      for (const { status, expectedOk } of testCases) {
        fetchMock.mockResolvedValueOnce({
          status,
          ok: status >= 200 && status < 300,
        });

        const response = await request(app)
          .post('/api/system/probe-url')
          .send({ url: 'http://127.0.0.1:5173/' })
          .expect(200);

        expect(response.body).toEqual({ ok: expectedOk, status });
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  const createPairingRouteApp = (overrides = {}) => {
    const app = express();
    const dependencies = {
      express,
      tunnelAuthController: {
        classifyRequestScope: () => 'local',
        requireTunnelSession: vi.fn(),
        getTunnelSessionFromRequest: vi.fn(),
        clearTunnelSessionCookie: vi.fn(),
        exchangeBootstrapToken: vi.fn(),
      },
      uiAuthController: {
        resolveAuthContext: vi.fn(async () => ({ type: 'session', token: 'session-token' })),
        requireAuth: vi.fn((_req, _res, next) => next()),
        requireSessionAuth: vi.fn((_req, _res, next) => next()),
        handleSessionStatus: vi.fn(),
        handleSessionCreate: vi.fn(),
        handleUrlAuthToken: vi.fn(),
        handlePasskeyStatus: vi.fn(),
        handlePasskeyAuthenticationOptions: vi.fn(),
        handlePasskeyAuthenticationVerify: vi.fn(),
        handlePasskeyRegistrationOptions: vi.fn(),
        handlePasskeyRegistrationVerify: vi.fn(),
        handlePasskeyList: vi.fn(),
        handlePasskeyRevoke: vi.fn(),
        handleResetAuth: vi.fn(),
      },
      remoteClientAuthRuntime: {
        listClients: vi.fn(async () => []),
        createClient: vi.fn(),
        revokeClient: vi.fn(),
        purgeRevokedClients: vi.fn(),
      },
      clientPairingRuntime: {
        createPairingSession: vi.fn(async () => ({ pairing: { id: 'pair_1', secret: 'secret', expiresAt: '2099-01-01T00:00:00.000Z', fingerprint: 'ABCD-1234' } })),
        cancelPairingSession: vi.fn(async () => ({ cancelled: true })),
        redeemPairingSession: vi.fn(async () => ({
          pairing: { fingerprint: 'ABCD-1234' },
          client: { id: 'client-1', label: 'Phone', authMethod: 'pairing' },
          token: 'oc_client_token',
        })),
      },
      readSettingsFromDiskMigrated: vi.fn(async () => ({})),
      normalizeTunnelSessionTtlMs: vi.fn(),
      ...overrides,
    };
    registerAuthAndAccessRoutes(app, dependencies);
    return { app, dependencies };
  };

  it('creates pairing sessions behind owner auth and returns no-store payload data', async () => {
    const { app, dependencies } = createPairingRouteApp();

    const response = await request(app)
      .post('/api/client-auth/pairing/sessions')
      .set('Host', 'runtime.example')
      .send({ label: 'Pair phone', allowedClientKinds: ['mobile'] })
      .expect(201);

    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.pairing).toMatchObject({ id: 'pair_1', secret: 'secret' });
    expect(response.body.server.candidates).toEqual([{ type: 'lan', url: 'http://runtime.example', priority: 10 }]);
    expect(dependencies.clientPairingRuntime.createPairingSession).toHaveBeenCalledWith({
      label: 'Pair phone',
      allowedClientKinds: ['mobile'],
      createdByClientId: null,
      usesRelay: false,
      localOnly: true,
    });
  });

  it('provides the signing identity for a pairing link with no relay candidate', async () => {
    const serverId = 'a'.repeat(43);
    const { app } = createPairingRouteApp({ getServerId: async () => serverId });
    const response = await request(app).post('/api/client-auth/pairing/sessions')
      .set('Host', 'runtime.example').send({ allowedClientKinds: ['hub'], includeRelay: false }).expect(201);
    expect(response.body.server).toMatchObject({ serverId, candidates: [{ type: 'lan' }] });
  });

  it('advertises the caller-supplied serverUrl first and keeps the request origin as a fallback candidate', async () => {
    const { app } = createPairingRouteApp();

    const response = await request(app)
      .post('/api/client-auth/pairing/sessions')
      .set('Host', 'chamber.example.com')
      .set('X-Forwarded-Proto', 'https')
      .send({ label: 'Pair phone', serverUrl: 'http://192.168.1.20:2606' })
      .expect(201);

    expect(response.body.server.candidates).toEqual([
      { type: 'lan', url: 'http://192.168.1.20:2606', priority: 10 },
      { type: 'tunnel', url: 'https://chamber.example.com', priority: 20 },
    ]);
  });

  it('does not duplicate the request origin when it matches the caller-supplied serverUrl', async () => {
    const { app } = createPairingRouteApp();

    const response = await request(app)
      .post('/api/client-auth/pairing/sessions')
      .set('Host', '192.168.1.20:2606')
      .send({ label: 'Pair phone', serverUrl: 'http://192.168.1.20:2606' })
      .expect(201);

    expect(response.body.server.candidates).toEqual([
      { type: 'lan', url: 'http://192.168.1.20:2606', priority: 10 },
    ]);
  });

  it('skips a loopback request origin as the fallback candidate', async () => {
    const { app } = createPairingRouteApp();

    const response = await request(app)
      .post('/api/client-auth/pairing/sessions')
      .set('Host', '127.0.0.1:2606')
      .send({ label: 'Pair phone', serverUrl: 'http://192.168.1.20:2606' })
      .expect(201);

    expect(response.body.server.candidates).toEqual([
      { type: 'lan', url: 'http://192.168.1.20:2606', priority: 10 },
    ]);
  });

  it('folds in a relay candidate when the host relay is enabled', async () => {
    const relayCandidate = {
      type: 'relay',
      relayUrl: 'wss://relay.example/ws',
      serverId: 'srv_1',
      hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'aaa', y: 'bbb' },
      priority: 30,
    };
    const { app, dependencies } = createPairingRouteApp({ getRelayPairingCandidate: vi.fn(async () => relayCandidate) });

    const response = await request(app)
      .post('/api/client-auth/pairing/sessions')
      .set('Host', 'runtime.example')
      .send({ label: 'Pair phone' })
      .expect(201);

    expect(response.body.server.candidates).toEqual([
      { type: 'lan', url: 'http://runtime.example', priority: 10 },
      relayCandidate,
    ]);
    expect(dependencies.clientPairingRuntime.createPairingSession).toHaveBeenCalledWith(
      expect.objectContaining({ usesRelay: true, localOnly: false }),
    );
  });

  it('does not mark a device local-only when it may reach the server through a public tunnel', async () => {
    const { app, dependencies } = createPairingRouteApp();

    await request(app)
      .post('/api/client-auth/pairing/sessions')
      .set('Host', 'chamber.example.com')
      .set('X-Forwarded-Proto', 'https')
      .send({ label: 'Pair phone', serverUrl: 'http://192.168.1.20:2606', includeRelay: false })
      .expect(201);

    expect(dependencies.clientPairingRuntime.createPairingSession).toHaveBeenCalledWith(
      expect.objectContaining({ usesRelay: false, localOnly: false }),
    );
  });

  it('still returns the direct candidate when the relay candidate lookup throws', async () => {
    const { app } = createPairingRouteApp({
      getRelayPairingCandidate: vi.fn(async () => { throw new Error('relay status read failed'); }),
    });

    const response = await request(app)
      .post('/api/client-auth/pairing/sessions')
      .set('Host', 'runtime.example')
      .send({ label: 'Pair phone' })
      .expect(201);

    expect(response.body.server.candidates).toEqual([{ type: 'lan', url: 'http://runtime.example', priority: 10 }]);
  });

  it('requires owner auth before creating or cancelling pairing sessions', async () => {
    const { app, dependencies } = createPairingRouteApp({
      uiAuthController: {
        resolveAuthContext: vi.fn(async () => null),
        requireAuth: vi.fn((_req, res) => res.status(401).json({ error: 'Unauthorized' })),
        requireSessionAuth: vi.fn((_req, res) => res.status(401).json({ error: 'Unauthorized' })),
      },
    });

    await request(app).post('/api/client-auth/pairing/sessions').send({}).expect(401);
    await request(app).delete('/api/client-auth/pairing/sessions/pair_1').expect(401);
    expect(dependencies.clientPairingRuntime.createPairingSession).not.toHaveBeenCalled();
    expect(dependencies.clientPairingRuntime.cancelPairingSession).not.toHaveBeenCalled();
  });

  it('adds no device from an account session, because the device would outlive the account access', async () => {
    const { app, dependencies } = createPairingRouteApp();
    dependencies.uiAuthController.resolveAuthContext.mockImplementation(async (req) => {
      rememberRequestAccount(req, { accountId: 'acc_1', accessEpoch: 1, browserDeviceId: 'browser_1' });
      return { type: 'session', token: 'account-session' };
    });

    const pairing = await request(app).post('/api/client-auth/pairing/sessions').send({ label: 'Phone' }).expect(403);
    const client = await request(app).post('/api/client-auth/clients').send({ label: 'Laptop' }).expect(403);
    await request(app).get('/api/client-auth/pairing/transports').expect(200);

    expect(pairing.body).toEqual({ error: 'A paired device is a local way in; add it after signing in with the password', code: 'account_session' });
    expect(client.body.code).toBe('account_session');
    expect(dependencies.clientPairingRuntime.createPairingSession).not.toHaveBeenCalled();
    expect(dependencies.remoteClientAuthRuntime.createClient).not.toHaveBeenCalled();
  });

  it('redeems pairing sessions with no-store response and generic errors', async () => {
    const { app, dependencies } = createPairingRouteApp();

    const response = await request(app)
      .post('/api/client-auth/pairing/redeem')
      .set('Host', 'runtime.example')
      .send({ pairingId: 'pair_1', secret: 'secret', clientKind: 'mobile', deviceName: 'Phone' })
      .expect(200);

    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toMatchObject({
      ok: true,
      server: { label: 'OpenChamber', url: 'http://runtime.example', fingerprint: 'ABCD-1234' },
      client: { id: 'client-1', authMethod: 'pairing' },
      clientToken: 'oc_client_token',
    });
    expect(dependencies.clientPairingRuntime.redeemPairingSession).toHaveBeenCalledWith(expect.objectContaining({
      pairingId: 'pair_1',
      secret: 'secret',
      clientKind: 'mobile',
      deviceName: 'Phone',
    }));

    dependencies.clientPairingRuntime.redeemPairingSession.mockRejectedValueOnce(new Error('Invalid or expired pairing session'));
    await request(app)
      .post('/api/client-auth/pairing/redeem')
      .send({ pairingId: 'pair_2', secret: 'wrong' })
      .expect(400, { error: 'Invalid or expired pairing session' });
  });

  it('names itself in the answer to a redeemed pairing link once it knows its id', async () => {
    const redeem = async (getServerId) => (await request(createPairingRouteApp({ getServerId }).app)
      .post('/api/client-auth/pairing/redeem').send({ pairingId: 'pair_1', secret: 'secret' }).expect(200)).body;

    expect(await redeem(async () => 'studio')).toMatchObject({ clientToken: 'oc_client_token', serverId: 'studio' });
    const unnamed = await redeem(async () => { throw new Error('not ready'); });
    expect(unnamed.clientToken).toBe('oc_client_token');
    expect(unnamed).not.toHaveProperty('serverId');
  });

  it('removes the push registrations of the device record a pairing replaces before answering', async () => {
    const removeClientPushDevices = vi.fn(async () => {});
    const { app, dependencies } = createPairingRouteApp({ removeClientPushDevices });
    dependencies.clientPairingRuntime.redeemPairingSession.mockResolvedValueOnce({
      pairing: { fingerprint: 'ABCD-1234' },
      client: { id: 'client-2', label: 'Phone', authMethod: 'pairing' },
      token: 'oc_client_token',
      replacedClientIds: ['client-1'],
    });

    await request(app)
      .post('/api/client-auth/pairing/redeem')
      .send({ pairingId: 'pair_1', secret: 'secret', clientKind: 'mobile' })
      .expect(200);

    expect(removeClientPushDevices).toHaveBeenCalledWith(['client-1']);
  });

  it('rate limits pairing redeem attempts by socket address and pairingId, then resets after the window', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const { app, dependencies } = createPairingRouteApp();
    app.set('trust proxy', true);
    dependencies.clientPairingRuntime.redeemPairingSession.mockRejectedValue(new Error('Invalid or expired pairing session'));

    // The X-Forwarded-For headers below are deliberate spoof attempts: the rate
    // limiter buckets by socket address (not forwarded headers), so rotating the
    // header must NOT reset the counter or evade the lockout.
    for (let index = 0; index < 10; index += 1) {
      await request(app)
        .post('/api/client-auth/pairing/redeem')
        .set('X-Forwarded-For', `203.0.113.${index}`)
        .send({ pairingId: 'pair_rate', secret: `wrong-${index}` })
        .expect(400, { error: 'Invalid or expired pairing session' });
    }

    const locked = await request(app)
      .post('/api/client-auth/pairing/redeem')
      .set('X-Forwarded-For', '203.0.113.10')
      .send({ pairingId: 'pair_rate', secret: 'wrong-locked' })
      .expect(429, { error: 'Invalid or expired pairing session' });
    expect(locked.headers['retry-after']).toBe('300');
    expect(dependencies.clientPairingRuntime.redeemPairingSession).toHaveBeenCalledTimes(10);

    vi.setSystemTime(new Date('2026-01-01T00:05:01Z'));
    await request(app)
      .post('/api/client-auth/pairing/redeem')
      .set('X-Forwarded-For', '203.0.113.10')
      .send({ pairingId: 'pair_rate', secret: 'wrong-after-reset' })
      .expect(400, { error: 'Invalid or expired pairing session' });
    expect(dependencies.clientPairingRuntime.redeemPairingSession).toHaveBeenCalledTimes(11);
  });

  it('counts oversized pairing ids from one address in a single bucket', async () => {
    const { app, dependencies } = createPairingRouteApp();
    dependencies.clientPairingRuntime.redeemPairingSession.mockRejectedValue(new Error('Invalid or expired pairing session'));
    const redeem = (pairingId) => request(app)
      .post('/api/client-auth/pairing/redeem')
      .send({ pairingId, secret: 'wrong' });

    for (let index = 0; index < 10; index += 1) {
      await redeem(`${index}-${'x'.repeat(1000)}`).expect(400, { error: 'Invalid or expired pairing session' });
    }

    await redeem(`10-${'x'.repeat(1000)}`).expect(429, { error: 'Invalid or expired pairing session' });
    await redeem(`pair_${'a'.repeat(24)}`).expect(400, { error: 'Invalid or expired pairing session' });
  });

  describe('account connect grant redeem', () => {
    const ownerGrant = {
      status: 'ok',
      account: { id: 'acc_1', email: 'owner@example.com', name: 'Owner' },
      device: { id: 'dev_1', name: 'Owner iPhone', kind: 'mobile', platform: 'ios' },
      access: 'owner',
    };

    const createGrantApp = async (verifyAccountGrant) => {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-account-grant-test-'));
      const remoteClientAuthRuntime = createRemoteClientAuthRuntime({
        fsPromises: fs,
        path,
        crypto,
        storePath: path.join(dir, 'remote-clients.json'),
      });
      const overrides = { remoteClientAuthRuntime };
      if (verifyAccountGrant) overrides.verifyAccountGrant = verifyAccountGrant;
      const { app } = createPairingRouteApp(overrides);
      return { app, dir, remoteClientAuthRuntime };
    };

    it('mints a client token that carries the verified account and device', async () => {
      const verifyAccountGrant = vi.fn(async () => ownerGrant);
      const { app, dir, remoteClientAuthRuntime } = await createGrantApp(verifyAccountGrant);
      try {
        const response = await request(app)
          .post('/api/client-auth/account-grant/redeem')
          .set('Host', 'runtime.example')
          .send({ grant: 'oc_grant_abc', proof: { deviceId: 'dev_1', nonce: 'AAAAAAAAAAAAAAAAAAAAAA', at: 1, sig: 'A'.repeat(86) }, clientKind: 'mobile', appVersion: '2.0.0' })
          .expect(200);

        expect(verifyAccountGrant).toHaveBeenCalledWith('oc_grant_abc', { deviceId: 'dev_1', nonce: 'AAAAAAAAAAAAAAAAAAAAAA', at: 1, sig: 'A'.repeat(86) });
        expect(response.headers['cache-control']).toBe('no-store');
        expect(response.body).toMatchObject({
          ok: true,
          server: { label: 'OpenChamber', url: 'http://runtime.example', fingerprint: null },
          client: { label: 'Owner iPhone', authMethod: 'account-grant', accountId: 'acc_1', accountDeviceId: 'dev_1', proofDeviceId: 'dev_1', devicePlatform: 'ios' },
        });
        const authenticated = await remoteClientAuthRuntime.authenticateBearerToken(response.body.clientToken);
        expect(authenticated?.client).toMatchObject({ accountId: 'acc_1', accountDeviceId: 'dev_1' });
      } finally {
        await fs.rm(dir, { recursive: true, force: true });
      }
    });

    it('answers each refusal with its own error and mints nothing', async () => {
      const cases = [
        [undefined, { grant: 'oc_grant_abc' }, 409, 'account_required'],
        [async () => ({ status: 'rejected', reason: 'expired' }), { grant: 'oc_grant_abc' }, 401, 'Invalid or expired connect grant'],
        [async () => ({ status: 'unreachable' }), { grant: 'oc_grant_abc' }, 502, 'account_service_unreachable'],
        [async () => { throw new Error('socket hang up'); }, { grant: 'oc_grant_abc' }, 502, 'account_service_unreachable'],
        [async () => ({ ...ownerGrant, access: 'viewer' }), { grant: 'oc_grant_abc' }, 403, 'no_access'],
        [async () => ownerGrant, { grant: 'oc_client_abc' }, 400, 'Invalid or expired connect grant'],
        [async () => ownerGrant, { grant: `oc_grant_${'a'.repeat(120)}` }, 400, 'Invalid or expired connect grant'],
        [async () => ({ status: 'refused', code: 'device_not_member' }), { grant: 'oc_grant_abc' }, 403, 'device_proof_refused', 'device_not_member'],
        [async () => ({ status: 'refused', code: 'machine_not_enrolled' }), { grant: 'oc_grant_abc' }, 403, 'device_proof_refused', 'machine_not_enrolled'],
      ];
      for (const [verifyAccountGrant, body, status, error, code] of cases) {
        const { app, dir, remoteClientAuthRuntime } = await createGrantApp(verifyAccountGrant);
        try {
          await request(app).post('/api/client-auth/account-grant/redeem').send(body).expect(status, code ? { error, code } : { error });
          expect(await remoteClientAuthRuntime.listClients()).toEqual([]);
        } finally {
          await fs.rm(dir, { recursive: true, force: true });
        }
      }
    });
  });

  it('no longer exempts preview-proxy style credentials from API auth', async () => {
    const app = express();
    const requireAuth = vi.fn((_req, res) => res.status(401).type('text/plain').send('Authentication required'));

    registerAuthAndAccessRoutes(app, {
      express,
      tunnelAuthController: {
        classifyRequestScope: () => 'local',
        requireTunnelSession: vi.fn(),
        getTunnelSessionFromRequest: vi.fn(),
        clearTunnelSessionCookie: vi.fn(),
        exchangeBootstrapToken: vi.fn(),
      },
      uiAuthController: {
        requireAuth,
        handleSessionStatus: vi.fn(),
        handleSessionCreate: vi.fn(),
        handlePasskeyStatus: vi.fn(),
        handlePasskeyAuthenticationOptions: vi.fn(),
        handlePasskeyAuthenticationVerify: vi.fn(),
        handlePasskeyRegistrationOptions: vi.fn(),
        handlePasskeyRegistrationVerify: vi.fn(),
        handlePasskeyList: vi.fn(),
        handlePasskeyRevoke: vi.fn(),
        handleResetAuth: vi.fn(),
      },
      readSettingsFromDiskMigrated: vi.fn(async () => ({})),
      normalizeTunnelSessionTtlMs: vi.fn(),
    });

    app.use('/api/preview/proxy', (_req, res) => res.json({ reached: true }));

    // The preview proxy is gone; the token that used to bypass the auth gate
    // must no longer open a hole for any route that happens to match the path.
    await request(app)
      .get('/api/preview/proxy/abc123/?oc_preview_token=preview-secret')
      .expect(401, 'Authentication required');

    await request(app)
      .get('/api/preview/proxy/abc123/')
      .set('Cookie', 'oc_preview_token=preview-secret')
      .expect(401, 'Authentication required');

    expect(requireAuth).toHaveBeenCalledTimes(2);
  });
});

describe('client auth routes', () => {
  const createDependencies = (options = {}) => {
    const clients = [];
    const requireAuth = vi.fn((_req, _res, next) => next());
    const requireSessionAuth = vi.fn((_req, _res, next) => next());
    const resolveAuthContext = vi.fn(options.resolveAuthContext || (async () => ({ type: 'session' })));
    return {
      express,
      tunnelAuthController: {
        classifyRequestScope: () => 'local',
        getTunnelSessionFromRequest: () => null,
        clearTunnelSessionCookie: () => {},
        requireTunnelSession: (_req, _res, next) => next(),
      },
      uiAuthController: {
        handleSessionStatus: (_req, res) => res.json({ authenticated: true }),
        handleSessionCreate: (_req, res) => res.json({ authenticated: true }),
        handlePasskeyStatus: (_req, res) => res.json({ enabled: false }),
        handlePasskeyAuthenticationOptions: (_req, res) => res.json({}),
        handlePasskeyAuthenticationVerify: (_req, res) => res.json({ authenticated: true }),
        requireAuth,
        requireSessionAuth,
        resolveAuthContext,
        handlePasskeyRegistrationOptions: (_req, res) => res.json({}),
        handlePasskeyRegistrationVerify: (_req, res) => res.json({}),
        handlePasskeyList: (_req, res) => res.json({ passkeys: [] }),
        handlePasskeyRevoke: (_req, res) => res.json({ revoked: true }),
        handlePasskeyRename: (_req, res) => res.json({ renamed: true }),
        handleResetAuth: (_req, res) => res.json({ cleared: true }),
      },
      remoteClientAuthRuntime: {
        listClients: async () => clients,
        createClient: async ({ label, clientKind }) => {
          const client = {
            id: `client-${clients.length + 1}`,
            label: label || 'Remote client',
            createdAt: 'now',
            lastUsedAt: null,
            revokedAt: null,
            clientKind: clientKind || null,
          };
          clients.push(client);
          return { client, token: 'oc_client_secret' };
        },
        revokeClient: async (id) => {
          const client = clients.find((entry) => entry.id === id);
          if (!client) return { revoked: false };
          client.revokedAt = 'revoked';
          return { revoked: true, client };
        },
        purgeRevokedClients: async () => {
          const before = clients.length;
          for (let index = clients.length - 1; index >= 0; index -= 1) {
            if (clients[index].revokedAt) clients.splice(index, 1);
          }
          return { purged: before - clients.length };
        },
      },
      readSettingsFromDiskMigrated: async () => ({}),
      normalizeTunnelSessionTtlMs: () => 1000,
      testHooks: { clients, requireAuth, requireSessionAuth, resolveAuthContext },
    };
  };

  const expectFreshSessionStatus = async (pending, status, body) => {
    const response = await pending
      .expect('Content-Type', /application\/json/)
      .expect('Cache-Control', 'no-store')
      .expect(status, body);
    expect(response.headers.etag).toBeUndefined();
    return response;
  };

  it('returns the current password session status on conditional requests', async () => {
    const app = express();
    const uiAuthController = createUiAuth({ password: 'secret' });
    app.use(express.json());
    registerAuthAndAccessRoutes(app, { ...createDependencies(), uiAuthController });
    const status = () => request(app).get('/auth/session').set('Host', 'localhost');

    try {
      const login = await request(app).post('/auth/session').set('Host', 'localhost').send({ password: 'secret' }).expect(200);
      const cookie = login.headers['set-cookie'][0].split(';')[0];
      for (const validator of ['*', 'W/"16-sJz8uwjdDv0wvm7//BYdNw8vMbU"']) {
        await expectFreshSessionStatus(
          status().set('Cookie', cookie).set('If-None-Match', validator), 200, { authenticated: true },
        );
      }

      const locked = await expectFreshSessionStatus(
        status().set('Cookie', 'oc_ui_session=expired').set('If-None-Match', '*'), 401,
        { authenticated: false, locked: true, accountLogin: { available: false } },
      );
      expect(locked.headers['set-cookie'][0]).toMatch(/^oc_ui_session=;.*Max-Age=0/);
    } finally {
      uiAuthController.dispose();
    }
  });

  it('returns the passwordless session status on a conditional request', async () => {
    const app = express();
    registerAuthAndAccessRoutes(app, { ...createDependencies(), uiAuthController: createUiAuth() });

    await expectFreshSessionStatus(
      request(app).get('/auth/session').set('If-None-Match', '*'), 200,
      { authenticated: true, disabled: true },
    );
  });

  it('returns fresh JSON for valid and locked tunnel sessions on conditional requests', async () => {
    const app = express();
    const tunnelAuthController = createTunnelAuth();
    const tunnelHost = 'tunnel.example.com';
    tunnelAuthController.setActiveTunnel({ tunnelId: 'tunnel-1', publicUrl: `https://${tunnelHost}` });
    registerAuthAndAccessRoutes(app, {
      ...createDependencies(),
      tunnelAuthController,
      uiAuthController: createUiAuth(),
      normalizeTunnelSessionTtlMs: () => 60_000,
    });
    const status = (host) => request(app).get('/auth/session').set('Host', host).set('If-None-Match', '*');

    const { token } = tunnelAuthController.issueBootstrapToken({ ttlMs: 60_000 });
    const connected = await request(app).get(`/connect?t=${token}`).set('Host', tunnelHost).expect(302);
    const cookie = connected.headers['set-cookie'][0].split(';')[0];
    await expectFreshSessionStatus(
      status(tunnelHost).set('Cookie', cookie), 200, { authenticated: true, scope: 'tunnel' },
    );

    for (const host of [tunnelHost, 'other.example.com']) {
      const locked = await expectFreshSessionStatus(status(host), 401, {
        authenticated: false, locked: true, tunnelLocked: true, accountLogin: { available: false },
      });
      expect(locked.headers['set-cookie'][0]).toMatch(/^oc_tunnel_session=;.*Max-Age=0/);
    }
  });

  it('creates, lists, and revokes remote client tokens', async () => {
    const app = express();
    const dependencies = createDependencies();
    registerAuthAndAccessRoutes(app, { ...dependencies, getServerId: async () => 'server-1' });

    const created = await request(app)
      .post('/api/client-auth/clients')
      .send({ label: 'Laptop' });
    expect(created.status).toBe(201);
    expect(created.body.token).toBe('oc_client_secret');
    expect(created.body.serverId).toBe('server-1');
    expect(created.headers['cache-control']).toBe('no-store');

    const listed = await request(app).get('/api/client-auth/clients');
    expect(listed.status).toBe(200);
    expect(listed.body.clients).toHaveLength(1);
    expect(listed.body.clients[0]).not.toHaveProperty('token');

    const revoked = await request(app).delete('/api/client-auth/clients/client-1');
    expect(revoked.status).toBe(200);
    expect(revoked.body.revoked).toBe(true);

    const purged = await request(app).delete('/api/client-auth/clients');
    expect(purged.status).toBe(200);
    expect(purged.body.purged).toBe(1);

    const listedAfterPurge = await request(app).get('/api/client-auth/clients');
    expect(listedAfterPurge.body.clients).toHaveLength(0);
  });

  it('removes a revoked client\'s push registrations, and a failure leaves the revocation answered as done', async () => {
    const app = express();
    const dependencies = createDependencies();
    const removeClientPushDevices = vi.fn(async () => {});
    registerAuthAndAccessRoutes(app, { ...dependencies, removeClientPushDevices });
    await request(app).post('/api/client-auth/clients').send({ label: 'Phone' });

    removeClientPushDevices.mockRejectedValueOnce(new Error('disk full'));
    const revoked = await request(app).delete('/api/client-auth/clients/client-1');

    expect(revoked.status).toBe(200);
    expect(revoked.body.revoked).toBe(true);
    expect(removeClientPushDevices).toHaveBeenCalledWith(['client-1']);
  });

  it('keeps revoked rows when their push registrations cannot be removed', async () => {
    const app = express();
    const dependencies = createDependencies();
    const removeClientPushDevices = vi.fn(async () => {});
    registerAuthAndAccessRoutes(app, { ...dependencies, removeClientPushDevices });
    app.use((error, _req, res, _next) => res.status(500).json({ error: error.message }));
    await request(app).post('/api/client-auth/clients').send({ label: 'Revoked' });
    await request(app).post('/api/client-auth/clients').send({ label: 'Active' });
    await request(app).delete('/api/client-auth/clients/client-1');
    removeClientPushDevices.mockClear();

    removeClientPushDevices.mockRejectedValueOnce(new Error('disk full'));
    const failed = await request(app).delete('/api/client-auth/clients');
    expect(failed.status).toBe(500);
    expect(removeClientPushDevices).toHaveBeenCalledWith(['client-1']);
    expect(dependencies.testHooks.clients).toHaveLength(2);

    const purged = await request(app).delete('/api/client-auth/clients');
    expect(purged.status).toBe(200);
    expect(purged.body.purged).toBe(1);
    expect(dependencies.testHooks.clients.map((client) => client.id)).toEqual(['client-2']);
  });

  it('reports current connection candidates with server identity for paired devices', async () => {
    const app = express();
    const relayCandidate = {
      type: 'relay',
      relayUrl: 'wss://relay.example/ws',
      serverId: 'server-abc',
      hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' },
      priority: 30,
    };
    const dependencies = {
      ...createDependencies({ resolveAuthContext: async () => ({ type: 'client', clientId: 'client-1' }) }),
      getDirectCandidateUrls: () => ['http://192.168.1.20:3000', 'http://10.0.0.5:3000', 'not-a-url'],
      getRelayPairingCandidate: async () => relayCandidate,
      getServerId: async () => 'server-abc',
      getServerLabel: () => 'my-host',
    };
    registerAuthAndAccessRoutes(app, dependencies);

    const response = await request(app).get('/api/client-auth/connection/candidates');
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.serverId).toBe('server-abc');
    expect(response.body.label).toBe('my-host');
    expect(response.body.candidates).toEqual([
      { type: 'lan', url: 'http://192.168.1.20:3000', priority: 10 },
      { type: 'lan', url: 'http://10.0.0.5:3000', priority: 10 },
      relayCandidate,
    ]);
  });

  it('keeps the relay away from a device paired for the home network only', async () => {
    const app = express();
    const dependencies = {
      ...createDependencies({ resolveAuthContext: async () => ({ type: 'client', clientId: 'client-1', client: { id: 'client-1', localOnly: true } }) }),
      getDirectCandidateUrls: () => ['http://192.168.1.20:3000'],
      getRelayPairingCandidate: async () => ({ type: 'relay', relayUrl: 'wss://relay.example/ws', serverId: 'server-abc', hostEncPubJwk: {}, priority: 30 }),
      getServerId: async () => 'server-abc',
    };
    registerAuthAndAccessRoutes(app, dependencies);

    const response = await request(app).get('/api/client-auth/connection/candidates');
    expect(response.status).toBe(200);
    expect(response.body.candidates).toEqual([{ type: 'lan', url: 'http://192.168.1.20:3000', priority: 10 }]);
  });

  it('judges the device by its own bearer token when a cookie session rides along', async () => {
    const app = express();
    const dependencies = createDependencies({ resolveAuthContext: async () => ({ type: 'session', token: 'cookie' }) });
    dependencies.remoteClientAuthRuntime.authenticateBearerToken = async (token) => (
      token === 'oc_client_home' ? { ok: true, client: { id: 'client-1', localOnly: true } } : null
    );
    dependencies.getDirectCandidateUrls = () => ['http://192.168.1.20:3000'];
    dependencies.getRelayPairingCandidate = async () => ({ type: 'relay', relayUrl: 'wss://relay.example/ws', serverId: 's', hostEncPubJwk: {}, priority: 30 });
    registerAuthAndAccessRoutes(app, dependencies);

    const home = await request(app).get('/api/client-auth/connection/candidates').set('Authorization', 'Bearer oc_client_home');
    expect(home.body.candidates.map((candidate) => candidate.type)).toEqual(['lan']);
    const owner = await request(app).get('/api/client-auth/connection/candidates');
    expect(owner.body.candidates.map((candidate) => candidate.type)).toEqual(['lan', 'relay']);
  });

  it('omits serverId and relay candidate when unavailable and survives failures', async () => {
    const app = express();
    const dependencies = {
      ...createDependencies(),
      getDirectCandidateUrls: () => {
        throw new Error('scan failed');
      },
      getRelayPairingCandidate: async () => {
        throw new Error('relay status failed');
      },
      getServerId: async () => null,
    };
    registerAuthAndAccessRoutes(app, dependencies);

    const response = await request(app).get('/api/client-auth/connection/candidates');
    expect(response.status).toBe(200);
    expect(response.body).not.toHaveProperty('serverId');
    expect(response.body.candidates).toEqual([]);
  });

  it('scopes non-desktop client credentials to list and revoke only themselves', async () => {
    const app = express();
    let authContext = { type: 'session' };
    const dependencies = createDependencies({
      resolveAuthContext: async () => authContext,
    });
    registerAuthAndAccessRoutes(app, dependencies);

    const current = await request(app)
      .post('/api/client-auth/clients')
      .send({ label: 'OpenChamber Desktop', clientKind: 'desktop-local' });
    const other = await request(app)
      .post('/api/client-auth/clients')
      .send({ label: 'Other device' });

    // A regular (non-desktop-local) client token only sees and manages itself.
    authContext = { type: 'client', clientId: other.body.client.id, client: other.body.client };

    const listed = await request(app).get('/api/client-auth/clients');
    expect(listed.status).toBe(200);
    expect(listed.body.clients).toEqual([other.body.client]);

    const denied = await request(app).delete(`/api/client-auth/clients/${current.body.client.id}`);
    expect(denied.status).toBe(403);
    expect(denied.body.revoked).toBe(false);

    const deniedPurge = await request(app).delete('/api/client-auth/clients');
    expect(deniedPurge.status).toBe(403);

    const revoked = await request(app).delete(`/api/client-auth/clients/${other.body.client.id}`);
    expect(revoked.status).toBe(200);
    expect(revoked.body.revoked).toBe(true);
    expect(revoked.body.client.id).toBe(other.body.client.id);
  });

  it('lets the owner turn a hub\'s agents off, and never the hub itself', async () => {
    const app = express();
    const hub = { id: 'hub-1', clientKind: 'hub' };
    let authContext = { type: 'client', clientId: hub.id, client: hub };
    const dependencies = createDependencies({ resolveAuthContext: async () => authContext });
    dependencies.remoteClientAuthRuntime.setAgentsOff = vi.fn(async (id, agentsOff) => (id === hub.id ? { ...hub, agentsOff } : null));
    const { runWithClientManagementAuth } = registerAuthAndAccessRoutes(app, dependencies);
    registerAgentsOffRoute(app, { express, runWithClientManagementAuth, remoteClientAuthRuntime: dependencies.remoteClientAuthRuntime });
    const change = (id, body) => request(app).patch(`/api/client-auth/clients/${id}`).send(body);

    await change(hub.id, { agentsOff: false }).expect(403);
    expect(dependencies.remoteClientAuthRuntime.setAgentsOff).not.toHaveBeenCalled();

    authContext = { type: 'session' };
    await change(hub.id, { agentsOff: true }).expect(200, { client: { ...hub, agentsOff: true } });
    await change(hub.id, { agentsOff: 'yes' }).expect(400);
    await change('phone-1', { agentsOff: true }).expect(404);
    authContext = { type: 'client', clientId: 'desktop', client: { id: 'desktop', clientKind: 'desktop-local' } };
    await change(hub.id, { agentsOff: false }).expect(200, { client: { ...hub, agentsOff: false } });
  });

  it('lets the local desktop client list and revoke every device', async () => {
    const app = express();
    let authContext = { type: 'session' };
    const dependencies = createDependencies({
      resolveAuthContext: async () => authContext,
    });
    registerAuthAndAccessRoutes(app, dependencies);

    const desktop = await request(app)
      .post('/api/client-auth/clients')
      .send({ label: 'OpenChamber Desktop', clientKind: 'desktop-local' });
    const other = await request(app)
      .post('/api/client-auth/clients')
      .send({ label: 'Other device' });

    // The trusted desktop shell client manages all devices like a UI session.
    authContext = { type: 'client', clientId: desktop.body.client.id, client: desktop.body.client };

    const listed = await request(app).get('/api/client-auth/clients');
    expect(listed.status).toBe(200);
    const listedIds = listed.body.clients.map((client) => client.id).sort();
    expect(listedIds).toEqual([desktop.body.client.id, other.body.client.id].sort());

    const revoked = await request(app).delete(`/api/client-auth/clients/${other.body.client.id}`);
    expect(revoked.status).toBe(200);
    expect(revoked.body.revoked).toBe(true);
    expect(revoked.body.client.id).toBe(other.body.client.id);

    const purged = await request(app).delete('/api/client-auth/clients');
    expect(purged.status).toBe(200);
    expect(purged.body.purged).toBe(1);
  });

  it('allows only the local desktop client token to create remote client tokens', async () => {
    const app = express();
    let authContext = { type: 'session' };
    const dependencies = createDependencies({
      resolveAuthContext: async () => authContext,
    });
    registerAuthAndAccessRoutes(app, dependencies);

    const desktop = await request(app)
      .post('/api/client-auth/clients')
      .send({ label: 'OpenChamber Desktop', clientKind: 'desktop-local' });
    const remote = await request(app)
      .post('/api/client-auth/clients')
      .send({ label: 'Phone' });

    authContext = { type: 'client', clientId: remote.body.client.id, client: remote.body.client };
    const denied = await request(app)
      .post('/api/client-auth/clients')
      .send({ label: 'Another phone' });
    expect(denied.status).toBe(403);
    expect(denied.body.error).toBe('Client tokens cannot create remote clients');

    authContext = { type: 'client', clientId: desktop.body.client.id, client: desktop.body.client };
    const created = await request(app)
      .post('/api/client-auth/clients')
      .send({ label: 'Mobile' });
    expect(created.status).toBe(201);
    expect(created.body.client.label).toBe('Mobile');
  });

  it('records how the creator of a client got in: this computer\'s window, the UI password, or nothing', async () => {
    const app = express();
    let authContext = { type: 'session' };
    const dependencies = createDependencies({ resolveAuthContext: async () => authContext });
    const createClient = vi.spyOn(dependencies.remoteClientAuthRuntime, 'createClient');
    registerAuthAndAccessRoutes(app, dependencies);
    const hub = { label: 'Hub', clientKind: 'hub', hubServerId: 'hub-server-id-0123456789' };

    await request(app).post('/api/client-auth/clients').send(hub).expect(201);
    expect(createClient).toHaveBeenLastCalledWith(expect.objectContaining({ authMethod: 'open' }));
    dependencies.uiAuthController.enabled = true;
    await request(app).post('/api/client-auth/clients').send(hub).expect(201);
    expect(createClient).toHaveBeenLastCalledWith(expect.objectContaining({ authMethod: 'password' }));
    authContext = { type: 'client', clientId: 'desktop', client: { id: 'desktop', clientKind: 'desktop-local' } };
    await request(app).post('/api/client-auth/clients').send(hub).expect(201);
    expect(createClient).toHaveBeenLastCalledWith(expect.objectContaining({ authMethod: 'desktop' }));
  });

  it('exchanges a paired device token for a hub token and refuses everything else', async () => {
    const app = express();
    let authContext = { type: 'session' };
    let refusesHub = false;
    const dependencies = createDependencies({ resolveAuthContext: async () => authContext });
    const createClient = vi.spyOn(dependencies.remoteClientAuthRuntime, 'createClient');
    const refusesClientKind = (kind) => refusesHub && kind === 'hub';
    registerAuthAndAccessRoutes(app, { ...dependencies, refusesClientKind });
    registerHubExchangeRoute(app, { express, uiAuthController: dependencies.uiAuthController, remoteClientAuthRuntime: dependencies.remoteClientAuthRuntime, refusesClientKind });
    const hubServerId = 'hub-server-id-0123456789';
    const exchange = (body = { hubServerId, label: 'Laptop' }) => request(app).post('/api/client-auth/clients/hub-exchange').send(body);

    const desktop = await request(app).post('/api/client-auth/clients').send({ label: 'OpenChamber Desktop', clientKind: 'desktop' });
    const hub = await request(app).post('/api/client-auth/clients').send({ label: 'Hub', clientKind: 'hub', hubServerId });
    createClient.mockClear();

    expect((await exchange()).status).toBe(401);
    authContext = null;
    expect((await exchange()).status).toBe(401);

    authContext = { type: 'client', clientId: hub.body.client.id, client: hub.body.client };
    expect((await exchange()).status).toBe(403);

    authContext = { type: 'client', clientId: desktop.body.client.id, client: desktop.body.client };
    expect((await exchange({ label: 'Laptop' })).status).toBe(400);
    refusesHub = true;
    const refused = await exchange();
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('enterprise_mode');
    expect(createClient).not.toHaveBeenCalled();

    refusesHub = false;
    const exchanged = await exchange();
    expect(exchanged.status).toBe(201);
    expect(exchanged.body.client.clientKind).toBe('hub');
    expect(exchanged.body.token).toEqual(expect.any(String));
    expect(createClient).toHaveBeenCalledWith({ label: 'Laptop', clientKind: 'hub', dedupeKey: `hub:${hubServerId}`, issuedBy: desktop.body.client.id, expiresAt: desktop.body.client.expiresAt, authMethod: desktop.body.client.authMethod });

    createClient.mockRejectedValueOnce(Object.assign(new Error('held'), { statusCode: 403 }));
    const held = await exchange();
    expect(held.status).toBe(403);
    expect(held.body.code).toBe('hub_held_by_another_device');
  });

  it('requires UI-session auth for passkey registration management routes', async () => {
    const app = express();
    const dependencies = createDependencies();
    registerAuthAndAccessRoutes(app, dependencies);

    await request(app).post('/auth/passkey/register/options').expect(200);
    await request(app).post('/auth/passkey/register/verify').expect(200);

    expect(dependencies.testHooks.requireSessionAuth).toHaveBeenCalledTimes(2);
    expect(dependencies.testHooks.requireAuth).not.toHaveBeenCalled();
  });

  it('renames a passkey through the UI-session route', async () => {
    const app = express();
    const dependencies = createDependencies();
    registerAuthAndAccessRoutes(app, dependencies);

    await request(app)
      .patch('/api/passkeys/credential-1')
      .send({ label: 'Office laptop' })
      .expect(200, { renamed: true });

    expect(dependencies.testHooks.requireSessionAuth).toHaveBeenCalledTimes(1);
    expect(dependencies.testHooks.requireAuth).not.toHaveBeenCalled();
  });

  it('forwards the missing rename handler error when UI password protection is off', async () => {
    const app = express();
    const dependencies = createDependencies();
    dependencies.uiAuthController = createUiAuth();
    registerAuthAndAccessRoutes(app, dependencies);
    app.use((error, _req, res, _next) => res.status(500).json({ error: error.message, type: error.name }));

    await request(app).patch('/api/passkeys/credential-1').send({ label: 'Office laptop' }).expect(500, {
      error: 'uiAuthController.handlePasskeyRename is not a function',
      type: 'TypeError',
    });
  });

  it('keeps passkey renames off the tunnel scope', async () => {
    const app = express();
    const dependencies = createDependencies();
    const tunnelAuthController = createTunnelAuth();
    tunnelAuthController.setActiveTunnel({ tunnelId: 'tunnel-1', publicUrl: 'https://tunnel.example.com' });
    dependencies.tunnelAuthController = tunnelAuthController;
    dependencies.uiAuthController.handlePasskeyRename = vi.fn((_req, res) => res.json({ renamed: true }));

    registerAuthAndAccessRoutes(app, dependencies);

    const response = await request(app)
      .patch('/api/passkeys/credential-1')
      .set('Host', 'tunnel.example.com')
      .send({ label: 'Office laptop' });

    expect(response.status).toBe(403);
    expect(response.body.tunnelLocked).toBe(true);
    expect(dependencies.uiAuthController.handlePasskeyRename).not.toHaveBeenCalled();
  });

  it('lets a tunnel session manage devices, and refuses the tunnel host without one', async () => {
    const app = express();
    const dependencies = createDependencies({ resolveAuthContext: async () => null });
    const tunnelAuthController = createTunnelAuth();
    tunnelAuthController.setActiveTunnel({ tunnelId: 'tunnel-1', publicUrl: 'https://tunnel.example.com' });
    dependencies.tunnelAuthController = tunnelAuthController;
    dependencies.clientPairingRuntime = {
      createPairingSession: async () => ({ pairing: { id: 'pair_1', secret: 'secret' } }),
    };
    registerAuthAndAccessRoutes(app, dependencies);
    const throughTunnel = (method, path) => request(app)[method](path).set('Host', 'tunnel.example.com');

    for (const [method, path] of [['get', '/api/client-auth/clients'], ['post', '/api/client-auth/pairing/sessions'], ['delete', '/api/client-auth/clients/client-1']]) {
      const refused = await throughTunnel(method, path);
      expect(refused.status).toBe(401);
      expect(refused.body.tunnelLocked).toBe(true);
    }

    const { token } = tunnelAuthController.issueBootstrapToken({ ttlMs: 60_000 });
    const connected = await throughTunnel('get', `/connect?t=${token}`);
    const cookie = connected.headers['set-cookie'][0].split(';')[0];
    dependencies.testHooks.clients.push({ id: 'client-1', label: 'Phone', revokedAt: null });

    const listed = await throughTunnel('get', '/api/client-auth/clients').set('Cookie', cookie);
    expect(listed.status).toBe(200);
    expect(listed.body.clients).toHaveLength(1);
    await throughTunnel('post', '/api/client-auth/pairing/sessions').set('Cookie', cookie).send({}).expect(201);
    await throughTunnel('delete', '/api/client-auth/clients/client-1').set('Cookie', cookie).expect(200);
    await throughTunnel('get', '/api/passkeys').set('Cookie', cookie).expect(403);

    tunnelAuthController.revokeTunnelArtifacts('tunnel-1');
    await throughTunnel('get', '/api/client-auth/clients').set('Cookie', cookie).expect(401);
  });

  it('treats private LAN hosts as local even when a tunnel is active', async () => {
    const app = express();
    const dependencies = createDependencies();
    const tunnelAuthController = createTunnelAuth();
    tunnelAuthController.setActiveTunnel({ tunnelId: 'tunnel-1', publicUrl: 'https://tunnel.example.com' });
    dependencies.tunnelAuthController = tunnelAuthController;
    dependencies.uiAuthController.handlePasskeyStatus = vi.fn((_req, res) => {
      res.json({ enabled: true, hasPasskeys: true, passkeyCount: 1, rpID: 'example.com' });
    });

    registerAuthAndAccessRoutes(app, dependencies);

    await request(app)
      .get('/auth/passkey/status')
      .set('Host', '192.168.1.5:57123')
      .expect(200, { enabled: true, hasPasskeys: true, passkeyCount: 1, rpID: 'example.com' });

    expect(dependencies.uiAuthController.handlePasskeyStatus).toHaveBeenCalledTimes(1);
  });

  it('does not trust a local Host header that a tunnel forwarded for a remote client', () => {
    const tunnelAuthController = createTunnelAuth();
    tunnelAuthController.setActiveTunnel({ tunnelId: 'tunnel-1', publicUrl: 'https://box.tail1234.ts.net' });
    // Tailscale routes by SNI, keeps the client's Host and connects from loopback.
    const throughTailscale = (host, forwardedFor) => tunnelAuthController.classifyRequestScope({
      headers: { host, 'x-forwarded-for': forwardedFor },
      socket: { remoteAddress: '127.0.0.1' },
    });

    expect(throughTailscale('localhost', '203.0.113.10')).toBe('unknown-public');
    expect(throughTailscale('192.168.1.5', 'fd7a:115c:a1e0::1234')).toBe('unknown-public');
    expect(throughTailscale('box.tail1234.ts.net', '203.0.113.10')).toBe('tunnel');
    expect(throughTailscale('localhost', '127.0.0.1')).toBe('local');
  });

  it('keeps a forwarded local request local while no tunnel is active', () => {
    expect(createTunnelAuth().classifyRequestScope({
      headers: { host: 'localhost', 'x-forwarded-for': '203.0.113.10' },
      socket: { remoteAddress: '127.0.0.1' },
    })).toBe('local');
  });

  it('does not trust a private Host header from a public socket peer', () => {
    const tunnelAuthController = createTunnelAuth();
    tunnelAuthController.setActiveTunnel({ tunnelId: 'tunnel-1', publicUrl: 'https://tunnel.example.com' });

    expect(tunnelAuthController.classifyRequestScope({
      headers: { host: '192.168.1.5:57123' },
      socket: { remoteAddress: '203.0.113.10' },
    })).toBe('unknown-public');
  });

  const signedIn = { resolveAuthContext: async () => ({ type: 'session' }) };

  it('reports null port and tunnel URL on /api/system/info when no getters are wired', async () => {
    const app = express();
    registerServerStatusRoutes(app, {
      process,
      serverStartedAt: '2026-01-01T00:00:00.000Z',
      gracefulShutdown: vi.fn(async () => {}),
      getHealthSnapshot: () => ({ status: 'ok' }),
      openchamberVersion: '1.0.0',
      runtimeName: 'test',
      uiAuthController: signedIn,
    });

    const response = await request(app).get('/api/system/info');
    expect(response.status).toBe(200);
    expect(response.body.openchamberVersion).toBe('1.0.0');
    expect(response.body.runtime).toBe('test');
    expect(response.body.pid).toBeTypeOf('number');
    expect(response.body.startedAt).toBeTypeOf('string');
    expect(response.body.port).toBeNull();
    expect(response.body.tunnelUrl).toBeNull();
  });

  it('reports the instance port and tunnel URL on /api/system/info from the wired getters', async () => {
    const app = express();
    registerServerStatusRoutes(app, {
      process,
      serverStartedAt: '2026-01-01T00:00:00.000Z',
      gracefulShutdown: vi.fn(async () => {}),
      getHealthSnapshot: () => ({ status: 'ok' }),
      openchamberVersion: '1.0.0',
      runtimeName: 'test',
      getServerPort: () => 9988,
      getTunnelUrl: () => 'https://worktree-a.example.trycloudflare.com',
      uiAuthController: signedIn,
    });

    const response = await request(app).get('/api/system/info');
    expect(response.status).toBe(200);
    expect(response.body.port).toBe(9988);
    expect(response.body.tunnelUrl).toBe('https://worktree-a.example.trycloudflare.com');
  });

  it('keeps the pid but not where the server is reachable on /api/system/info before login', async () => {
    const app = express();
    registerServerStatusRoutes(app, {
      process,
      serverStartedAt: '2026-01-01T00:00:00.000Z',
      gracefulShutdown: vi.fn(async () => {}),
      getHealthSnapshot: () => ({ status: 'ok' }),
      openchamberVersion: '1.0.0',
      runtimeName: 'test',
      getServerPort: () => 9988,
      getTunnelUrl: () => 'https://worktree-a.example.trycloudflare.com',
      uiAuthController: { resolveAuthContext: async () => null },
    });

    const response = await request(app).get('/api/system/info');
    expect(response.status).toBe(200);
    // The CLI identifies its own server by pid before it has any credential.
    expect(response.body.pid).toBe(process.pid);
    expect(response.body).not.toHaveProperty('containerInstanceId');
    expect(response.body).not.toHaveProperty('port');
    expect(response.body).not.toHaveProperty('tunnelUrl');
  });

  it('publishes the foreground listener address, assigned port and unauthenticated Docker identity', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-health-target-'));
    const targetPath = path.join(directory, 'target.json');
    const app = express();
    const server = http.createServer(app);
    try {
      const containerInstanceId = publishDockerHealthTarget(server, targetPath);
      registerServerStatusRoutes(app, {
        process,
        serverStartedAt: '2026-01-01T00:00:00.000Z',
        gracefulShutdown: vi.fn(async () => {}),
        getHealthSnapshot: () => ({ status: 'ok' }),
        openchamberVersion: '1.0.0',
        runtimeName: 'web',
        containerInstanceId,
        uiAuthController: { resolveAuthContext: async () => null },
      });
      await expect(fs.readFile(targetPath)).rejects.toMatchObject({ code: 'ENOENT' });
      const listening = once(server, 'listening');
      server.listen(0, '127.0.0.1');
      await listening;
      const { address, port } = server.address();
      const { body } = await request(server).get('/api/system/info').expect(200);
      expect(body.containerInstanceId).toEqual(expect.any(String));
      expect(JSON.parse(await fs.readFile(targetPath, 'utf8'))).toEqual({
        address,
        port,
        instanceId: body.containerInstanceId,
      });
      expect(body).not.toHaveProperty('port');
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(directory, { recursive: true, force: true });
    }
  });
});
