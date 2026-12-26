import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import net from 'node:net';
import http from 'node:http';
import { gunzipSync } from 'node:zlib';
import compression from 'compression';
import express from 'express';
import path from 'path';

import { createSseBoundaryTracker, registerOpenCodeProxy, writeSseChunkWithBackpressure } from './lib/opencode/proxy.js';
import { createNodeSessions } from './lib/nodes/sessions.js';

const listen = (app, host = '127.0.0.1') => new Promise((resolve, reject) => {
  const server = app.listen(0, host, () => resolve(server));
  server.once('error', reject);
});

const closeServer = (server) => new Promise((resolve, reject) => {
  if (!server) {
    resolve();
    return;
  }
  server.close((error) => {
    if (error) {
      reject(error);
      return;
    }
    resolve();
  });
});

const sendChunkedPost = (port, route, body, contentType) => new Promise((resolve, reject) => {
  const socket = net.connect(port, '127.0.0.1');
  const chunks = [];
  socket.setTimeout(5000, () => socket.destroy(new Error('Timed out waiting for proxy response')));
  socket.on('connect', () => {
    const payload = Buffer.from(body);
    socket.write([
      `POST ${route} HTTP/1.1`,
      `Host: 127.0.0.1:${port}`,
      'Connection: close',
      'Transfer-Encoding: chunked',
      ...(contentType ? [`Content-Type: ${contentType}`] : []),
      '',
      payload.length > 0 ? `${payload.length.toString(16)}\r\n${body}\r\n0\r\n\r\n` : '0\r\n\r\n',
    ].join('\r\n'));
  });
  socket.on('data', (chunk) => chunks.push(chunk));
  socket.on('error', reject);
  socket.on('end', () => {
    const response = Buffer.concat(chunks).toString('utf8');
    const headerEnd = response.indexOf('\r\n\r\n');
    if (headerEnd === -1) {
      reject(new Error('Proxy sent no response headers'));
      return;
    }
    let body = response.slice(headerEnd + 4);
    if (/\r\ntransfer-encoding: chunked\r\n/i.test(response.slice(0, headerEnd) + '\r\n')) {
      const decoded = [];
      let offset = 0;
      while (offset < body.length) {
        const lineEnd = body.indexOf('\r\n', offset);
        const size = Number.parseInt(body.slice(offset, lineEnd), 16);
        if (size === 0) break;
        decoded.push(body.slice(lineEnd + 2, lineEnd + 2 + size));
        offset = lineEnd + 2 + size + 2;
      }
      body = decoded.join('');
    }
    resolve({
      status: Number(response.slice(0, response.indexOf('\r\n')).split(' ')[1]),
      body,
    });
  });
});

