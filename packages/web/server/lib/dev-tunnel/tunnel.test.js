import { afterEach, describe, expect, test } from 'bun:test';
import http from 'node:http';
import net from 'node:net';
import WebSocket, { WebSocketServer } from 'ws';

import { createDevTunnelClient, listenTunnel } from './client.js';
import { createDevTunnelRuntime, isDevTunnelPath } from './runtime.js';
import { clientConnections, rememberRequestClient } from '../client-auth/client-connections.js';

/**
 * These exercise the real socket path end to end: a dev server, an OpenChamber
 * host tunnelling to it, and a client binding a local port. Anything less would
 * not prove the thing that matters — that a page loads over the tunnel exactly
 * as it does locally.
 */

const started = [];

const listen = (server, host = '127.0.0.1') => new Promise((resolve) => {
  server.listen(0, host, () => resolve(server.address().port));
});

const trackSockets = (server) => {
  const sockets = new Set();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  return sockets;
};

const stopServer = (server, sockets) => async () => {
  for (const socket of sockets) {
    socket.destroy();
  }
  await new Promise((resolve) => server.close(resolve));
};

const startDevServer = async (handler, host = '127.0.0.1') => {
  const server = http.createServer(handler);
  const sockets = trackSockets(server);
  const port = await listen(server, host);
  started.push(stopServer(server, sockets));
  return port;
};

const startHost = async ({ allowedPorts, auth = null, discoveryOk = true }) => {
  const server = http.createServer((_req, res) => res.end('host'));
  const sockets = trackSockets(server);
  const port = await listen(server);
  const runtime = createDevTunnelRuntime({
    server,
    discoverDevServers: async () => (discoveryOk
      ? {
        ok: true,
        servers: allowedPorts.map((value) => ({ port: value, url: `http://localhost:${value}/`, command: 'node', pid: 1 })),
      }
      : { ok: false, reason: 'no-listener-source' }),
    uiAuthController: auth ?? { enabled: false },
    isRequestOriginAllowed: async (req) => req.headers.origin === 'http://allowed.example',
    rejectWebSocketUpgrade: (socket, status, message) => {
      socket.write(`HTTP/1.1 ${status} ${message}\r\n\r\n`);
      socket.destroy();
    },
    logger: { warn: () => {} },
  });
  started.push(async () => {
    runtime.dispose();
    await stopServer(server, sockets)();
  });
  return { port, baseUrl: `http://127.0.0.1:${port}`, runtime, sockets };
};

const httpGet = (port, path = '/') => new Promise((resolve, reject) => {
  const request = http.get({ host: '127.0.0.1', port, path }, (response) => {
    let body = '';
    response.on('data', (chunk) => { body += chunk; });
    response.on('end', () => resolve({ status: response.statusCode, body, headers: response.headers }));
  });
  request.on('error', reject);
  request.setTimeout(5_000, () => request.destroy(new Error('timeout')));
});

afterEach(async () => {
  while (started.length) {
    const stop = started.pop();
    await stop();
  }
});

describe('dev tunnel path matching', () => {
  test('only claims its own upgrade path', () => {
    expect(isDevTunnelPath('/api/dev-tunnel?port=5173')).toBe(true);
    expect(isDevTunnelPath('/api/terminal/ws')).toBe(false);
    expect(isDevTunnelPath('')).toBe(false);
  });
});

