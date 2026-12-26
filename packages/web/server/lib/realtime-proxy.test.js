import { afterEach, describe, expect, it } from 'bun:test';
import express from 'express';
import http from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';

import { attachRealtimeProxy, buildRealtimeProxySseUrl, buildRealtimeProxyWsUrl } from './realtime-proxy.js';
import { createUiAuth } from './ui-auth/ui-auth.js';

const servers = [];

const listen = async (server) => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected TCP server address');
  return `http://127.0.0.1:${address.port}`;
};

const closeServer = async (server) => {
  await new Promise((resolve) => server.close(() => resolve()));
};

const startProxyServer = async ({ apiBaseUrl, authToken = 'ui-token', originAllowed = true, requestHeaders = { 'X-Proxy-Auth': 'secret' }, runtimeConfig } = {}) => {
  const app = express();
  const server = http.createServer(app);
  const runtime = attachRealtimeProxy({
    app,
    server,
    getDesktopRuntimeConfig: () => runtimeConfig || ({
      apiBaseUrl,
      requestHeaders,
    }),
    getUiAuthController: () => ({
      ensureSessionToken: async () => authToken,
    }),
    isRequestOriginAllowed: async () => originAllowed,
  });
  const origin = await listen(server);
  return { origin, runtime };
};

const startProxyServerWithAuthController = async ({ apiBaseUrl, uiAuthController, originAllowed = true } = {}) => {
  const app = express();
  const server = http.createServer(app);
  const runtime = attachRealtimeProxy({
    app,
    server,
    getDesktopRuntimeConfig: () => ({
      apiBaseUrl,
      requestHeaders: { 'X-Proxy-Auth': 'secret' },
    }),
    getUiAuthController: () => uiAuthController,
    isRequestOriginAllowed: async () => originAllowed,
  });
  const origin = await listen(server);
  return { origin, runtime };
};

const startSseUpstream = async ({ path = '/api/global/event' } = {}) => {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push({ url: req.url, headers: req.headers });
    if (new URL(req.url || '/', 'http://127.0.0.1').pathname !== path) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
    });
    res.write('data: first\n\n');
    res.end('data: second\n\n');
  });
  const origin = await listen(server);
  return { origin, requests };
};

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    await closeServer(server);
  }
});

describe('realtime proxy URL builders', () => {
  it('builds local SSE proxy URLs with target URL encoded as query data', () => {
    const url = new URL(buildRealtimeProxySseUrl('http://127.0.0.1:57123', 'https://remote.example/api/global/event?x=1'));

    expect(url.origin).toBe('http://127.0.0.1:57123');
    expect(url.pathname).toBe('/api/openchamber/realtime-proxy/sse');
    expect(url.searchParams.get('url')).toBe('https://remote.example/api/global/event?x=1');
  });

  it('builds local WebSocket proxy URLs with ws protocol', () => {
    const url = new URL(buildRealtimeProxyWsUrl('https://127.0.0.1:57123', 'wss://remote.example/api/global/event/ws'));

    expect(url.protocol).toBe('wss:');
    expect(url.host).toBe('127.0.0.1:57123');
    expect(url.pathname).toBe('/api/openchamber/realtime-proxy/ws');
    expect(url.searchParams.get('url')).toBe('wss://remote.example/api/global/event/ws');
  });
});