describe('OpenCode proxy SSE forwarding', () => {
  let upstreamServer;
  let proxyServer;
  const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');

  afterEach(async () => {
    vi.restoreAllMocks();
    Object.defineProperty(process, 'platform', originalPlatform);
    await closeServer(proxyServer);
    await closeServer(upstreamServer);
    proxyServer = undefined;
    upstreamServer = undefined;
  });

  it('forwards event streams with nginx-safe headers', async () => {
    let seenAuthorization = null;

    const upstream = express();
    upstream.get('/api/event', (req, res) => {
      seenAuthorization = req.headers.authorization ?? null;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'private, max-age=0');
      res.setHeader('X-Upstream-Test', 'ok');
      res.write('data: {"ok":true}\n\n');
      res.end();
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;

    const app = express();
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({ Authorization: 'Bearer test-token' }),
      buildOpenCodeUrl: (requestPath) => `http://127.0.0.1:${upstreamPort}${requestPath}`,
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    const response = await fetch(`http://127.0.0.1:${proxyPort}/api/global/event`, {
      headers: { Accept: 'text/event-stream' },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(response.headers.get('cache-control')).toBe('no-cache, no-transform');
    expect(response.headers.get('x-accel-buffering')).toBe('no');
    expect(response.headers.get('x-upstream-test')).toBe('ok');
    expect(await response.text()).toBe('data: {"ok":true}\n\n');
    expect(seenAuthorization).toBe('Bearer test-token');
  });

  it('closes downstream SSE when the OpenCode upstream stalls despite proxy heartbeats', async () => {
    let stallTimeoutReads = 0;
    const upstream = express();
    upstream.get('/api/event', (_req, res) => {
      res.setHeader('Content-Type', 'text/event-stream');
      res.flushHeaders();
      setTimeout(() => res.write(':upstream-alive\n\n'), 20);
      setTimeout(() => res.write('data: still-alive\n\n'), 40);
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;

    const app = express();
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      SSE_HEARTBEAT_INTERVAL_MS: 5,
      getSseUpstreamStallTimeoutMs: () => {
        stallTimeoutReads += 1;
        return stallTimeoutReads <= 2 ? 1000 : 40;
      },
      getRuntime: () => ({
        openCodePort: upstreamPort,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `http://127.0.0.1:${upstreamPort}${requestPath}`,
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    const response = await fetch(`http://127.0.0.1:${proxyPort}/api/global/event`, {
      headers: { Accept: 'text/event-stream' },
      signal: AbortSignal.timeout(5000),
    });

    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).toContain(':heartbeat\n\n');
    expect(body).toContain(':upstream-alive\n\n');
    expect(body).toContain('data: still-alive\n\n');
    expect(stallTimeoutReads).toBeGreaterThanOrEqual(3);
  });

  it('answers when OpenCode refuses the stream with a body that never finishes', async () => {
    const upstream = express();
    upstream.get('/api/event', (_req, res) => {
      res.status(500).setHeader('Content-Type', 'application/json');
      res.write('{"error":');
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;

    const app = express();
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      getSseUpstreamStallTimeoutMs: () => 40,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `http://127.0.0.1:${upstreamPort}${requestPath}`,
      ensureOpenCodeApiPrefix: () => {},
    });
    proxyServer = await listen(app);

    const response = await fetch(`http://127.0.0.1:${proxyServer.address().port}/api/event`, {
      signal: AbortSignal.timeout(5000),
    });

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'OpenCode service unavailable' });
  });

  it('holds a request through OpenCode warmup and succeeds once ready (no 503/backoff)', async () => {
    const upstream = express();
    upstream.get('/api/config/providers', (_req, res) => {
      res.json({ ok: true });
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;

    const runtime = {
      openCodePort: upstreamPort,
      isOpenCodeReady: false,
      openCodeNotReadySince: 0,
      isRestartingOpenCode: false,
    };
    // OpenCode becomes ready shortly after the request arrives.
    setTimeout(() => { runtime.isOpenCodeReady = true; }, 200);

    const app = express();
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 5000,
      getRuntime: () => runtime,
      getOpenCodeAuthHeaders: () => ({ Authorization: 'Bearer test-token' }),
      buildOpenCodeUrl: (requestPath) => `http://127.0.0.1:${upstreamPort}${requestPath}`,
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    const response = await fetch(`http://127.0.0.1:${proxyPort}/api/config/providers`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it('returns 503 fast when OpenCode never becomes ready', async () => {
    const app = express();
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      // Zero grace → hold window collapses to nothing → fail fast.
      OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({
        openCodePort: 0,
        isOpenCodeReady: false,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `http://127.0.0.1:1${requestPath}`,
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    const response = await fetch(`http://127.0.0.1:${proxyPort}/api/config/providers`);
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ restarting: true });
  });

  it('logs safe API route templates and handler names on proxy failures', async () => {
    upstreamServer = await listen(express());
    const upstreamPort = upstreamServer.address().port;
    await closeServer(upstreamServer);
    upstreamServer = undefined;

    const app = express();
    registerOpenCodeProxy(app, {
      fs: {}, os: {}, path, OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({ openCodePort: upstreamPort, isOpenCodeReady: true, openCodeNotReadySince: 0, isRestartingOpenCode: false }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `http://127.0.0.1:${upstreamPort}${requestPath}`,
      getArchivedSessions: async () => ({}),
    });
    proxyServer = await listen(app);
    const base = `http://127.0.0.1:${proxyServer.address().port}`;
    const logs = [];
    const originalError = console.error;
    console.error = (...args) => logs.push(args.join(' '));
    try {
      for (const [url, method] of [
        ['/api/session/secret-123/message?token=secret-456', 'POST'],
        ['/api/session/secret-123/prompt?key=secret-456', 'POST'],
        ['/api/session?cursor=secret-789', 'GET'],
        ['/api/session/secret-123', 'GET'],
        ['/api/event?token=secret-456', 'GET'],
        ['/api/custom/secret-123?token=secret-456', 'GET'],
      ]) {
        const response = await fetch(`${base}${url}`, { method, signal: AbortSignal.timeout(2_000) });
        expect(response.status).toBe(503);
        await response.text();
      }
    } finally {
      console.error = originalError;
    }

    expect(logs).toEqual([
      '[proxy] OpenCode proxy error: method=POST route=/api/session/:sessionID/message function=onApiProxyError class=connection_refused message="connect ECONNREFUSED [address]"',
      '[proxy] OpenCode proxy error: method=POST route=/api/session/:sessionID/prompt function=onApiProxyError class=connection_refused message="connect ECONNREFUSED [address]"',
      '[proxy] OpenCode proxy error: method=GET route=/api/session function=forwardSanitizedSessionListRequest class=connection_refused message="fetch failed" cause="connect ECONNREFUSED [address]"',
      '[proxy] OpenCode proxy error: method=GET route=/api/session/:sessionID function=forwardSessionGetRequest class=connection_refused message="fetch failed" cause="connect ECONNREFUSED [address]"',
      '[proxy] OpenCode proxy error: method=GET route=/api/event function=forwardSseRequest class=connection_refused message="fetch failed" cause="connect ECONNREFUSED [address]"',
      '[proxy] OpenCode proxy error: method=GET route=/api/other function=onApiProxyError class=connection_refused message="connect ECONNREFUSED [address]"',
    ]);
    expect(JSON.stringify(logs)).not.toMatch(/secret|token|127\.0\.0\.1|cursor/);
  });

  it('does not copy an unexpected proxy error message into the local log', async () => {
    const upstream = express();
    upstream.get('/api/session', (_req, res) => res.json({ data: [], cursor: {} }));
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const app = express();
    registerOpenCodeProxy(app, {
      fs: {}, os: {}, path, OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({ openCodePort: upstreamPort, isOpenCodeReady: true, openCodeNotReadySince: 0, isRestartingOpenCode: false }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `http://127.0.0.1:${upstreamPort}${requestPath}`,
      mergeSpaceSessionList: () => { throw new Error('Bearer secret-123 /private/file'); },
    });
    proxyServer = await listen(app);
    const logs = [];
    const originalError = console.error;
    console.error = (...args) => logs.push(args.join(' '));
    try {
      const response = await fetch(`http://127.0.0.1:${proxyServer.address().port}/api/session`);
      expect(response.status).toBe(503);
    } finally {
      console.error = originalError;
    }
    expect(logs).toEqual([
      '[proxy] OpenCode proxy error: method=GET route=/api/session function=forwardSanitizedSessionListRequest class=error message="unavailable"',
    ]);
  });

  it('waits for drain when writing to a slow SSE response', async () => {
    const writes = [];
    const res = new EventEmitter();
    res.writableEnded = false;
    res.destroyed = false;
    res.write = (value) => {
      writes.push(value);
      return false;
    };
    const controller = new AbortController();

    const write = writeSseChunkWithBackpressure(res, Buffer.from('data: {"ok":true}\n\n'), controller.signal);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(writes).toHaveLength(1);

    res.emit('drain');

    await expect(write).resolves.toBe(true);
  });

  it('tracks whether a raw SSE stream is between event blocks', () => {
    const tracker = createSseBoundaryTracker();

    expect(tracker.isAtBoundary()).toBe(true);
    expect(tracker.observe(Buffer.from('id: evt-1\n'))).toBe(false);
    expect(tracker.observe(Buffer.from('data: {"ok"'))).toBe(false);
    expect(tracker.observe(Buffer.from(':true}\n'))).toBe(false);
    expect(tracker.observe(Buffer.from('\n'))).toBe(true);
    expect(tracker.observe(Buffer.from('data: next\r\n\r\n'))).toBe(true);
  });

  it('routes generic API requests through external OpenCode base URL', async () => {
    const upstream = express();
    upstream.get('/api/config/providers', (_req, res) => {
      res.json({ ok: true, source: 'external-host' });
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const externalBaseUrl = `http://127.0.0.1:${upstreamPort}`;

    const app = express();
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({
        openCodePort: 3902,
        openCodeBaseUrl: externalBaseUrl,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `${externalBaseUrl}${requestPath}`,
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    const response = await fetch(`http://127.0.0.1:${proxyPort}/api/config/providers`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, source: 'external-host' });
  });

  const startCredentialEchoProxy = async (authHeaders) => {
    const upstream = express();
    upstream.use('/api', (req, res) => {
      req.resume();
      req.on('end', () => {
        res.json({
          cookie: req.headers.cookie ?? null,
          authorization: req.headers.authorization ?? null,
          secFetchSite: req.headers['sec-fetch-site'] ?? null,
        });
      });
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const baseUrl = `http://127.0.0.1:${upstreamPort}`;

    const app = express();
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        openCodeBaseUrl: baseUrl,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => authHeaders,
      buildOpenCodeUrl: (requestPath) => `${baseUrl}${requestPath}`,
    });
    proxyServer = await listen(app);
    return proxyServer.address().port;
  };

  const clientCredentials = {
    cookie: 'oc_ui_session_3001=ui-session-secret',
    authorization: 'Bearer ui-client-token',
    'sec-fetch-site': 'cross-site',
  };

  it('keeps client credentials away from OpenCode and sends its configured authorization', async () => {
    const proxyPort = await startCredentialEchoProxy({ Authorization: 'Basic opencode-credential' });

    const response = await fetch(`http://127.0.0.1:${proxyPort}/api/config/providers`, { headers: clientCredentials });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      cookie: null,
      authorization: 'Basic opencode-credential',
      secFetchSite: null,
    });
  });

  it('sends no client authorization when OpenCode has none configured', async () => {
    const proxyPort = await startCredentialEchoProxy({});

    const response = await fetch(`http://127.0.0.1:${proxyPort}/api/config/providers`, { headers: clientCredentials });

    expect(await response.json()).toEqual({ cookie: null, authorization: null, secFetchSite: null });
  });

  it('keeps client credentials away from OpenCode on a request that expects 100-continue', async () => {
    const proxyPort = await startCredentialEchoProxy({ Authorization: 'Basic opencode-credential' });
    const body = JSON.stringify({ hello: 'world' });

    const data = await new Promise((resolve, reject) => {
      const request = http.request({
        host: '127.0.0.1',
        port: proxyPort,
        method: 'POST',
        path: '/api/session/abc/prompt',
        headers: {
          ...clientCredentials,
          expect: '100-continue',
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
        },
      }, (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => {
          try {
            resolve({ status: response.statusCode, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
          } catch (error) {
            reject(error);
          }
        });
      });
      request.on('error', reject);
      request.on('continue', () => request.end(body));
      request.setTimeout(5000, () => request.destroy(new Error('Timed out waiting for proxy response')));
    });

    expect(data.status).toBe(200);
    expect(data.json).toEqual({
      cookie: null,
      authorization: 'Basic opencode-credential',
      secFetchSite: null,
    });
  });

  it('lets the server compress an OpenCode response for a client that accepts it', async () => {
    const catalog = { models: Array.from({ length: 500 }, (_, index) => ({ id: `model-${index}`, tools: true })) };
    const asked = [];
    const upstream = express();
    upstream.get('/api/model', (req, res) => {
      asked.push(req.headers['accept-encoding']);
      res.json(catalog);
    });
    upstreamServer = await listen(upstream);
    const baseUrl = `http://127.0.0.1:${upstreamServer.address().port}`;
    const app = express();
    app.use(compression({ threshold: 1024 }));
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({
        openCodePort: upstreamServer.address().port,
        openCodeBaseUrl: baseUrl,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `${baseUrl}${requestPath}`,
      ensureOpenCodeApiPrefix: () => {},
    });
    proxyServer = await listen(app);
    const read = (headers) => new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port: proxyServer.address().port, path: '/api/model', headers }, (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => resolve({ encoding: response.headers['content-encoding'], body: Buffer.concat(chunks) }));
      }).on('error', reject);
    });

    const zipped = await read({ 'accept-encoding': 'gzip' });
    expect(zipped.encoding).toBe('gzip');
    expect(JSON.parse(gunzipSync(zipped.body).toString('utf8'))).toEqual(catalog);
    for (const headers of [{}, { 'accept-encoding': 'identity' }]) {
      const plain = await read(headers);
      expect(plain.encoding).toBeUndefined();
      expect(JSON.parse(plain.body.toString('utf8'))).toEqual(catalog);
    }
    expect(asked).toEqual(['identity', 'identity', 'identity']);
  });

  it('replays parsed urlencoded bodies to generic API proxy requests', async () => {
    const upstream = express();
    upstream.post('/api/form', express.urlencoded({ extended: true }), (req, res) => {
      res.json({ body: req.body });
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const externalBaseUrl = `http://127.0.0.1:${upstreamPort}`;

    const app = express();
    app.use('/api', express.urlencoded({ extended: true }));
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        openCodeBaseUrl: externalBaseUrl,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `${externalBaseUrl}${requestPath}`,
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    const response = await fetch(`http://127.0.0.1:${proxyPort}/api/form`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ messageID: 'msg_1' }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ body: { messageID: 'msg_1' } });
  });

  it('replays parsed JSON bodies to generic API proxy requests', async () => {
    const upstream = express();
    upstream.post('/api/session/abc/prompt', express.json(), (req, res) => {
      res.json({
        body: req.body,
        authorization: req.headers.authorization,
        contentLength: req.headers['content-length'],
      });
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const externalBaseUrl = `http://127.0.0.1:${upstreamPort}`;

    const app = express();
    app.use('/api', express.json());
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        openCodeBaseUrl: externalBaseUrl,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({ Authorization: 'Bearer replay-token' }),
      buildOpenCodeUrl: (requestPath) => `${externalBaseUrl}${requestPath}`,
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    const payload = { messageID: 'msg_1', parts: [{ type: 'text', text: 'hello' }] };
    const response = await fetch(`http://127.0.0.1:${proxyPort}/api/session/abc/prompt`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });

    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.body).toEqual(payload);
    expect(data.authorization).toBe('Bearer replay-token');
    expect(Number(data.contentLength)).toBeGreaterThan(0);
  });

  it('forwards an unparsed chunked prompt body to OpenCode', async () => {
    const upstream = express();
    upstream.post('/api/session/abc/prompt', express.json(), (req, res) => {
      res.json({
        body: req.body,
        transferEncoding: req.headers['transfer-encoding'] ?? null,
        contentLength: req.headers['content-length'] ?? null,
      });
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;

    const app = express();
    app.use('/api', express.urlencoded({ extended: true }));
    registerOpenCodeProxy(app, {
      fs: {},
      OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `http://127.0.0.1:${upstreamPort}${requestPath}`,
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    const payload = { parts: [{ type: 'text', text: 'hello' }] };
    const response = await sendChunkedPost(proxyPort, '/api/session/abc/prompt', JSON.stringify(payload), 'application/json');

    expect(response.status).toBe(200);
    const data = JSON.parse(response.body);
    expect(data.body).toEqual(payload);
    expect(data.transferEncoding).toBe('chunked');
    expect(data.contentLength).toBeNull();
  });

  it('replays parsed chunked JSON bodies with a single framing header', async () => {
    const upstream = express();
    upstream.post('/api/session/abc/model', express.json(), (req, res) => {
      res.json({
        body: req.body,
        transferEncoding: req.headers['transfer-encoding'] ?? null,
        contentLength: req.headers['content-length'],
      });
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const externalBaseUrl = `http://127.0.0.1:${upstreamPort}`;

    const app = express();
    app.use('/api', express.json());
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        openCodeBaseUrl: externalBaseUrl,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `${externalBaseUrl}${requestPath}`,
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    // A stream body has no known length, so fetch sends it chunked, the way a
    // reverse proxy such as a tunnel forwards a browser request.
    const payload = { model: { providerID: 'anthropic', id: 'claude-sonnet-5' } };
    const response = await fetch(`http://127.0.0.1:${proxyPort}/api/session/abc/model`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: new Blob([JSON.stringify(payload)]).stream(),
      duplex: 'half',
    });

    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.body).toEqual(payload);
    expect(data.transferEncoding).toBeNull();
    expect(Number(data.contentLength)).toBe(JSON.stringify(payload).length);
  });

  it('forwards an empty chunked request with one framing header', async () => {
    const upstream = express();
    upstream.post('/api/session/abc/interrupt', (req, res) => {
      res.json({
        transferEncoding: req.headers['transfer-encoding'] ?? null,
        contentLength: req.headers['content-length'] ?? null,
      });
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const externalBaseUrl = `http://127.0.0.1:${upstreamPort}`;

    const app = express();
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        openCodeBaseUrl: externalBaseUrl,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `${externalBaseUrl}${requestPath}`,
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    // A tunnel sends the terminal chunk with no content-length or content-type.
    const response = await sendChunkedPost(proxyPort, '/api/session/abc/interrupt', '');

    expect(response.status).toBe(200);
    const data = JSON.parse(response.body);
    const framings = [data.transferEncoding !== null, data.contentLength !== null].filter(Boolean);
    expect(framings).toHaveLength(1);
  });

  it.each([
    ['win32', ''],
    ['win32', '&directory=%2Flink%2Frepo'],
    ['linux', ''],
    ['linux', '&directory=%2Flink%2Frepo'],
  ])('sanitizes session pages and forwards query params (%s, %s)', async (platform, directoryQuery) => {
    Object.defineProperty(process, 'platform', { value: platform, configurable: true });
    let seenQuery = null;
    let seenAuth = null;

    const upstream = express();
    upstream.get('/api/session', (req, res) => {
      seenQuery = req.query;
      seenAuth = req.headers.authorization ?? null;
      res.setHeader('X-Next-Cursor', '123');
      res.json({
        data: [
          {
            id: 'ses_1',
            projectID: 'proj_1',
            location: { directory: '/repo/app', workspaceID: 'ws_1' },
            subpath: 'app',
            parentID: 'ses_parent',
            title: 'Alpha',
            agent: 'build',
            model: { id: 'gpt-5', providerID: 'openai', variant: 'default' },
            time: { created: 1, updated: 2, archived: 3 },
            cost: 7,
            tokens: { input: 10, output: 20 },
            outcome: 'succeeded',
            fork: { sessionID: 'ses_source', boundary: { type: 'through' } },
            metadata: { openchamber: { kind: 'review', originalSessionID: 'ses_original' } },
            permissions: [{ action: 'deny', resources: ['*'] }],
            revert: { messageID: 'msg_1', partID: 'part_1', snapshot: 'abc123', files: ['a.ts'] },
          },
        ],
        cursor: { next: '123' },
      });
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const externalBaseUrl = `http://127.0.0.1:${upstreamPort}`;

    const app = express();
    registerOpenCodeProxy(app, {
      fs: {
        promises: {
          realpath: async (value) => value === '/link/repo' ? '/real/repo' : value,
        },
      },
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        openCodeBaseUrl: externalBaseUrl,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({ Authorization: 'Bearer session-token' }),
      buildOpenCodeUrl: (requestPath) => `${externalBaseUrl}${requestPath}`,
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    const response = await fetch(`http://127.0.0.1:${proxyPort}/api/session?archived=false&limit=1&cursor=99&roots=true${directoryQuery}`);

    expect(response.status).toBe(200);
    expect(response.headers.get('x-next-cursor')).toBe('123');
    expect(seenAuth).toBe('Bearer session-token');
    const expectedQuery = {
      archived: 'false',
      limit: '1',
      cursor: '99',
      roots: 'true',
    };
    if (directoryQuery) expectedQuery.directory = '/real/repo';
    expect(seenQuery).toEqual(expectedQuery);

    // The heavy parts of a revert and the per-session permission ruleset are
    // dropped; everything the list view reads survives.
    await expect(response.json()).resolves.toEqual({
      data: [
        {
          id: 'ses_1',
          projectID: 'proj_1',
          location: { directory: '/repo/app', workspaceID: 'ws_1' },
          subpath: 'app',
          parentID: 'ses_parent',
          title: 'Alpha',
          agent: 'build',
          model: { id: 'gpt-5', providerID: 'openai', variant: 'default' },
          time: { created: 1, updated: 2, archived: 3 },
          cost: 7,
          tokens: { input: 10, output: 20 },
          outcome: 'succeeded',
          fork: { sessionID: 'ses_source', boundary: { type: 'through' } },
          metadata: { openchamber: { kind: 'review', originalSessionID: 'ses_original' } },
          revert: { messageID: 'msg_1', partID: 'part_1' },
        },
      ],
      cursor: { next: '123' },
    });
  });

  it.each([
    [200, { data: [], cursor: {} }],
    [503, { error: 'Upstream unavailable' }],
  ])('preserves Windows global list status and empty/error payload (%s)', async (status, payload) => {
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    const upstream = express();
    upstream.get('/api/session', (_req, res) => res.status(status).json(payload));
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const baseUrl = `http://127.0.0.1:${upstreamPort}`;
    const app = express();
    registerOpenCodeProxy(app, {
      fs: {},
      OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        openCodeBaseUrl: baseUrl,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `${baseUrl}${requestPath}`,
    });
    proxyServer = await listen(app);
    const response = await fetch(`http://127.0.0.1:${proxyServer.address().port}/api/session?limit=1`);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(payload);
  });

  it('sanitizes session list responses without sanitizing session detail responses', async () => {
    let seenListQuery = null;

    const upstream = express();
    upstream.get('/api/session', (req, res) => {
      seenListQuery = req.query;
      res.json({
        data: [
          {
            id: 'ses_1',
            location: { directory: '/repo/app' },
            title: 'Alpha',
            time: { created: 1, updated: 2 },
            metadata: { custom: { value: 'kept' } },
            permissions: [{ action: 'deny', resources: ['*'] }],
            revert: { messageID: 'msg_1', partID: 'part_1', snapshot: 'abc123', files: ['a.ts'] },
          },
        ],
        cursor: {},
      });
    });
    upstream.get('/api/session/abc', (_req, res) => {
      res.json({
        id: 'abc',
        location: { directory: '/repo/app' },
        title: 'Detail',
        revert: { messageID: 'msg_1', snapshot: 'abc123', files: ['a.ts'] },
      });
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const externalBaseUrl = `http://127.0.0.1:${upstreamPort}`;

    const app = express();
    registerOpenCodeProxy(app, {
      fs: {
        promises: {
          realpath: async (value) => value === '/link/repo' ? '/real/repo' : value,
        },
      },
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        openCodeBaseUrl: externalBaseUrl,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `${externalBaseUrl}${requestPath}`,
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    const listResponse = await fetch(`http://127.0.0.1:${proxyPort}/api/session?directory=%2Flink%2Frepo`);

    expect(listResponse.status).toBe(200);
    expect(seenListQuery).toMatchObject({ directory: '/real/repo' });
    await expect(listResponse.json()).resolves.toEqual({
      data: [
        {
          id: 'ses_1',
          location: { directory: '/repo/app' },
          title: 'Alpha',
          time: { created: 1, updated: 2 },
          metadata: { custom: { value: 'kept' } },
          revert: { messageID: 'msg_1', partID: 'part_1' },
        },
      ],
      cursor: {},
    });

    const detailResponse = await fetch(`http://127.0.0.1:${proxyPort}/api/session/abc`);

    expect(detailResponse.status).toBe(200);
    await expect(detailResponse.json()).resolves.toEqual({
      id: 'abc',
      location: { directory: '/repo/app' },
      title: 'Detail',
      revert: { messageID: 'msg_1', snapshot: 'abc123', files: ['a.ts'] },
    });
  });

  it('shells message pages only for clients that ask, and never a single message', async () => {
    const message = {
      id: 'msg_1',
      type: 'assistant',
      time: { created: 1 },
      content: [{
        type: 'tool',
        id: 'call_1',
        name: 'read',
        time: { created: 1, completed: 2 },
        state: { status: 'completed', input: { path: 'a.ts' }, content: [{ type: 'text', text: 'file body' }], metadata: {} },
      }],
    };
    const upstream = express();
    const limits = [];
    upstream.get('/api/session/ses_1/message', (req, res) => {
      limits.push(req.query.limit);
      const data = req.query.limit === '200'
        ? Array.from({ length: 200 }, (_, index) => ({ id: `msg_${200 - index}`, type: index % 12 === 0 ? 'user' : 'assistant' }))
        : [message];
      res.json({ data, cursor: {} });
    });
    upstream.get('/api/session/ses_1/message/msg_1', (_req, res) => res.json(message));
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const externalBaseUrl = `http://127.0.0.1:${upstreamPort}`;

    const app = express();
    registerOpenCodeProxy(app, {
      fs: { promises: { realpath: async (value) => value } },
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        openCodeBaseUrl: externalBaseUrl,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `${externalBaseUrl}${requestPath}`,
    });
    proxyServer = await listen(app);
    const base = `http://127.0.0.1:${proxyServer.address().port}`;
    const asking = { 'x-openchamber-part-shells': 'v1' };

    const shelled = await (await fetch(`${base}/api/session/ses_1/message?limit=50`, { headers: asking })).json();
    expect(shelled.data[0].content[0].state).toEqual({
      status: 'completed',
      input: { path: 'a.ts' },
      content: [{ type: 'text', text: '' }],
      metadata: { openchamberContentShell: { chars: 9 } },
    });

    const plain = await (await fetch(`${base}/api/session/ses_1/message?limit=50`)).json();
    expect(plain).toEqual({ data: [message], cursor: {} });

    const cold = await (await fetch(`${base}/api/session/ses_1/message?limit=200`, { headers: { 'x-openchamber-part-shells': 'v1,cold-window' } })).json();
    expect(cold.data).toHaveLength(109);
    expect(cold.openchamberColdWindow).toBe(true);
    expect(limits).toEqual(['50', '50', '200']);

    const single = await (await fetch(`${base}/api/session/ses_1/message/msg_1`, { headers: asking })).json();
    expect(single).toEqual(message);
  });

  it('folds OpenChamber-owned archive state and metadata onto sessions it serves', async () => {
    const upstream = express();
    upstream.get('/api/session', (_req, res) => {
      res.json({
        data: [
          { id: 'ses_1', location: { directory: '/repo/app' }, title: 'Alpha', time: { created: 1, updated: 2 }, metadata: { fromOpenCode: true, shared: 'theirs', removed: 'stale' } },
          { id: 'ses_2', location: { directory: '/repo/app' }, title: 'Beta', time: { created: 1, updated: 3, archived: 999 }, metadata: { openchamber: { reviewSessionID: 'ses_old' } } },
          { id: 'ses_3', metadata: { untouched: true } },
        ],
        cursor: {},
      });
    });
    upstream.get('/api/session/ses_1', (_req, res) => {
      res.json({ id: 'ses_1', location: { directory: '/repo/app' }, title: 'Alpha', metadata: { fromOpenCode: true, shared: 'theirs', removed: 'stale' } });
    });
    upstream.get('/api/session/ses_2', (_req, res) => {
      res.json({ id: 'ses_2', metadata: { openchamber: { reviewSessionID: 'ses_old' } } });
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const externalBaseUrl = `http://127.0.0.1:${upstreamPort}`;

    const app = express();
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        openCodeBaseUrl: externalBaseUrl,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `${externalBaseUrl}${requestPath}`,
      getArchivedSessions: async () => ({ ses_1: 4242 }),
      getStoredSessionState: async () => ({
        metadata: {
          ses_1: { fromOpenCode: true, openchamber: { goal: { status: 'active' } }, shared: 'ours' },
          ses_2: {},
        },
        modes: new Map(),
      }),
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    const list = await (await fetch(`http://127.0.0.1:${proxyPort}/api/session`)).json();
    // The seeded metadata includes unchanged upstream fields but excludes
    // deleted keys. Empty metadata is authoritative too.
    expect(list.data[0]).toMatchObject({
      id: 'ses_1',
      time: { created: 1, updated: 2, archived: 4242 },
      metadata: { fromOpenCode: true, shared: 'ours', openchamber: { goal: { status: 'active' } } },
    });
    expect(list.data[0].metadata).not.toHaveProperty('removed');
    expect(list.data[1].metadata).toEqual({});
    expect(list.data[2].metadata).toEqual({ untouched: true });
    // The archive file does not mention ses_2, so the stamp OpenCode carries
    // (a session migrated from v1) stays as it is.
    expect(list.data[1].time).toEqual({ created: 1, updated: 3, archived: 999 });

    const detail = await (await fetch(`http://127.0.0.1:${proxyPort}/api/session/ses_1`)).json();
    expect(detail).toMatchObject({
      id: 'ses_1',
      time: { archived: 4242 },
      metadata: { fromOpenCode: true, shared: 'ours', openchamber: { goal: { status: 'active' } } },
    });
    expect(detail.metadata).not.toHaveProperty('removed');
    const cleared = await (await fetch(`http://127.0.0.1:${proxyPort}/api/session/ses_2`)).json();
    expect(cleared.metadata).toEqual({});
  });

  it('shows the permission mode saved before modes lived on sessions, unless the session has its own', async () => {
    const sessions = [
      { id: 'ses_old', time: { created: 1, updated: 2 }, metadata: { kept: true } },
      { id: 'ses_own', time: { created: 1, updated: 3 }, metadata: { permissions: { mode: 'ask' } } },
      { id: 'ses_plain', time: { created: 1, updated: 4 } },
    ];
    const upstream = express();
    upstream.get('/api/session', (_req, res) => res.json({ data: sessions, cursor: {} }));
    upstream.get('/api/session/ses_old', (_req, res) => res.json(sessions[0]));
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const externalBaseUrl = `http://127.0.0.1:${upstreamPort}`;

    const app = express();
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        openCodeBaseUrl: externalBaseUrl,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `${externalBaseUrl}${requestPath}`,
      getStoredSessionState: async () => ({ metadata: {}, modes: new Map([['ses_old', 'auto'], ['ses_own', 'auto']]) }),
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    const list = await (await fetch(`http://127.0.0.1:${proxyPort}/api/session`)).json();
    expect(list.data.map((session) => session.metadata)).toEqual([
      { kept: true, permissions: { mode: 'auto' } },
      { permissions: { mode: 'ask' } },
      undefined,
    ]);
    expect(list.data.map((session) => session.time.updated)).toEqual([2, 3, 4]);

    const detail = await (await fetch(`http://127.0.0.1:${proxyPort}/api/session/ses_old`)).json();
    expect(detail.metadata).toEqual({ kept: true, permissions: { mode: 'auto' } });
  });

  it('serves turns that ended before the unread baseline as seen', async () => {
    const upstream = express();
    upstream.get('/api/session', (_req, res) => {
      res.json({
        data: [
          { id: 'ses_old', time: { created: 1, updated: 2, idle: 100 } },
          { id: 'ses_new', time: { created: 1, updated: 3, idle: 900, viewed: 50 } },
        ],
        cursor: {},
      });
    });
    upstream.get('/api/session/ses_old', (_req, res) => {
      res.json({ id: 'ses_old', time: { created: 1, updated: 2, idle: 100 } });
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const externalBaseUrl = `http://127.0.0.1:${upstreamPort}`;

    const app = express();
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        openCodeBaseUrl: externalBaseUrl,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `${externalBaseUrl}${requestPath}`,
      getUnreadBaseline: async () => 500,
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    const list = await (await fetch(`http://127.0.0.1:${proxyPort}/api/session`)).json();
    expect(list.data[0].time).toEqual({ created: 1, updated: 2, idle: 100, viewed: 100 });
    expect(list.data[1].time).toEqual({ created: 1, updated: 3, idle: 900, viewed: 50 });
    const detail = await (await fetch(`http://127.0.0.1:${proxyPort}/api/session/ses_old`)).json();
    expect(detail.time.viewed).toBe(100);
  });

  it('returns hub sessions over HTTP before a slow machine answers, then serves its bounded slice', async () => {
    const machine = '123456abcdef';
    let reach = 'checking';
    const slow = Promise.withResolvers();
    const ready = Promise.withResolvers();
    const rows = (prefix, count) => Array.from({ length: count }, (_, i) => ({ id: `${prefix}${i}`, location: { directory: '/repo' } }));
    const sessions = createNodeSessions({
      host: {
        known: async () => [{ id: machine, name: 'machine' }], want() {}, isBlocked: () => false,
        liveOf: () => ({ reach, projects: [], route: null }),
        request: async () => { await slow.promise; return { status: 200, body: Readable.from([JSON.stringify({ data: rows('remote', 100), cursor: { next: 'older' } })]) }; },
      },
      readHubProjects: async () => [], hubHolds: async () => false, onListChange: () => ready.resolve(),
    });
    const upstream = express();
    upstream.get('/api/session', (req, res) => res.json({ data: rows('hub', Number(req.query.limit)), cursor: { next: 'hub-older' } }));
    upstreamServer = await listen(upstream);
    const app = express();
    registerOpenCodeProxy(app, {
      fs: {}, os: {}, path, OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({ openCodePort: upstreamServer.address().port, isOpenCodeReady: true }),
      buildOpenCodeUrl: (route) => `http://127.0.0.1:${upstreamServer.address().port}${route}`,
      getOpenCodeAuthHeaders: () => ({}),
      machineAwareHostLimit: sessions.hostPageLimit, mergeSpaceSessionList: sessions.mergeSessionList,
    });
    proxyServer = await listen(app);
    const page = (limit, headers = {}) => fetch(`http://127.0.0.1:${proxyServer.address().port}/api/session?limit=${limit}`, { headers }).then((res) => res.json());
    try {
      expect((await page(20)).nodes[0].reach).toBe('checking');
      reach = 'online';
      const first = await page(20);
      expect(first.data.map(({ id }) => id)).toEqual(rows('hub', 20).map(({ id }) => id));
      expect(first.nodes[0].state).toBe('unknown');
    } finally { slow.resolve(); }
    await ready.promise;
    const head = await page(20);
    expect(head.data).toHaveLength(20);
    expect(head.data.filter(({ id }) => id.startsWith('remote'))).toHaveLength(10);
    expect(head.cursor.next).toBe('hub-older');
    expect(head.nodes[0].clipped).toBe(true);
    const slice = await page(100, { 'x-openchamber-machine-head': machine });
    expect(slice.data).toHaveLength(100);
    expect(slice.data[99]).toMatchObject({ id: 'remote99', location: { directory: `/nodes/${machine}/repo` } });
    expect(slice.nodes[0].state).toBe('partial');
    expect(slice.nodes[0].clipped).toBeUndefined();
    expect(slice.cursor).toEqual({});
  });

  it('ends the session list with its last page instead of offering an empty one', async () => {
    const all = Array.from({ length: 5 }, (_, index) => ({ id: `ses_${index}`, location: { directory: '/repo' } }));
    const hidden = new Set(['ses_1']);
    const requests = [];
    const upstream = express();
    upstream.get('/api/session', (req, res) => {
      requests.push(req.url);
      const start = req.query.cursor ? Number(req.query.cursor) : 0;
      const data = all.slice(start, start + Number(req.query.limit ?? 50));
      const cursor = { previous: 'p' };
      if (data.length > 0) cursor.next = String(start + data.length);
      res.json({ data, cursor });
    });
    upstreamServer = await listen(upstream);
    const app = express();
    registerOpenCodeProxy(app, {
      fs: {}, os: {}, path, OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({ openCodePort: upstreamServer.address().port, isOpenCodeReady: true }),
      buildOpenCodeUrl: (route) => `http://127.0.0.1:${upstreamServer.address().port}${route}`,
      getOpenCodeAuthHeaders: () => ({}), ensureOpenCodeApiPrefix() {},
      hiddenSessions: { filterSessionList: (payload) => ({ ...payload, data: payload.data.filter(({ id }) => !hidden.has(id)) }), filterActive: (payload) => payload },
    });
    proxyServer = await listen(app);
    const read = async (query) => (await fetch(`http://127.0.0.1:${proxyServer.address().port}/api/session${query}`)).json();
    const walk = async (limit) => {
      const ids = [];
      let cursor;
      do {
        const page = await read(`?limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`);
        ids.push(...page.data.map(({ id }) => id));
        cursor = page.cursor.next;
      } while (cursor);
      return ids;
    };

    expect(await walk(2)).toEqual(['ses_0', 'ses_2', 'ses_3', 'ses_4']);
    expect(requests).toHaveLength(3);
    expect(await walk(50)).toEqual(['ses_0', 'ses_2', 'ses_3', 'ses_4']);
    expect(requests).toHaveLength(4);
    expect((await read('?limit=2')).cursor).toEqual({ previous: 'p', next: '2' });
    expect((await read('')).cursor.next).toBe('5');
  });

  it('hands the first page of the session list to the spaces merge, and later pages not', async () => {
    const upstream = express();
    const limits = [];
    upstream.get('/api/session', (req, res) => {
      limits.push(req.query.limit);
      res.json({ data: [{ id: 'h1', location: { directory: '/repo' }, title: 'host', permissions: {} }], cursor: { next: req.query.cursor ? undefined : 'p2' } });
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const merges = [];
    const app = express();
    registerOpenCodeProxy(app, {
      fs: {}, os: {}, path, OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({ openCodePort: upstreamPort, isOpenCodeReady: true, openCodeNotReadySince: 0, isRestartingOpenCode: false }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `http://127.0.0.1:${upstreamPort}${requestPath}`,
      machineAwareHostLimit: (limit) => limit - 1,
      mergeSpaceSessionList: async (payload, limit) => {
        expect(limit).toBe(50);
        merges.push(payload);
        return { ...payload, data: [...payload.data, { id: 's1', location: { directory: '/spaces/a1b2c3d4e5f6/repo' } }], spaces: [{ id: 'a1b2c3d4e5f6', state: 'complete', sessions: 1 }] };
      },
    });
    proxyServer = await listen(app);
    const base = `http://127.0.0.1:${proxyServer.address().port}`;

    const first = await (await fetch(`${base}/api/session?limit=50`)).json();
    expect(first.data.map((item) => item.id)).toEqual(['h1', 's1']);
    expect(first.spaces).toEqual([{ id: 'a1b2c3d4e5f6', state: 'complete', sessions: 1 }]);
    // The merge sees the host's list already sanitized.
    expect(merges[0].data[0]).not.toHaveProperty('permissions');
    const second = await (await fetch(`${base}/api/session?limit=50&cursor=p2`)).json();
    expect(second.data.map((item) => item.id)).toEqual(['h1']);
    expect(second.spaces).toBeUndefined();
    // A list scoped to one directory, as the sidebar reads per project, is the host's alone.
    const scoped = await (await fetch(`${base}/api/session?limit=50&directory=${encodeURIComponent('/repo')}`)).json();
    expect(scoped.data.map((item) => item.id)).toEqual(['h1']);
    expect(scoped.spaces).toBeUndefined();
    const scopedByHeader = await (await fetch(`${base}/api/session?limit=50`, { headers: { 'x-opencode-directory': '/repo' } })).json();
    expect(scopedByHeader.spaces).toBeUndefined();
    expect(merges).toHaveLength(1);
    expect(limits).toEqual(['49', '50', '50', '50']);
  });

  it('leaves host children out of a roots-only list and keeps the full list of each space', async () => {
    const upstream = express();
    upstream.get('/api/session', (_req, res) => res.json({ data: [
      { id: 'root', location: { directory: '/repo' } },
      { id: 'worker', location: { directory: '/repo' }, metadata: { openchamber: { kind: 'operator-child', parentID: 'root' } } },
      { id: 'archived-worker', location: { directory: '/repo' }, time: { created: 1, updated: 2, archived: 3 }, metadata: { openchamber: { kind: 'operator-child', parentID: 'root' } } },
      { id: 'overlay-worker', location: { directory: '/repo' }, time: { created: 1, updated: 2 }, metadata: { openchamber: { kind: 'operator-child', parentID: 'root' } } },
      { id: 'null-archived-worker', location: { directory: '/repo' }, time: { created: 1, updated: 2, archived: null }, metadata: { openchamber: { kind: 'operator-child', parentID: 'root' } } },
      { id: 'restored-worker', location: { directory: '/repo' }, time: { created: 1, updated: 2, archived: 0 }, metadata: { openchamber: { kind: 'operator-child', parentID: 'root' } } },
      { id: 'null-time-worker', location: { directory: '/repo' }, time: null, metadata: { openchamber: { kind: 'operator-child', parentID: 'root' } } },
      { id: 'sub', parentID: 'root', location: { directory: '/repo' } },
    ], cursor: {} }));
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const app = express();
    registerOpenCodeProxy(app, {
      fs: {}, os: {}, path, OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({ openCodePort: upstreamPort, isOpenCodeReady: true, openCodeNotReadySince: 0, isRestartingOpenCode: false }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `http://127.0.0.1:${upstreamPort}${requestPath}`,
      getArchivedSessions: async () => ({ 'overlay-worker': 7 }),
      mergeSpaceSessionList: async (payload) => ({ ...payload, data: [...payload.data, { id: 'space-sub', parentID: 's1', location: { directory: '/spaces/a1b2c3d4e5f6/repo' } }] }),
    });
    proxyServer = await listen(app);
    const base = `http://127.0.0.1:${proxyServer.address().port}`;

    const roots = await (await fetch(`${base}/api/session?limit=50`, { headers: { 'x-openchamber-roots-only': '1' } })).json();
    // An archived linked child stays: no later list demands it, so dropping it
    // here would make it unreachable from the Archive. The overlay-only stamp
    // counts too: the owned archive state applies before the filter reads it.
    expect(roots.data.map((item) => item.id)).toEqual(['root', 'archived-worker', 'overlay-worker', 'space-sub']);
    expect(roots.data.find((item) => item.id === 'overlay-worker').time.archived).toBe(7);
    // A null archived stamp on one record filters per record, never whole-page.
    expect(roots.data.map((item) => item.id)).not.toContain('null-archived-worker');
    // A null time on one record filters per record too, never whole-page.
    expect(roots.data.map((item) => item.id)).not.toContain('null-time-worker');
    // A restored (falsy) archive stamp is active, so the child stays filtered out.
    expect(roots.data.map((item) => item.id)).not.toContain('restored-worker');
    expect(roots.cursor).toEqual({});
    const all = await (await fetch(`${base}/api/session?limit=50`)).json();
    expect(all.data.map((item) => item.id)).toEqual(['root', 'worker', 'archived-worker', 'overlay-worker', 'null-archived-worker', 'restored-worker', 'null-time-worker', 'sub', 'space-sub']);
  });

  it('writes the events of isolated spaces into the global event stream between the upstream\'s blocks', async () => {
    const upstream = express();
    let upstreamRes = null;
    upstream.get('/api/event', (req, res) => {
      res.setHeader('Content-Type', 'text/event-stream');
      res.flushHeaders();
      res.write('data: {"id":"h1","type":"host"}\n\n');
      upstreamRes = res;
      req.on('close', () => { upstreamRes = null; });
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const subscribers = new Set();
    const spaceEventHub = {
      subscribeEvent: (subscriber, options) => {
        const entry = { subscriber, options };
        subscribers.add(entry);
        return () => subscribers.delete(entry);
      },
    };
    const app = express();
    registerOpenCodeProxy(app, {
      fs: {}, os: {}, path, OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({ openCodePort: upstreamPort, isOpenCodeReady: true, openCodeNotReadySince: 0, isRestartingOpenCode: false }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `http://127.0.0.1:${upstreamPort}${requestPath}`,
      spaceEventHub,
    });
    proxyServer = await listen(app);
    const base = `http://127.0.0.1:${proxyServer.address().port}`;

    // A stream scoped by the directory header is the host's alone: no subscription for it.
    const scopedController = new AbortController();
    const scoped = await fetch(`${base}/api/event`, { headers: { Accept: 'text/event-stream', 'x-opencode-directory': '/repo' }, signal: scopedController.signal });
    expect(scoped.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(subscribers.size).toBe(0);
    scopedController.abort();

    const controller = new AbortController();
    const response = await fetch(`${base}/api/global/event`, { headers: { Accept: 'text/event-stream' }, signal: controller.signal });
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    const readUntil = async (needle) => {
      while (!text.includes(needle)) {
        const { value, done } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
      }
    };
    await readUntil('"h1"');
    expect(subscribers.size).toBe(1);
    const [{ subscriber, options }] = subscribers;
    expect(options).toEqual({ remotes: true });
    // A host event of the hub is not written twice; a space event is written as one block.
    subscriber({ spaceId: null, nodeId: null, payload: { id: 'x', type: 'host-from-hub' } });
    subscriber({ spaceId: 'a1b2c3d4e5f6', nodeId: null, payload: { id: 's1', type: 'session.execution.started', location: { directory: '/spaces/a1b2c3d4e5f6/repo' } } });
    await readUntil('"s1"');
    expect(text).toBe('data: {"id":"h1","type":"host"}\n\ndata: {"id":"s1","type":"session.execution.started","location":{"directory":"/spaces/a1b2c3d4e5f6/repo"}}\n\n');
    // Half a block of the host's holds a space event back until the block is whole.
    upstreamRes.write('data: {"id":"h2",');
    await readUntil('"h2"');
    subscriber({ spaceId: 'a1b2c3d4e5f6', nodeId: null, payload: { id: 's2', type: 'session.execution.succeeded' } });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(text).not.toContain('"s2"');
    upstreamRes.write('"type":"host"}\n\n');
    await readUntil('"s2"');
    expect(text.endsWith('data: {"id":"h2","type":"host"}\n\ndata: {"id":"s2","type":"session.execution.succeeded"}\n\n')).toBe(true);
    controller.abort();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(subscribers.size).toBe(0);
  });

  it('forwards unparsed SDK JSON bodies to generic API proxy requests', async () => {
    const upstream = express();
    upstream.post('/api/session/abc/revert', express.json(), (req, res) => {
      res.json({
        body: req.body,
        contentLength: req.headers['content-length'],
      });
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const externalBaseUrl = `http://127.0.0.1:${upstreamPort}`;

    const app = express();
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        openCodeBaseUrl: externalBaseUrl,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `${externalBaseUrl}${requestPath}`,
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    const payload = { messageID: 'msg_1' };
    const response = await fetch(`http://127.0.0.1:${proxyPort}/api/session/abc/revert`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });

    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.body).toEqual(payload);
    expect(Number(data.contentLength)).toBeGreaterThan(0);
  });

  it('uses the long proxy timeout budget for slow upstream responses', async () => {
    const upstream = express();
    upstream.get('/api/slow', (_req, _res) => {
      // Leave the response open so the proxy timeout path is exercised.
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const externalBaseUrl = `http://127.0.0.1:${upstreamPort}`;

    const app = express();
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      LONG_REQUEST_TIMEOUT_MS: 50,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        openCodeBaseUrl: externalBaseUrl,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `${externalBaseUrl}${requestPath}`,
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    const response = await fetch(`http://127.0.0.1:${proxyPort}/api/slow`, {
      signal: AbortSignal.timeout(2000),
    });

    expect(response.status).toBe(504);
    await expect(response.json()).resolves.toMatchObject({ error: 'OpenCode upstream timed out' });
  });

  it.each([0, 12345])('configures proxy deadline and socket timers for %i ms', async (timeoutMs) => {
    let socketTimeoutCalls;
    let proxyRequestSocket;
    const upstream = express();
    upstream.get('/api/slow', (_req, res) => {
      socketTimeoutCalls = socketTimeoutSpy.mock.calls.filter((_, index) =>
        socketTimeoutSpy.mock.contexts[index] === proxyRequestSocket);
      res.status(200).json({ ok: true });
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const externalBaseUrl = `http://127.0.0.1:${upstreamPort}`;

    const app = express();
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      LONG_REQUEST_TIMEOUT_MS: timeoutMs,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        openCodeBaseUrl: externalBaseUrl,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `${externalBaseUrl}${requestPath}`,
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    proxyServer.prependListener('request', (req) => { proxyRequestSocket = req.socket; });
    const deadlineSpy = vi.spyOn(globalThis, 'setTimeout');
    const socketTimeoutSpy = vi.spyOn(net.Socket.prototype, 'setTimeout');
    const outgoingTimeoutSpy = vi.spyOn(http.ClientRequest.prototype, 'setTimeout');
    const response = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${proxyPort}/api/slow`, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString()) }));
        res.on('error', reject);
      }).on('error', reject);
    });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });
    const deadlineDelays = deadlineSpy.mock.calls.map(([, delay]) => delay);
    expect(deadlineDelays).not.toContain(240000);
    if (timeoutMs === 0) {
      expect(deadlineDelays).not.toContain(0);
      expect(socketTimeoutCalls.filter(([delay]) => delay > 0)).toEqual([]);
      expect(outgoingTimeoutSpy).not.toHaveBeenCalled();
    } else {
      expect(deadlineDelays).toContain(timeoutMs);
      expect(socketTimeoutCalls).toContainEqual([timeoutMs]);
      expect(outgoingTimeoutSpy).toHaveBeenCalledWith(timeoutMs, expect.any(Function));
    }
  }, 30_000);

  it.each([0, 5000])('closes upstream before headers when the client disconnects with a %i ms timeout', async (timeoutMs) => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const upstream = express();
    let markUpstreamReceived;
    const upstreamReceived = new Promise((resolve) => {
      markUpstreamReceived = resolve;
    });
    let upstreamClosed = false;
    upstream.post('/api/hang', express.json(), (req, res) => {
      expect(req.complete).toBe(true);
      expect(req.body).toEqual({ prompt: 'hello' });
      res.once('close', () => { upstreamClosed = true; });
      markUpstreamReceived();
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const externalBaseUrl = `http://127.0.0.1:${upstreamPort}`;

    const app = express();
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      LONG_REQUEST_TIMEOUT_MS: timeoutMs,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        openCodeBaseUrl: externalBaseUrl,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `${externalBaseUrl}${requestPath}`,
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    const controller = new AbortController();
    const fetchPromise = fetch(`http://127.0.0.1:${proxyPort}/api/hang`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: 'hello' }),
      signal: controller.signal,
    }).catch(() => {});

    await upstreamReceived;
    controller.abort();
    await fetchPromise;
    try {
      await vi.waitFor(() => expect(upstreamClosed).toBe(true));
    } finally {
      upstreamServer.closeAllConnections();
    }

    const proxyErrorLogs = errorSpy.mock.calls
      .map((call) => call.join(' '))
      .filter((msg) => msg.includes('[proxy] OpenCode proxy error:'));

    expect(proxyErrorLogs).toHaveLength(0);
  });

  it('returns 503 when upstream resets after a parsed POST body is forwarded', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const upstream = express();
    let upstreamBody;
    upstream.use(express.json());
    upstream.post('/api/reset', (req) => {
      upstreamBody = req.body;
      req.socket.destroy();
    });
    upstreamServer = await listen(upstream);
    const upstreamPort = upstreamServer.address().port;
    const externalBaseUrl = `http://127.0.0.1:${upstreamPort}`;

    const app = express();
    app.use(express.json());
    registerOpenCodeProxy(app, {
      fs: {},
      os: {},
      path,
      OPEN_CODE_READY_GRACE_MS: 0,
      LONG_REQUEST_TIMEOUT_MS: 5000,
      getRuntime: () => ({
        openCodePort: upstreamPort,
        openCodeBaseUrl: externalBaseUrl,
        isOpenCodeReady: true,
        openCodeNotReadySince: 0,
        isRestartingOpenCode: false,
      }),
      getOpenCodeAuthHeaders: () => ({}),
      buildOpenCodeUrl: (requestPath) => `${externalBaseUrl}${requestPath}`,
    });
    proxyServer = await listen(app);
    const proxyPort = proxyServer.address().port;

    const startedAt = Date.now();
    const response = await fetch(`http://127.0.0.1:${proxyPort}/api/reset`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: 'hello' }),
      signal: AbortSignal.timeout(2000),
    });

    expect(response.status).toBe(503);
    expect(Date.now() - startedAt).toBeLessThan(1000);
    await expect(response.json()).resolves.toMatchObject({ error: 'OpenCode service unavailable' });
    expect(upstreamBody).toEqual({ prompt: 'hello' });
    expect(errorSpy).toHaveBeenCalledWith('[proxy] OpenCode proxy error: method=POST route=/api/other function=onApiProxyError class=connection_reset message="socket hang up"');
  });
});