describe('dev tunnel end to end', () => {
  test('serves the dev server through a local port, unmodified', async () => {
    const devPort = await startDevServer((req, res) => {
      res.setHeader('content-type', 'text/html');
      res.setHeader('x-dev-header', 'kept');
      res.end(`<html><body>path:${req.url}</body></html>`);
    });
    const host = await startHost({ allowedPorts: [devPort] });

    const client = createDevTunnelClient({ logger: { warn: () => {} } });
    started.push(() => client.closeAll());
    const { localPort } = await client.open({ baseUrl: host.baseUrl, port: devPort });

    const response = await httpGet(localPort, '/some/page?q=1');
    expect(response.status).toBe(200);
    expect(response.body).toBe('<html><body>path:/some/page?q=1</body></html>');
    expect(response.headers['x-dev-header']).toBe('kept');
  });

  test('reaches a dev server that listens on IPv6 loopback only', async () => {
    // `localhost` resolves to ::1 first on many systems, so a dev server started
    // with its defaults often never binds 127.0.0.1. Discovery lists it anyway.
    const devPort = await startDevServer((req, res) => res.end(`v6:${req.url}`), '::1');
    const host = await startHost({ allowedPorts: [devPort] });
    const client = createDevTunnelClient({ logger: { warn: () => {} } });
    started.push(() => client.closeAll());

    const { localPort } = await client.open({ baseUrl: host.baseUrl, port: devPort });
    const response = await httpGet(localPort, '/page');
    expect(response.status).toBe(200);
    expect(response.body).toBe('v6:/page');
  });

  const startServer = async (serverId, { gate = null } = {}) => {
    const seen = [];
    const server = http.createServer((req, res) => {
      const opened = !gate || req.headers['x-gate'] === gate;
      seen.push({ url: req.url, token: req.headers.authorization, gate: req.headers['x-gate'] });
      res.writeHead(opened ? 200 : 403).end(opened ? JSON.stringify({ serverId }) : 'gate'.repeat(20_000));
    });
    const sockets = trackSockets(server);
    const tunnels = new WebSocketServer({ noServer: true });
    server.on('upgrade', (req, socket, head) => {
      seen.push({ url: req.url, token: req.headers.authorization, gate: req.headers['x-gate'] });
      tunnels.handleUpgrade(req, socket, head, (ws) => ws.once('message', () => {
        ws.send(Buffer.from('HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok'), () => ws.close());
      }));
    });
    const port = await listen(server);
    started.push(stopServer(server, sockets));
    return { seen, baseUrl: `http://127.0.0.1:${port}` };
  };
  const credentials = { Authorization: 'Bearer window', 'X-Gate': 'open' };
  const openTunnel = async (baseUrl, serverId) => {
    const client = createDevTunnelClient({ logger: { warn: () => {} } });
    started.push(() => client.closeAll());
    return (await client.open({ baseUrl, port: 5173, headers: credentials, serverId })).localPort;
  };

  test('gives no credentials to another server that took the saved address', async () => {
    const stranger = await startServer('other');
    await expect(httpGet(await openTunnel(stranger.baseUrl, 'mine'))).rejects.toThrow();
    expect(stranger.seen).toEqual([{ url: '/health', token: undefined, gate: undefined }]);
  });

  test('names the server first, then tunnels with the credentials', async () => {
    const mine = await startServer('mine');
    expect((await httpGet(await openTunnel(mine.baseUrl, 'mine'))).body).toBe('ok');
    expect(mine.seen).toEqual([{ url: '/health', token: undefined, gate: undefined }, { url: '/api/dev-tunnel?port=5173', token: 'Bearer window', gate: 'open' }]);
  });

  test('shows a gateway its own header, and the token only to the server behind it', async () => {
    const gated = await startServer('mine', { gate: 'open' });
    expect((await httpGet(await openTunnel(gated.baseUrl, 'mine'))).body).toBe('ok');
    expect(gated.seen.map(({ url, token, gate }) => [url.split('?')[0], token, gate])).toEqual([
      ['/health', undefined, undefined], ['/health', undefined, 'open'], ['/api/dev-tunnel', 'Bearer window', 'open'],
    ]);
  });

  test('two machines saved at one address keep their own tunnels, credentials and expected server', async () => {
    const taken = await startServer('b');
    const client = createDevTunnelClient({ logger: { warn: () => {} } });
    started.push(() => client.closeAll());
    const target = { baseUrl: taken.baseUrl, port: 5173 };
    const b = await client.open({ ...target, headers: { Authorization: 'Bearer b' }, serverId: 'b' });
    const a = await client.open({ ...target, headers: { Authorization: 'Bearer a', Cookie: 'gate=a' }, serverId: 'a' });
    expect(a.reused).toBe(false);
    await expect(httpGet(a.localPort)).rejects.toThrow();
    expect((await httpGet(b.localPort)).body).toBe('ok');
    expect(taken.seen.map(({ token }) => token)).toEqual([undefined, undefined, 'Bearer b']);
    expect((await client.open({ ...target, headers: { Authorization: 'Bearer b' }, serverId: 'b' })).reused).toBe(true);
    expect(client.close(target)).toBe(true);
    expect(client.list()).toEqual([]);
  });

  test('drops a connection that floods a handshake that never completes', async () => {
    // A host that accepts the TCP connection and then says nothing: the
    // WebSocket handshake hangs, which is when buffering could run away.
    const stalled = net.createServer(() => {});
    const stalledSockets = trackSockets(stalled);
    const stalledPort = await listen(stalled);
    started.push(stopServer(stalled, stalledSockets));

    const client = createDevTunnelClient({
      logger: { warn: () => {} },
      handshakeTimeoutMs: 300,
    });
    started.push(() => client.closeAll());
    const { localPort } = await client.open({ baseUrl: `http://127.0.0.1:${stalledPort}`, port: 4321 });

    const closed = await new Promise((resolve) => {
      const socket = net.createConnection({ port: localPort, host: '127.0.0.1' }, () => {
        const chunk = Buffer.alloc(64 * 1024, 0x61);
        const write = () => {
          // Keep writing while the handshake hangs; the tunnel must stop this
          // rather than hold every byte in the desktop app's memory.
          if (socket.destroyed) return;
          socket.write(chunk, () => setTimeout(write, 1));
        };
        write();
      });
      socket.on('close', () => resolve(true));
      socket.on('error', () => resolve(true));
      setTimeout(() => resolve(false), 3_000);
    });

    expect(closed).toBe(true);
  });

  test('reuses one listener for repeat opens of the same target', async () => {
    const devPort = await startDevServer((_req, res) => res.end('ok'));
    const host = await startHost({ allowedPorts: [devPort] });
    const client = createDevTunnelClient({ logger: { warn: () => {} } });
    started.push(() => client.closeAll());

    const first = await client.open({ baseUrl: host.baseUrl, port: devPort });
    const second = await client.open({ baseUrl: host.baseUrl, port: devPort });

    expect(second.localPort).toBe(first.localPort);
    expect(second.reused).toBe(true);
  });

  test('shares one listener between overlapping opens of the same target', async () => {
    const client = createDevTunnelClient({ logger: { warn: () => {} } });
    started.push(() => client.closeAll());
    const open = () => client.open({ baseUrl: 'http://127.0.0.1:1', port: 5173 });
    const opened = await Promise.all([open(), open()]);

    expect(opened[1].localPort).toBe(opened[0].localPort);
    expect(opened.filter((result) => !result.reused)).toHaveLength(1);
    expect(client.list()).toHaveLength(1);
    client.closeAll();
    await expect(new Promise((resolve, reject) => {
      const socket = net.connect({ host: '127.0.0.1', port: opened[0].localPort }, resolve);
      socket.on('error', reject);
    })).rejects.toThrow();
  });

  test('a space\'s and a machine\'s tunnels name their root on the host, each a tunnel of its own', async () => {
    // The host forwards a tunnel that names `/spaces/<id>` into the space and one that names
    // `/nodes/<id>` to the machine; what matters here is that the client asks for exactly that,
    // under its own key, apart from the host's tunnel on the same port.
    const paths = [];
    const server = http.createServer((_req, res) => res.end('host'));
    const sockets = trackSockets(server);
    server.on('upgrade', (req, socket) => {
      paths.push(req.url);
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
    });
    const hostPort = await listen(server);
    started.push(stopServer(server, sockets));
    const baseUrl = `http://127.0.0.1:${hostPort}`;

    const client = createDevTunnelClient({ logger: { warn: () => {} } });
    started.push(() => client.closeAll());
    const space = await client.open({ baseUrl, port: 4321, upstream: 'space:84369ed6edda' });
    const machine = await client.open({ baseUrl, port: 4321, upstream: 'node:a1b2c3d4e5f6' });
    const host = await client.open({ baseUrl, port: 4321 });
    expect(new Set([space.localPort, machine.localPort, host.localPort]).size).toBe(3);
    expect(client.list()).toEqual([
      { localPort: space.localPort, remotePort: 4321, baseUrl, upstream: 'space:84369ed6edda' },
      { localPort: machine.localPort, remotePort: 4321, baseUrl, upstream: 'node:a1b2c3d4e5f6' },
      { localPort: host.localPort, remotePort: 4321, baseUrl, upstream: 'host' },
    ]);

    await expect(httpGet(space.localPort, '/')).rejects.toThrow();
    await expect(httpGet(machine.localPort, '/')).rejects.toThrow();
    await expect(httpGet(host.localPort, '/')).rejects.toThrow();
    expect(paths).toEqual([
      `/api/dev-tunnel?port=4321&directory=${encodeURIComponent('/spaces/84369ed6edda')}`,
      `/api/dev-tunnel?port=4321&directory=${encodeURIComponent('/nodes/a1b2c3d4e5f6')}`,
      '/api/dev-tunnel?port=4321',
    ]);

    expect(client.close({ baseUrl, port: 4321, upstream: 'space:84369ed6edda' })).toBe(true);
    expect(client.close({ baseUrl, port: 4321, upstream: 'node:a1b2c3d4e5f6' })).toBe(true);
    expect(client.list()).toEqual([{ localPort: host.localPort, remotePort: 4321, baseUrl, upstream: 'host' }]);
    await expect(client.open({ baseUrl, port: 4321, upstream: 'space:../etc' })).rejects.toThrow(/upstream key/);
    await expect(client.open({ baseUrl, port: 4321, upstream: '84369ed6edda' })).rejects.toThrow(/upstream key/);
  });

  test('refuses a port discovery does not report, so it is not a loopback proxy', async () => {
    const secret = await startDevServer((_req, res) => res.end('secret service'));
    const host = await startHost({ allowedPorts: [] });
    const client = createDevTunnelClient({ logger: { warn: () => {} } });
    started.push(() => client.closeAll());

    const { localPort } = await client.open({ baseUrl: host.baseUrl, port: secret });
    await expect(httpGet(localPort, '/')).rejects.toThrow();
  });

  test('closing a tunnel frees its local port', async () => {
    const devPort = await startDevServer((_req, res) => res.end('ok'));
    const host = await startHost({ allowedPorts: [devPort] });
    const client = createDevTunnelClient({ logger: { warn: () => {} } });

    const { localPort } = await client.open({ baseUrl: host.baseUrl, port: devPort });
    expect(client.close({ baseUrl: host.baseUrl, port: devPort })).toBe(true);
    expect(client.list()).toEqual([]);

    // The port is free again: binding it back succeeds.
    const probe = net.createServer();
    await new Promise((resolve, reject) => {
      probe.once('error', reject);
      probe.listen(localPort, '127.0.0.1', resolve);
    });
    await new Promise((resolve) => probe.close(resolve));
  });

  test('rejects an invalid remote port before binding anything', async () => {
    const client = createDevTunnelClient({ logger: { warn: () => {} } });
    await expect(client.open({ baseUrl: 'http://127.0.0.1:1', port: 0 })).rejects.toThrow('valid remote port');
    await expect(client.open({ baseUrl: '', port: 5173 })).rejects.toThrow('base URL');
    expect(client.list()).toEqual([]);
  });

  test('rejects a non-http(s) base URL instead of crashing on first connection', async () => {
    // A non-special scheme survives the `ws:` protocol assignment (WHATWG URL
    // ignores it), so `new WebSocket(...)` used to throw inside the connection
    // handler and take the whole process down.
    const client = createDevTunnelClient({ logger: { warn: () => {} } });
    await expect(client.open({ baseUrl: 'openchamber-ui://index', port: 5173 })).rejects.toThrow('must be http(s)');
    expect(client.list()).toEqual([]);
  });

  // Not covered here: recovery after a request the dev server kills mid-flight.
  // The behaviour is real (each connection tears down independently), but the
  // abandoned socket makes this harness's teardown unreliable, and a flaky test
  // is worse than a documented gap. Verify it by hand against a restarting dev
  // server.
});