describe('realtime proxy', () => {
  it('reads the unchecked runtime URL once before validating it', async () => {
    const upstream = await startSseUpstream();
    let reads = 0;
    const { origin, runtime } = await startProxyServer({
      runtimeConfig: {
        get apiBaseUrl() {
          reads += 1;
          return reads === 1 ? upstream.origin : '';
        },
        requestHeaders: { 'X-Proxy-Auth': 'secret' },
      },
    });
    try {
      const response = await fetch(buildRealtimeProxySseUrl(origin, `${upstream.origin}/api/global/event`));
      expect(response.status).toBe(200);
      await response.text();
      expect(reads).toBe(1);
    } finally {
      runtime.stop();
    }
  });

  it('keeps runtime header validation for unchecked values and forbidden headers', async () => {
    const upstream = await startSseUpstream();
    const { origin, runtime } = await startProxyServer({
      apiBaseUrl: upstream.origin,
      requestHeaders: {
        'X-Safe': ' trimmed ',
        Authorization: 'discarded',
        'X-Number': 42,
        'X-Lines': 'first\r\nsecond',
        'Bad:Name': 'discarded',
      },
    });
    try {
      const response = await fetch(buildRealtimeProxySseUrl(origin, `${upstream.origin}/api/global/event`));
      expect(response.status).toBe(200);
      await response.text();
      expect(upstream.requests[0].headers['x-safe']).toBe('trimmed');
      for (const name of ['authorization', 'x-number', 'x-lines', 'bad:name']) {
        expect(upstream.requests[0].headers[name]).toBeUndefined();
      }
    } finally {
      runtime.stop();
    }
  });

  it('retains enumerable string headers from arrays', async () => {
    const upstream = await startSseUpstream();
    const { origin, runtime } = await startProxyServer({
      apiBaseUrl: upstream.origin,
      requestHeaders: [' array-value '],
    });
    try {
      const response = await fetch(buildRealtimeProxySseUrl(origin, `${upstream.origin}/api/global/event`));
      expect(response.status).toBe(200);
      await response.text();
      expect(upstream.requests[0].headers['0']).toBe('array-value');
    } finally {
      runtime.stop();
    }
  });

  it('streams SSE chunks and forwards safe SSE headers with configured runtime headers', async () => {
    const upstream = await startSseUpstream();
    const { origin, runtime } = await startProxyServer({ apiBaseUrl: upstream.origin });

    try {
      const response = await fetch(buildRealtimeProxySseUrl(origin, `${upstream.origin}/api/global/event`), {
        headers: {
          Accept: 'text/event-stream',
          'Last-Event-ID': 'evt-42',
          Origin: 'openchamber-ui://app',
        },
      });

      expect(response.status).toBe(200);
      expect(await response.text()).toBe('data: first\n\ndata: second\n\n');
      expect(upstream.requests).toHaveLength(1);
      expect(upstream.requests[0].headers.accept).toBe('text/event-stream');
      expect(upstream.requests[0].headers['last-event-id']).toBe('evt-42');
      expect(upstream.requests[0].headers['x-proxy-auth']).toBe('secret');
    } finally {
      runtime.stop();
    }
  });

  it('rejects unauthenticated SSE proxy requests', async () => {
    const upstream = await startSseUpstream();
    const { origin, runtime } = await startProxyServer({ apiBaseUrl: upstream.origin, authToken: null });

    try {
      const response = await fetch(buildRealtimeProxySseUrl(origin, `${upstream.origin}/api/global/event`), {
        headers: { Origin: 'openchamber-ui://app' },
      });

      expect(response.status).toBe(401);
      expect(upstream.requests).toHaveLength(0);
    } finally {
      runtime.stop();
    }
  });

  it('rejects SSE proxy requests from disallowed origins', async () => {
    const upstream = await startSseUpstream();
    const { origin, runtime } = await startProxyServer({ apiBaseUrl: upstream.origin, originAllowed: false });

    try {
      const response = await fetch(buildRealtimeProxySseUrl(origin, `${upstream.origin}/api/global/event`), {
        headers: { Origin: 'https://evil.example' },
      });

      expect(response.status).toBe(403);
      expect(upstream.requests).toHaveLength(0);
    } finally {
      runtime.stop();
    }
  });

  it('rejects targets outside the active runtime origin', async () => {
    const upstream = await startSseUpstream();
    const { origin, runtime } = await startProxyServer({ apiBaseUrl: 'https://different.example' });

    try {
      const response = await fetch(buildRealtimeProxySseUrl(origin, `${upstream.origin}/api/global/event`), {
        headers: { Origin: 'openchamber-ui://app' },
      });

      expect(response.status).toBe(404);
      expect(upstream.requests).toHaveLength(0);
    } finally {
      runtime.stop();
    }
  });

  it('rejects targets outside the realtime path allowlist', async () => {
    const upstream = await startSseUpstream({ path: '/api/config/settings' });
    const { origin, runtime } = await startProxyServer({ apiBaseUrl: upstream.origin });

    try {
      const response = await fetch(buildRealtimeProxySseUrl(origin, `${upstream.origin}/api/config/settings`), {
        headers: { Origin: 'openchamber-ui://app' },
      });

      expect(response.status).toBe(404);
      expect(upstream.requests).toHaveLength(0);
    } finally {
      runtime.stop();
    }
  });

  it('proxies WebSocket upgrades using query params from the raw upgrade request URL', async () => {
    let upstreamRequest = null;
    const upstreamServer = http.createServer();
    const upstreamWs = new WebSocketServer({ server: upstreamServer });
    upstreamWs.on('connection', (socket, request) => {
      upstreamRequest = request;
      socket.on('message', (data, isBinary) => {
        socket.send(isBinary ? data : `echo:${data.toString()}`, { binary: isBinary });
      });
    });
    const upstreamOrigin = await listen(upstreamServer);
    const { origin, runtime } = await startProxyServer({ apiBaseUrl: upstreamOrigin });

    try {
      const target = `${upstreamOrigin.replace(/^http:/, 'ws:')}/api/global/event/ws?lastEventId=evt-1`;
      const client = new WebSocket(buildRealtimeProxyWsUrl(origin, target), {
        headers: { Origin: 'openchamber-ui://app' },
      });
      await new Promise((resolve, reject) => {
        client.once('open', resolve);
        client.once('error', reject);
      });

      const message = await new Promise((resolve) => {
        client.once('message', (data) => resolve(data.toString()));
        client.send('ping');
      });

      expect(message).toBe('echo:ping');
      expect(upstreamRequest?.url).toBe('/api/global/event/ws?lastEventId=evt-1');
      expect(upstreamRequest?.headers['x-proxy-auth']).toBe('secret');
      client.close();
      upstreamWs.close();
    } finally {
      runtime.stop();
    }
  });

  it('proxies the dictation socket', async () => {
    let upstreamRequest = null;
    const upstreamServer = http.createServer();
    const upstreamWs = new WebSocketServer({ server: upstreamServer });
    upstreamWs.on('connection', (socket, request) => {
      upstreamRequest = request;
      socket.send('ready');
    });
    const upstreamOrigin = await listen(upstreamServer);
    const { origin, runtime } = await startProxyServer({ apiBaseUrl: upstreamOrigin });

    try {
      const client = new WebSocket(buildRealtimeProxyWsUrl(origin, `${upstreamOrigin.replace(/^http:/, 'ws:')}/api/dictation/ws`), {
        headers: { Origin: 'openchamber-ui://app' },
      });
      const first = await new Promise((resolve, reject) => {
        client.once('message', (data) => resolve({ message: data.toString() }));
        client.once('close', (code, reason) => resolve({ code, reason: reason.toString() }));
        client.once('error', reject);
      });

      expect(first).toEqual({ message: 'ready' });
      expect(upstreamRequest?.headers['x-proxy-auth']).toBe('secret');
      client.close();
      upstreamWs.close();
    } finally {
      runtime.stop();
    }
  });

  it('proxies the sockets of an isolated space by path shape, and refuses another path under the prefix', async () => {
    const seen = [];
    const upstreamServer = http.createServer();
    const upstreamWs = new WebSocketServer({ server: upstreamServer });
    upstreamWs.on('connection', (socket, request) => {
      seen.push(request.url);
      socket.send('ready');
    });
    const upstreamOrigin = await listen(upstreamServer);
    const { origin, runtime } = await startProxyServer({ apiBaseUrl: upstreamOrigin });
    const attempt = (path) => new Promise((resolve, reject) => {
      const client = new WebSocket(buildRealtimeProxyWsUrl(origin, `${upstreamOrigin.replace(/^http:/, 'ws:')}${path}`), { headers: { Origin: 'openchamber-ui://app' } });
      client.once('message', (data) => { client.close(); resolve({ message: data.toString() }); });
      client.once('close', (code) => resolve({ code }));
      client.once('error', reject);
    });

    try {
      expect(await attempt('/api/spaces/a1b2c3d4e5f6/terminal/ws')).toEqual({ message: 'ready' });
      expect(await attempt('/api/spaces/a1b2c3d4e5f6/event/ws?directory=%2Fspaces%2Fa1b2c3d4e5f6%2Frepo')).toEqual({ message: 'ready' });
      expect(await attempt('/api/spaces/a1b2c3d4e5f6/dictation/ws')).toEqual({ code: 1008 });
      expect(await attempt('/api/spaces/A1B2C3D4E5F6/terminal/ws')).toEqual({ code: 1008 });
      expect(seen).toEqual(['/api/spaces/a1b2c3d4e5f6/terminal/ws', '/api/spaces/a1b2c3d4e5f6/event/ws?directory=%2Fspaces%2Fa1b2c3d4e5f6%2Frepo']);
      upstreamWs.close();
    } finally {
      runtime.stop();
    }
  });

  it('proxies the shared surface socket of an extension, and refuses another path under the prefix', async () => {
    const seen = [];
    const upstreamServer = http.createServer();
    const upstreamWs = new WebSocketServer({ server: upstreamServer });
    upstreamWs.on('connection', (socket, request) => {
      seen.push({ url: request.url, header: request.headers['x-proxy-auth'] });
      socket.send('ready');
    });
    const upstreamOrigin = await listen(upstreamServer);
    const { origin, runtime } = await startProxyServer({ apiBaseUrl: upstreamOrigin });
    const attempt = (path) => new Promise((resolve, reject) => {
      const client = new WebSocket(buildRealtimeProxyWsUrl(origin, `${upstreamOrigin.replace(/^http:/, 'ws:')}${path}`), { headers: { Origin: 'openchamber-ui://app' } });
      client.once('message', (data) => { client.close(); resolve({ message: data.toString() }); });
      client.once('close', (code) => resolve({ code }));
      client.once('error', reject);
    });

    try {
      expect(await attempt('/api/guests/browser-2/surface/ws')).toEqual({ message: 'ready' });
      expect(await attempt('/api/guests/browser-2/service/ws')).toEqual({ code: 1008 });
      expect(seen).toEqual([{ url: '/api/guests/browser-2/surface/ws', header: 'secret' }]);
      upstreamWs.close();
    } finally {
      runtime.stop();
    }
  });

  it('allows first passwordless WebSocket proxy upgrade without an existing cookie', async () => {
    const upstreamServer = http.createServer();
    const upstreamWs = new WebSocketServer({ server: upstreamServer });
    upstreamWs.on('connection', (socket) => {
      socket.send('ready');
    });
    const upstreamOrigin = await listen(upstreamServer);
    const uiAuthController = createUiAuth({ password: '' });
    const { origin, runtime } = await startProxyServerWithAuthController({ apiBaseUrl: upstreamOrigin, uiAuthController });

    try {
      const target = `${upstreamOrigin.replace(/^http:/, 'ws:')}/api/global/event/ws`;
      const client = new WebSocket(buildRealtimeProxyWsUrl(origin, target), {
        headers: { Origin: 'openchamber-ui://app' },
      });
      const message = await new Promise((resolve, reject) => {
        client.once('message', (data) => resolve(data.toString()));
        client.once('error', reject);
      });

      expect(message).toBe('ready');
      client.close();
      upstreamWs.close();
    } finally {
      runtime.stop();
      uiAuthController.dispose?.();
    }
  });

  it('closes the proxied client cleanly when upstream closes without a status code or drops abnormally', async () => {
    for (const action of ['bare-close', 'terminate']) {
      const upstreamServer = http.createServer();
      const upstreamWs = new WebSocketServer({ server: upstreamServer });
      upstreamWs.on('connection', (socket) => {
        socket.on('message', () => {
          if (action === 'bare-close') socket.close();
          else socket.terminate();
        });
      });
      const upstreamOrigin = await listen(upstreamServer);
      const { origin, runtime } = await startProxyServer({ apiBaseUrl: upstreamOrigin });
      let client;
      try {
        const target = `${upstreamOrigin.replace(/^http:/, 'ws:')}/api/global/event/ws`;
        client = new WebSocket(buildRealtimeProxyWsUrl(origin, target), {
          headers: { Origin: 'openchamber-ui://app' },
        });
        const closeCode = await new Promise((resolve, reject) => {
          client.once('open', () => client.send('trigger'));
          client.once('close', (code) => resolve(code));
          client.once('error', reject);
        });
        expect(closeCode).toBe(1000);
      } finally {
        client?.terminate();
        upstreamWs.close();
        runtime.stop();
      }
    }
  });
});