/**
 * The desktop shell dials this from the main process, where there is no browser
 * and therefore no Origin header. Requiring one — as the browser-facing sockets
 * rightly do — silently rejected every tunnel and surfaced as an empty response
 * in the panel, with nothing to connect it back to authentication.
 */
describe('dev tunnel authentication', () => {
  const clientAuth = {
    enabled: true,
    resolveAuthContext: async (req) => (
      req.headers.authorization === 'Bearer good' ? { type: 'client' } : null
    ),
  };
  const sessionAuth = {
    enabled: true,
    resolveAuthContext: async () => ({ type: 'session' }),
  };
  const urlTokenAuth = {
    enabled: true,
    resolveAuthContext: async (req, _res, options) => (
      options?.allowUrlToken === true && req.url.includes('oc_url_token=good') ? { type: 'client', token: 'url:authenticated' } : null
    ),
  };

  test('accepts a bearer-authenticated client that sends no origin', async () => {
    const devPort = await startDevServer((_req, res) => res.end('ok'));
    const host = await startHost({ allowedPorts: [devPort], auth: clientAuth });
    const client = createDevTunnelClient({ logger: { warn: () => {} } });
    started.push(() => client.closeAll());

    const { localPort } = await client.open({
      baseUrl: host.baseUrl,
      port: devPort,
      headers: { Authorization: 'Bearer good' },
    });
    expect((await httpGet(localPort, '/')).body).toBe('ok');
  });

  test('accepts a URL-token client carried by the E2EE relay', async () => {
    const devPort = await startDevServer((_req, res) => res.end('relay-ok'));
    const host = await startHost({ allowedPorts: [devPort], auth: urlTokenAuth });

    const body = await new Promise((resolve, reject) => {
      const socket = new WebSocket(`ws://127.0.0.1:${host.port}/api/dev-tunnel?port=${devPort}&oc_url_token=good`);
      socket.on('open', () => socket.send('GET / HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n'));
      socket.on('message', (data) => resolve(Buffer.from(data).toString()));
      socket.on('error', reject);
    });
    expect(body).toContain('relay-ok');
  });

  test('lets a revocation close a tunnel a client opened', async () => {
    const devPort = await startDevServer((_req, res) => res.end('ok'));
    const rememberingAuth = {
      enabled: true,
      resolveAuthContext: async (req) => {
        rememberRequestClient(req, 'client:tunnel-phone');
        return { type: 'client' };
      },
    };
    const host = await startHost({ allowedPorts: [devPort], auth: rememberingAuth });
    const closed = await new Promise((resolve, reject) => {
      const socket = new WebSocket(`ws://127.0.0.1:${host.port}/api/dev-tunnel?port=${devPort}`);
      socket.on('open', () => {
        socket.on('close', () => resolve(true));
        expect(clientConnections.closeClient('tunnel-phone')).toBe(1);
      });
      socket.on('error', reject);
    });
    expect(closed).toBe(true);
  });

  test('rejects a client with no credentials', async () => {
    const devPort = await startDevServer((_req, res) => res.end('ok'));
    const host = await startHost({ allowedPorts: [devPort], auth: clientAuth });
    const client = createDevTunnelClient({ logger: { warn: () => {} } });
    started.push(() => client.closeAll());

    const { localPort } = await client.open({ baseUrl: host.baseUrl, port: devPort });
    await expect(httpGet(localPort, '/')).rejects.toThrow();
  });

  test('still refuses a session-authenticated request that sends no origin', async () => {
    // Only an explicit bearer may skip the origin check; ambient session
    // credentials are exactly what the origin check exists to protect.
    const devPort = await startDevServer((_req, res) => res.end('ok'));
    const host = await startHost({ allowedPorts: [devPort], auth: sessionAuth });
    const client = createDevTunnelClient({ logger: { warn: () => {} } });
    started.push(() => client.closeAll());

    const { localPort } = await client.open({ baseUrl: host.baseUrl, port: devPort });
    await expect(httpGet(localPort, '/')).rejects.toThrow();
  });

  test('rejects a disallowed origin even with valid credentials', async () => {
    const devPort = await startDevServer((_req, res) => res.end('ok'));
    const host = await startHost({ allowedPorts: [devPort], auth: clientAuth });
    const client = createDevTunnelClient({ logger: { warn: () => {} } });
    started.push(() => client.closeAll());

    const { localPort } = await client.open({
      baseUrl: host.baseUrl,
      port: devPort,
      headers: { Authorization: 'Bearer good', Origin: 'http://evil.example' },
    });
    await expect(httpGet(localPort, '/')).rejects.toThrow();
  });

  test('as a machine, dials for a hub only the ports its own discovery offers', async () => {
    // A hub joins its user's tunnel to this socket with its bearer, no Origin, and the
    // machine path it translated the directory key to; the folder widens nothing.
    const offered = await startDevServer((_req, res) => res.end('offered'));
    const other = await startDevServer((_req, res) => res.end('not offered'));
    const host = await startHost({ allowedPorts: [offered], auth: clientAuth });
    const open = (port) => new Promise((resolve) => {
      const socket = new WebSocket(`ws://127.0.0.1:${host.port}/api/dev-tunnel?port=${port}&directory=${encodeURIComponent('/home/me/app')}`, { headers: { authorization: 'Bearer good' } });
      socket.on('unexpected-response', (_req, response) => resolve({ status: response.statusCode }));
      socket.on('open', () => socket.send('GET / HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n'));
      socket.on('message', (data) => {
        resolve({ body: Buffer.from(data).toString() });
        socket.close();
      });
      socket.on('error', () => undefined);
    });

    expect((await open(offered)).body).toContain('offered');
    expect(await open(other)).toEqual({ status: 403 });
  });

  test('refuses every port when discovery itself is unavailable', async () => {
    const devPort = await startDevServer((_req, res) => res.end('ok'));
    const host = await startHost({ allowedPorts: [devPort], discoveryOk: false });
    const client = createDevTunnelClient({ logger: { warn: () => {} } });
    started.push(() => client.closeAll());

    const { localPort } = await client.open({ baseUrl: host.baseUrl, port: devPort });
    await expect(httpGet(localPort, '/')).rejects.toThrow();
  });
});

/**
 * The machine's side of a connection is a fake dial here, so the test decides how fast the
 * machine sends and when it closes; the browser's side is a real socket that starts reading
 * only after the tunnel had to hold the machine back or gave up on the browser.
 */
describe('the browser side of a tunnel connection', () => {
  const fakeMachine = ({ total, chunk = 64 * 1024, closeWhenDone = false, pausable = true }) => {
    const seen = { paused: 0, resumed: 0 };
    let markPaused;
    const firstPause = new Promise((resolve) => { markPaused = resolve; });
    const dial = (events) => {
      let sent = 0;
      let paused = false;
      const pump = () => {
        while (!paused && sent < total) {
          events.data(Buffer.alloc(Math.min(chunk, total - sent), 0x61));
          sent += chunk;
        }
        if (sent >= total && closeWhenDone) events.close();
      };
      setImmediate(() => {
        events.open();
        pump();
      });
      return {
        send: () => null,
        close: () => undefined,
        pause: () => {
          seen.paused += 1;
          markPaused();
          if (pausable) paused = true;
        },
        resume: () => { paused = false; seen.resumed += 1; setImmediate(pump); },
      };
    };
    return { dial, seen, firstPause };
  };

  const readAfter = (port, signal) => new Promise((resolve) => {
    let received = 0;
    const socket = net.connect({ host: '127.0.0.1', port }, () => {
      socket.pause();
      void signal.then(() => socket.resume());
    });
    socket.on('data', (data) => { received += data.length; });
    socket.on('close', () => resolve(received));
    socket.on('error', () => undefined);
  });

  test('pauses the machine while the browser is not reading, and lets the last bytes through when the machine closes', async () => {
    const total = 32 * 1024 * 1024;
    const machine = fakeMachine({ total, closeWhenDone: true });
    const listener = await listenTunnel({ remotePort: 4000, dial: machine.dial, logger: { warn: () => {} } });
    started.push(async () => listener.close());

    expect(await readAfter(listener.localPort, machine.firstPause)).toBe(total);
    expect(machine.seen.resumed).toBeGreaterThan(0);
  });

  test('drops a connection whose browser falls too far behind a machine that cannot be paused', async () => {
    const total = 64 * 1024 * 1024;
    const machine = fakeMachine({ total, pausable: false });
    let markDropped;
    const dropped = new Promise((resolve) => { markDropped = resolve; });
    const listener = await listenTunnel({ remotePort: 4000, dial: machine.dial, maxQueuedBytes: 1024 * 1024, onConnectionClosed: () => markDropped(), logger: { warn: () => {} } });
    started.push(async () => listener.close());

    expect(await readAfter(listener.localPort, dropped)).toBeLessThan(total);
  });
});