describe('realtime proxy and the server at the saved address', () => {
  const startNamed = async (serverId) => {
    const seen = [];
    const cookies = [];
    const server = http.createServer((req, res) => {
      if (req.headers.cookie) cookies.push(req.url);
      seen.push({ path: req.url.split('?')[0], secret: req.headers['x-proxy-auth'], url: req.url });
      if (req.url === '/health') res.end(JSON.stringify({ serverId }));
      else res.writeHead(200, { 'Content-Type': 'text/event-stream' }).end('data: first\n\n');
    });
    const sockets = new WebSocketServer({ server });
    sockets.on('connection', (ws, req) => {
      seen.push({ path: req.url.split('?')[0], secret: req.headers['x-proxy-auth'], url: req.url });
      ws.on('message', (data) => ws.send(`echo:${data}`));
    });
    return { origin: await listen(server), seen, cookies };
  };
  const proxyTo = (apiBaseUrl) => startProxyServer({ runtimeConfig: { apiBaseUrl, requestHeaders: { 'X-Proxy-Auth': 'secret', Cookie: 'gate=1' }, serverId: 'mine' } });
  const talk = (origin, target) => new Promise((resolve) => {
    const client = new WebSocket(buildRealtimeProxyWsUrl(origin, target), { headers: { Origin: 'openchamber-ui://app' } });
    client.on('open', () => client.send('hi'));
    client.on('message', (data) => { resolve(String(data)); client.close(); });
    client.on('close', (code) => resolve(code));
  });

  it('gives a stranger neither the headers nor the address with its token, over SSE and WebSocket', async () => {
    const stranger = await startNamed('other');
    const { origin, runtime } = await proxyTo(stranger.origin);
    try {
      expect((await fetch(buildRealtimeProxySseUrl(origin, `${stranger.origin}/api/global/event?oc_url_token=t`))).status).toBe(502);
      expect(await talk(origin, `${stranger.origin.replace('http', 'ws')}/api/event/ws?oc_url_token=t`)).toBe(1011);
      expect(stranger.seen).toEqual([1, 2].map(() => ({ path: '/health', secret: undefined, url: '/health' })));
    } finally {
      runtime.stop();
    }
  });

  it('asks a server that names nobody again with the gateway headers, never with the cookie', async () => {
    const silent = await startNamed(undefined);
    const { origin, runtime } = await proxyTo(silent.origin);
    try {
      expect((await fetch(buildRealtimeProxySseUrl(origin, `${silent.origin}/api/global/event`))).status).toBe(502);
      expect(await talk(origin, `${silent.origin.replace('http', 'ws')}/api/event/ws`)).toBe(1011);
      expect(silent.seen.map(({ path, secret }) => [path, secret])).toEqual([1, 2].flatMap(() => [['/health', undefined], ['/health', 'secret']]));
      expect(silent.cookies).toEqual([]);
    } finally {
      runtime.stop();
    }
  });

  it('streams from the server that named itself', async () => {
    const mine = await startNamed('mine');
    const { origin, runtime } = await proxyTo(mine.origin);
    try {
      const events = await fetch(buildRealtimeProxySseUrl(origin, `${mine.origin}/api/global/event`));
      expect(events.headers.get('content-type')).toContain('text/event-stream');
      expect(await events.text()).toBe('data: first\n\n');
      expect(await talk(origin, `${mine.origin.replace('http', 'ws')}/api/event/ws`)).toBe('echo:hi');
      expect(mine.seen.map(({ path, secret }) => [path, secret])).toEqual([['/health', undefined], ['/api/global/event', 'secret'], ['/health', undefined], ['/api/event/ws', 'secret']]);
    } finally {
      runtime.stop();
    }
  });
});