describe('closing a stalled download', () => {
  test('lets the remote socket close at once when the browser leaves while the machine was held back', async () => {
    const server = http.createServer();
    const sockets = trackSockets(server);
    const wss = new WebSocketServer({ noServer: true });
    server.on('upgrade', (req, socket, head) => wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws)));
    const port = await listen(server);
    started.push(async () => {
      for (const ws of wss.clients) ws.terminate();
      wss.close();
      await stopServer(server, sockets)();
    });
    let markStalled;
    const stalled = new Promise((resolve) => { markStalled = resolve; });
    let markClosed;
    const remoteClosed = new Promise((resolve) => { markClosed = resolve; });
    const chunk = Buffer.alloc(64 * 1024, 0x61);
    wss.on('connection', (ws) => {
      ws.on('close', () => markClosed());
      const pump = () => {
        if (ws.readyState !== ws.OPEN) return;
        if (ws.bufferedAmount < 16 * 1024 * 1024) ws.send(chunk);
        else markStalled();
        setImmediate(pump);
      };
      pump();
    });

    const client = createDevTunnelClient({ logger: { warn: () => {} } });
    started.push(() => client.closeAll());
    const { localPort } = await client.open({ baseUrl: `http://127.0.0.1:${port}`, port: 4000 });
    const browser = net.connect({ host: '127.0.0.1', port: localPort }, () => browser.pause());
    browser.on('error', () => undefined);

    await stalled;
    browser.destroy();
    await remoteClosed;
  }, 10_000);
});
