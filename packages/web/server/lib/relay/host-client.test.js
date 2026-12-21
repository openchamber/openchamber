// Integration test: fake relay (minimal Layer 1) + real host-client + a scripted
// client using the JS e2ee initiator. Verifies the full handshake and a tunneled
// HTTP GET /health, and asserts only binary frames cross the relay post-handshake.

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'bun:test';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { WebSocket, WebSocketServer } from 'ws';

import { relayDialBypassesProxy, startRelayHost } from './host-client.js';
import {
  bytesToBase64Url,
  createFrameDecryptor,
  createFrameEncryptor,
  deriveSessionKeys,
  exportPublicKeyJwk,
  generateEcdhKeyPair,
  generateHandshakeNonce,
  importEcdhPrivateKey,
  RELAY_PROTOCOL_VERSION,
} from './e2ee.js';
import {
  TunnelFrameType,
  chunkPayload,
  createOutboundFrameBatcher,
  decodeTunnelFrame,
  encodeFrameBatch,
  encodeJsonPayload,
  encodeTunnelFrame,
  MAX_TUNNEL_PAYLOAD_BYTES,
} from './tunnel-codec.js';

// ---------------------------------------------------------------------------
// Fake relay: routes host-control <-> host-data <-> client by (serverId, connectionId).
// Forwards frames verbatim, never inspects them, except that it drops the
// client's binary message number `dropClientBinaryAt` (0-based) when given.
// ---------------------------------------------------------------------------
const startFakeRelay = ({ dropClientBinaryAt } = {}) => {
  const server = http.createServer();
  const wss = new WebSocketServer({ server });
  const state = {
    control: null,
    hostData: new Map(), // connectionId -> ws
    clients: new Map(), // connectionId -> ws
    buffered: new Map(), // connectionId -> [[data, isBinary]] awaiting host-data
    relayFrames: [], // observed forwarded frames (for plaintext assertions)
    apps: new Map(),
    clientBinarySeen: 0,
  };

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://localhost');
    const role = url.searchParams.get('role');
    state.apps.set(role, {
      appId: url.searchParams.get('appId'),
      appVersion: url.searchParams.get('appVersion'),
      platform: url.searchParams.get('platform'),
    });
    const connectionId = url.searchParams.get('connectionId');

    if (role === 'host-control') {
      state.control = ws;
      // Announce any already-waiting clients.
      ws.send(JSON.stringify({ type: 'sync', connectionIds: [...state.clients.keys()] }));
      for (const id of state.clients.keys()) {
        ws.send(JSON.stringify({ type: 'connected', connectionId: id }));
      }
      return;
    }

    if (role === 'host-data') {
      state.hostData.set(connectionId, ws);
      // Flush any client frames that arrived before this socket attached.
      const buffered = state.buffered.get(connectionId) || [];
      state.buffered.delete(connectionId);
      for (const [data, isBinary] of buffered) ws.send(data, { binary: isBinary });
      ws.on('message', (data, isBinary) => {
        state.relayFrames.push({ from: 'host', isBinary });
        const client = state.clients.get(connectionId);
        if (client && client.readyState === WebSocket.OPEN) client.send(data, { binary: isBinary });
      });
      ws.on('close', () => state.hostData.delete(connectionId));
      return;
    }

    if (role === 'client') {
      state.clients.set(connectionId, ws);
      ws.on('message', (data, isBinary) => {
        state.relayFrames.push({ from: 'client', isBinary });
        if (isBinary && state.clientBinarySeen++ === dropClientBinaryAt) return;
        const host = state.hostData.get(connectionId);
        if (host && host.readyState === WebSocket.OPEN) {
          host.send(data, { binary: isBinary });
        } else {
          const queue = state.buffered.get(connectionId) || [];
          queue.push([data, isBinary]);
          state.buffered.set(connectionId, queue);
        }
      });
      ws.on('close', () => state.clients.delete(connectionId));
      if (state.control && state.control.readyState === WebSocket.OPEN) {
        state.control.send(JSON.stringify({ type: 'connected', connectionId }));
      }
    }
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({
        wsUrl: `ws://127.0.0.1:${port}`,
        state,
        stop: () => new Promise((r) => {
          // A socket a failed test left open would hold server.close() until
          // the hook timeout; drop them so a failure is reported once.
          for (const client of wss.clients) client.terminate();
          server.closeAllConnections();
          wss.close();
          server.close(() => r());
        }),
      });
    });
  });
};

// A stub loopback origin serving /health; `requests` lists every request it saw.
const startLoopbackOrigin = () =>
  new Promise((resolve) => {
    const requests = [];
    const server = http.createServer((req, res) => {
      requests.push(`${req.method} ${req.url}`);
      if (req.url === '/health') {
        const expectedOrigin = `http://127.0.0.1:${server.address().port}`;
        if (req.headers.origin !== expectedOrigin) {
          res.writeHead(403, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid origin' }));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          ok: true,
          service: 'stub',
          relayConn: req.headers['x-openchamber-relay-connection'] || null,
          origin: req.headers.origin,
        }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port, requests, stop: () => new Promise((r) => server.close(() => r())) }));
  });

// Build the host identity around a fresh keypair (ECDH enc key + ECDSA sign key).
const buildIdentity = async () => {
  const enc = await generateEcdhKeyPair();
  const encPrivJwk = await globalThis.crypto.subtle.exportKey('jwk', enc.privateKey);
  const { privateKey: signPriv, publicKey: signPub } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const signPubJwk = signPub.export({ format: 'jwk' });
  const canonical = JSON.stringify({ crv: signPubJwk.crv, kty: signPubJwk.kty, x: signPubJwk.x, y: signPubJwk.y });
  const serverId = crypto.createHash('sha256').update(canonical).digest('base64url');
  return {
    serverId,
    hostEncPubJwk: await exportPublicKeyJwk(enc.publicKey),
    hostEncPrivateKey: await importEcdhPrivateKey(encPrivJwk),
    signRelayAuth: (role, connectionId) => {
      const ts = Date.now();
      const sig = crypto
        .sign('SHA256', Buffer.from(`${ts}.${serverId}.${role}.${connectionId ?? ''}`), { key: signPriv, dsaEncoding: 'ieee-p1363' })
        .toString('base64url');
      return { ts, sig, pk: Buffer.from(canonical, 'utf8').toString('base64url') };
    },
  };
};

// Scripted client using the JS initiator: connects, handshakes, does a GET, or
// sends `requestPlaintexts` (one encrypted message each) instead.
const runScriptedClient = async ({ relayUrl, serverId, hostEncPubJwk, helloExtras = {}, requestPlaintexts }) => {
  const connectionId = 'conn-test-1';
  const url = new URL(`${relayUrl}/`);
  url.searchParams.set('v', String(RELAY_PROTOCOL_VERSION));
  url.searchParams.set('role', 'client');
  url.searchParams.set('serverId', serverId);
  url.searchParams.set('connectionId', connectionId);

  const hostPub = await globalThis.crypto.subtle.importKey(
    'jwk',
    { kty: hostEncPubJwk.kty, crv: hostEncPubJwk.crv, x: hostEncPubJwk.x, y: hostEncPubJwk.y, ext: true },
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    [],
  );
  const ephemeral = await generateEcdhKeyPair();
  const nonce = generateHandshakeNonce();

  let channel = null;
  const responseChunks = [];
  let responseStatus = null;
  let resolveDone;
  const done = new Promise((resolve) => {
    resolveDone = resolve;
  });

  // Dialed only now, with the key material ready and the listeners attached
  // in the same tick. Dialing before the WebCrypto awaits above let a loopback
  // socket open while the key generation was still queued on the threadpool,
  // and an `open` event with no listener means no hello, no ready, and a
  // client that waits forever. Loaded CI runners hit exactly that.
  const ws = new WebSocket(url.toString());
  ws.on('open', async () => {
    ws.send(JSON.stringify({
      t: 'hello',
      v: RELAY_PROTOCOL_VERSION,
      clientPubJwk: await exportPublicKeyJwk(ephemeral.publicKey),
      nonce: bytesToBase64Url(nonce),
      ...helloExtras,
    }));
  });

  // Serialize message handling: an async ws handler runs per-message tasks
  // concurrently, letting StreamEnd overtake HttpBody and trip the decryptor's
  // strict counter ordering (the production tunnel client chains decrypts).
  let processing = Promise.resolve();
  const handleMessage = async (data, isBinary) => {
    if (!isBinary) {
      const msg = JSON.parse(data.toString('utf8'));
      if (msg.t === 'ready') {
        const keys = await deriveSessionKeys(ephemeral.privateKey, hostPub, nonce);
        channel = {
          encryptor: createFrameEncryptor(keys.clientToHost),
          decryptor: createFrameDecryptor(keys.hostToClient),
        };
        if (requestPlaintexts) {
          for (const plaintext of requestPlaintexts) ws.send(await channel.encryptor.encrypt(plaintext), { binary: true });
          return;
        }
        // Send an HTTP GET /health over stream 1.
        const req = encodeTunnelFrame(TunnelFrameType.HttpRequest, 1, encodeJsonPayload({
          method: 'GET',
          path: '/health',
          query: '',
          headers: { accept: 'application/json' },
        }));
        ws.send(await channel.encryptor.encrypt(req), { binary: true });
        ws.send(await channel.encryptor.encrypt(encodeTunnelFrame(TunnelFrameType.StreamEnd, 1, new Uint8Array(0))), { binary: true });
      }
      return;
    }
    // Only the GET reads its response.
    if (!channel || requestPlaintexts) return;
    const plaintext = await channel.decryptor.decrypt(new Uint8Array(data));
    const frame = decodeTunnelFrame(plaintext);
    if (frame.frameType === TunnelFrameType.HttpResponse) {
      responseStatus = JSON.parse(new TextDecoder().decode(frame.payload)).status;
    } else if (frame.frameType === TunnelFrameType.HttpBody) {
      responseChunks.push(frame.payload);
    } else if (frame.frameType === TunnelFrameType.StreamEnd) {
      const total = responseChunks.reduce((n, c) => n + c.length, 0);
      const body = new Uint8Array(total);
      let off = 0;
      for (const c of responseChunks) {
        body.set(c, off);
        off += c.length;
      }
      resolveDone({ status: responseStatus, body: JSON.parse(new TextDecoder().decode(body)) });
      ws.close();
    }
  };
  ws.on('message', (data, isBinary) => {
    processing = processing.then(() => handleMessage(data, isBinary));
  });

  return done;
};

describe('relay host-client integration', () => {
  let relay;
  let origin;
  let host;

  beforeAll(async () => {
    relay = await startFakeRelay();
    origin = await startLoopbackOrigin();
  });

  afterAll(async () => {
    host?.stop();
    await relay?.stop();
    await origin?.stop();
  });

  it('tunnels an HTTP GET /health with only binary frames post-handshake', async () => {
    const identity = await buildIdentity();
    let markHostConnected;
    const hostConnected = new Promise((resolve) => { markHostConnected = resolve; });
    host = startRelayHost({
      relayUrl: `${relay.wsUrl}/`,
      identity,
      getLocalPort: () => origin.port,
      onStatus: (status) => {
        if (status.state === 'connected') markHostConnected();
      },
      logger: { warn: () => {} },
    });

    await hostConnected;

    const result = await runScriptedClient({
      relayUrl: relay.wsUrl,
      serverId: identity.serverId,
      hostEncPubJwk: identity.hostEncPubJwk,
    });

    expect(result.status).toBe(200);
    for (const role of ['host-control', 'host-data']) {
      expect(relay.state.apps.get(role)).toEqual({
        appId: 'openchamber',
        appVersion: expect.stringMatching(/^\d+\.\d+\.\d+/),
        platform: process.env.OPENCHAMBER_RUNTIME || 'web',
      });
    }
    expect(result.body.ok).toBe(true);
    expect(result.body.relayConn).toBe('conn-test-1');
    expect(result.body.origin).toBe(`http://127.0.0.1:${origin.port}`);

    // Every forwarded frame after the two plaintext handshake frames (client
    // hello, host ready) must be binary.
    const forwarded = relay.state.relayFrames;
    const plaintextForwarded = forwarded.filter((f) => !f.isBinary);
    expect(plaintextForwarded.length).toBe(2); // hello + ready only
    expect(forwarded.filter((f) => f.isBinary).length).toBeGreaterThan(0);
  });
});

describe('relay host-client dropped message', () => {
  it('closes the data channel when the relay drops part of a batched request body', async () => {
    // Default batcher: a full-size body chunk travels alone, so the client
    // sends [head] [A] [B] [CCCC + StreamEnd] as four encrypted messages.
    const plaintexts = [];
    const batcher = createOutboundFrameBatcher({ sendBatch: (frames) => plaintexts.push(encodeFrameBatch(frames)) });
    batcher.enqueue(encodeTunnelFrame(TunnelFrameType.HttpRequest, 1, encodeJsonPayload({
      method: 'POST',
      path: '/api/submit',
      query: '',
      headers: { 'content-type': 'application/json' },
      hasBody: true,
    })));
    const body = Buffer.concat([
      Buffer.alloc(MAX_TUNNEL_PAYLOAD_BYTES, 'A'),
      Buffer.alloc(MAX_TUNNEL_PAYLOAD_BYTES, 'B'),
      Buffer.from('CCCC'),
    ]);
    for (const piece of chunkPayload(new Uint8Array(body))) {
      batcher.enqueue(encodeTunnelFrame(TunnelFrameType.HttpBody, 1, piece));
    }
    batcher.enqueue(encodeTunnelFrame(TunnelFrameType.StreamEnd, 1, new Uint8Array(0)));
    batcher.dispose();
    expect(plaintexts.length).toBe(4);

    // The relay drops the "B" message.
    const relay = await startFakeRelay({ dropClientBinaryAt: 2 });
    const origin = await startLoopbackOrigin();
    const identity = await buildIdentity();
    const warnings = [];
    let markConnected;
    const connected = new Promise((resolve) => { markConnected = resolve; });
    let markFailed;
    const channelFailed = new Promise((resolve) => { markFailed = resolve; });
    const host = startRelayHost({
      relayUrl: `${relay.wsUrl}/`,
      identity,
      getLocalPort: () => origin.port,
      onStatus: (status) => {
        if (status.state === 'connected') markConnected();
      },
      logger: {
        warn: (line) => {
          warnings.push(line);
          if (line.includes('data channel failed')) markFailed();
        },
        info: () => {},
      },
    });
    try {
      await connected;
      void runScriptedClient({
        relayUrl: relay.wsUrl,
        serverId: identity.serverId,
        hostEncPubJwk: identity.hostEncPubJwk,
        helloExtras: { batch: true },
        requestPlaintexts: plaintexts,
      });
      await Promise.race([channelFailed, new Promise((r) => setTimeout(r, 3000))]);
      // Let a wrongly forwarded body reach the origin, and the close the relay.
      await new Promise((r) => setTimeout(r, 100));

      expect(relay.state.clientBinarySeen).toBe(4);
      expect(origin.requests).toEqual([]);
      expect(warnings).toContain('[Relay] data channel failed connectionId=conn-test-1 reason=frame decryption failed');
      expect(relay.state.hostData.has('conn-test-1')).toBe(false);
    } finally {
      host.stop();
      await relay.stop();
      await origin.stop();
    }
  });
});

// Control-only relay whose host-data upgrades the test scripts: each dial is
// answered by the next entry of `outcomes` ('reject' -> 503, 'hang' -> no
// answer, 'accept' -> 101),
// accepting once the list runs out.
const startScriptedRelay = (outcomes) => {
  const server = http.createServer();
  const wss = new WebSocketServer({ noServer: true });
  const state = { control: null, dials: [], dataSockets: [] };
  // Upgraded sockets leave the server's connection tracking, so a hung one
  // would hold server.close() open: destroy them on stop.
  const hungSockets = [];
  let notifyDial = () => {};
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');
    const role = url.searchParams.get('role');
    if (role === 'host-data') {
      state.dials.push(url.searchParams.get('connectionId'));
      notifyDial();
      const outcome = outcomes.shift() ?? 'accept';
      if (outcome === 'reject') {
        socket.end('HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\n\r\n');
        return;
      }
      if (outcome === 'hang') {
        socket.on('error', () => {});
        hungSockets.push(socket);
        return;
      }
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (role === 'host-control') state.control = ws;
      else state.dataSockets.push(ws);
    });
  });
  const waitForDials = (count) => new Promise((resolve) => {
    const check = () => {
      if (state.dials.length >= count) resolve(true);
    };
    notifyDial = check;
    check();
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        wsUrl: `ws://127.0.0.1:${server.address().port}/`,
        state,
        waitForDials,
        send: (message) => state.control.send(JSON.stringify(message)),
        stop: () => new Promise((r) => {
          for (const client of wss.clients) client.terminate();
          for (const socket of hungSockets) socket.destroy();
          server.closeAllConnections();
          wss.close();
          server.close(() => r());
        }),
      });
    });
  });
};

describe('relay host-client data socket retry', () => {
  let relay;
  let host;
  let statuses;
  let markers;
  let dataDials;
  const waitForStatus = predicate => new Promise(resolve => {
    const listener = status => {
      if (predicate(status)) { statuses.off('status', listener); resolve(); }
    };
    statuses.on('status', listener);
  });

  afterEach(async () => {
    host?.stop();
    host = null;
    await relay?.stop();
    relay = null;
    vi.useRealTimers();
  });

  const startHost = async (outcomes) => {
    relay = await startScriptedRelay(outcomes);
    const identity = await buildIdentity();
    let markConnected;
    const connected = new Promise((resolve) => { markConnected = resolve; });
    statuses = new EventEmitter();
    markers = new EventEmitter();
    dataDials = [];
    vi.useFakeTimers();
    host = startRelayHost({
      relayUrl: relay.wsUrl,
      identity,
      getLocalPort: () => 1,
      createSocket: url => {
        const parsed = new URL(url);
        if (parsed.searchParams.get('role') === 'host-data') dataDials.push(parsed.searchParams.get('connectionId'));
        return new WebSocket(url);
      },
      onStatus: (status) => {
        if (status.state === 'connected') markConnected();
        statuses.emit('status', status);
      },
      onShareState: shareId => markers.emit(shareId),
      logger: { warn: () => {}, info: () => {} },
    });
    await connected;
  };

  it('dials a waiting client again after a dial the relay refused', async () => {
    await startHost(['reject', 'reject']);
    relay.send({ type: 'connected', connectionId: 'conn-retry' });

    // No second `connected` arrives: the host retries on its own.
    await waitForStatus(status => status.connectedClients === 0);
    const refusedAgain = waitForStatus(status => status.connectedClients === 0);
    await vi.advanceTimersByTimeAsync(1000);
    await refusedAgain;
    const opened = waitForStatus(status => status.connectedClients === 1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await relay.waitForDials(3)).toBe(true);
    expect(relay.state.dials).toEqual(['conn-retry', 'conn-retry', 'conn-retry']);
    await opened;
    expect(host.getStatus().connectedClients).toBe(1);
  }, 10000);

  it('gives up on a hung dial well inside the client handshake timeout and dials again', async () => {
    await startHost(['hang']);
    relay.send({ type: 'connected', connectionId: 'conn-hung' });

    expect(await relay.waitForDials(1)).toBe(true);
    const opened = waitForStatus(status => status.connectedClients === 1);
    await vi.advanceTimersByTimeAsync(5000 + 1000);
    expect(await relay.waitForDials(2)).toBe(true);
    await opened;
    expect(host.getStatus().connectedClients).toBe(1);
  }, 12000);

  it('stops retrying once the relay reports the client gone', async () => {
    await startHost(['reject', 'reject', 'reject']);
    relay.send({ type: 'connected', connectionId: 'conn-gone' });
    expect(await relay.waitForDials(1)).toBe(true);
    const processed = once(markers, 'disconnected');
    relay.send({ type: 'disconnected', connectionId: 'conn-gone' });
    relay.send({ type: 'share-state', shareId: 'disconnected' });
    await processed;

    await vi.advanceTimersByTimeAsync(1000 + 1);
    expect(relay.state.dials.length >= 2).toBe(false);
    expect(relay.state.dials).toEqual(['conn-gone']);
    expect(dataDials).toEqual(['conn-gone']);
  }, 10000);

  it('leaves a data socket that opened and then closed to the client reconnect', async () => {
    await startHost([]);
    const opened = waitForStatus(status => status.connectedClients === 1);
    relay.send({ type: 'connected', connectionId: 'conn-opened' });
    expect(await relay.waitForDials(1)).toBe(true);
    await opened;
    const closed = waitForStatus(status => status.connectedClients === 0);
    relay.state.dataSockets[0].close(1012, 'gone');

    await closed;
    await vi.advanceTimersByTimeAsync(1000 + 1);
    expect(relay.state.dials.length >= 2).toBe(false);
    expect(dataDials).toEqual(['conn-opened']);
  }, 10000);
});

// Bun's WebSocket fails a dial with an error whose message and `url` hold the
// whole dial URL, signed relay auth included. Node's `ws` never does, so these
// sockets stand in for Bun.
class BunLikeFailingSocket extends EventEmitter {
  constructor(url) {
    super();
    this.url = url;
    this.readyState = WebSocket.CONNECTING;
  }

  fail(reason) {
    this.readyState = WebSocket.CLOSED;
    this.emit('error', Object.assign(new Error(`WebSocket connection to '${this.url}' failed: ${reason}`), { url: this.url }));
    this.emit('close', 1006, Buffer.alloc(0));
  }

  close() {}

  terminate() {}

  ping() {}
}

describe('relay host-client control reconnect', () => {
  const fakeIdentity = {
    serverId: 'fake-server-id',
    hostEncPrivateKey: null,
    signRelayAuth: () => ({ ts: 1, sig: 'sig', pk: 'pk' }),
  };

  // Opens the control socket, has the relay close it with `code`, and reports
  // how many control dials follow at BACKOFF_BASE_MS from host-client.ts.
  const redialsAfterClose = async (code) => {
    vi.useFakeTimers();
    const sockets = [];
    const host = startRelayHost({
      relayUrl: 'wss://relay.example.test/ws',
      identity: fakeIdentity,
      getLocalPort: () => 1,
      logger: { warn: () => {} },
      createSocket: (url) => {
        const socket = new BunLikeFailingSocket(url);
        sockets.push(socket);
        return socket;
      },
    });
    try {
      const control = sockets[0];
      control.readyState = WebSocket.OPEN;
      control.emit('open');
      control.readyState = WebSocket.CLOSED;
      control.emit('close', code, Buffer.from('reason'));
      await vi.advanceTimersByTimeAsync(1000);
      return sockets.length - 1;
    } finally {
      host.stop();
      vi.useRealTimers();
    }
  };

  it('reconnects after a dropped control socket on the short backoff', async () => {
    expect(await redialsAfterClose(1006)).toBe(1);
  });

  it('holds off when another host with the same identity took the slot', async () => {
    expect(await redialsAfterClose(4001)).toBe(0);
  });

  // The relay retires a replaced control socket with a frame; the host closes
  // it with 1000, and the frame's code decides the reconnect.
  const redialsAfterRetire = async (code) => {
    vi.useFakeTimers();
    const sockets = [];
    const host = startRelayHost({
      relayUrl: 'wss://relay.example.test/ws',
      identity: fakeIdentity,
      getLocalPort: () => 1,
      logger: { warn: () => {} },
      createSocket: (url) => {
        const socket = new BunLikeFailingSocket(url);
        socket.close = (closeCode) => {
          socket.readyState = WebSocket.CLOSED;
          socket.emit('close', closeCode, Buffer.from(''));
        };
        sockets.push(socket);
        return socket;
      },
    });
    try {
      const control = sockets[0];
      control.readyState = WebSocket.OPEN;
      control.emit('open');
      control.emit('message', Buffer.from(JSON.stringify({ type: 'relay-retire', code, reason: 'retired' })), false);
      await vi.advanceTimersByTimeAsync(1000);
      return sockets.length - 1;
    } finally {
      host.stop();
      vi.useRealTimers();
    }
  };

  it('holds off when the relay retires the control socket as replaced', async () => {
    expect(await redialsAfterRetire(4001)).toBe(0);
  });

  it('reconnects when the relay retires an unresponsive control socket', async () => {
    expect(await redialsAfterRetire(4003)).toBe(1);
  });

  it('hands a share-state nudge to its listener and opens no data socket for it', () => {
    const sockets = [];
    const nudges = [];
    const host = startRelayHost({
      relayUrl: 'wss://relay.example.test/ws',
      identity: fakeIdentity,
      getLocalPort: () => 1,
      logger: { warn: () => {}, info: () => {} },
      onShareState: (shareId) => {
        nudges.push(shareId);
        throw new Error('listener failure stays here');
      },
      createSocket: (url) => {
        const socket = new BunLikeFailingSocket(url);
        sockets.push(socket);
        return socket;
      },
    });
    try {
      const control = sockets[0];
      control.readyState = WebSocket.OPEN;
      control.emit('open');
      control.emit('message', Buffer.from(JSON.stringify({ type: 'share-state', shareId: 'abc' })), false);
      control.emit('message', Buffer.from(JSON.stringify({ type: 'share-state', shareId: 7 })), false);
      expect(nudges).toEqual(['abc']);
      expect(sockets).toHaveLength(1);
    } finally {
      host.stop();
    }
  });

  // The relay accepted the dial and never answered the upgrade: no error, no close.
  it('redials a control socket whose opening handshake never completes', () => {
    vi.useFakeTimers();
    const sockets = [];
    const host = startRelayHost({
      relayUrl: 'wss://relay.example.test/ws',
      identity: fakeIdentity,
      getLocalPort: () => 1,
      logger: { warn: () => {}, info: () => {} },
      createSocket: (url) => {
        const socket = new BunLikeFailingSocket(url);
        socket.terminate = () => socket.fail('WebSocket is closed before the connection is established');
        sockets.push(socket);
        return socket;
      },
    });
    try {
      vi.advanceTimersByTime(14_999);
      expect(sockets).toHaveLength(1);

      vi.advanceTimersByTime(1 + 1000);
      expect(sockets).toHaveLength(2);
      expect(host.getStatus()).toMatchObject({ state: 'reconnecting', lastError: 'control socket open timeout' });
    } finally {
      host.stop();
      vi.useRealTimers();
    }
  });
});

describe('relay host-client relay retire', () => {
  it('drops a data socket the relay asks it to close', async () => {
    const sockets = [];
    let markClosed;
    const closed = new Promise(resolve => { markClosed = resolve; });
    const host = startRelayHost({
      relayUrl: 'wss://relay.example.test/ws',
      identity: { serverId: 'fake-server-id', hostEncPrivateKey: null, signRelayAuth: () => ({ ts: 1, sig: 'sig', pk: 'pk' }) },
      getLocalPort: () => 1,
      logger: { warn: () => {}, info: () => {} },
      createSocket: (url) => {
        const socket = new BunLikeFailingSocket(url);
        socket.closedWith = null;
        socket.close = (code) => { socket.closedWith = code; markClosed(); };
        sockets.push(socket);
        return socket;
      },
    });
    try {
      const control = sockets[0];
      control.readyState = WebSocket.OPEN;
      control.emit('open');
      control.emit('message', Buffer.from(JSON.stringify({ type: 'connected', connectionId: 'conn-1' })), false);
      const data = sockets[1];
      data.readyState = WebSocket.OPEN;
      data.emit('open');
      expect(host.getStatus().connectedClients).toBe(1);

      data.emit('message', Buffer.from(JSON.stringify({ type: 'relay-retire', code: 1001, reason: 'Client disconnected' })), false);
      await closed;

      expect(data.closedWith).toBe(1000);
      expect(host.getStatus().connectedClients).toBe(0);
    } finally {
      host.stop();
    }
  });
});

describe('relay host-client error redaction', () => {
  const fakeIdentity = {
    serverId: 'fake-server-id',
    hostEncPrivateKey: null,
    signRelayAuth: () => ({ ts: 1, sig: 'FAKE-SIGNATURE', pk: 'FAKE-PUBLIC-KEY' }),
  };

  it('keeps the signed relay auth out of logs and status when a dial fails', () => {
    const sockets = [];
    const warnings = [];
    const host = startRelayHost({
      relayUrl: 'wss://relay.example.test/ws',
      identity: fakeIdentity,
      getLocalPort: () => 1,
      logger: { warn: (line) => warnings.push(line) },
      createSocket: (url) => {
        const socket = new BunLikeFailingSocket(url);
        sockets.push(socket);
        return socket;
      },
    });

    try {
      const control = sockets[0];
      control.readyState = WebSocket.OPEN;
      control.emit('open');
      control.emit('message', Buffer.from(JSON.stringify({ type: 'connected', connectionId: 'conn-1' })), false);
      expect(sockets[1].url).toContain('sig=FAKE-SIGNATURE');
      sockets[1].fail('Expected 101 status code');
      control.fail('Failed to connect');

      const lastError = host.getStatus().lastError;
      expect(warnings).toEqual(["[Relay] host-data socket error: WebSocket connection to 'wss://relay.example.test/ws' failed: Expected 101 status code"]);
      expect(lastError).toBe("WebSocket connection to 'wss://relay.example.test/ws' failed: Failed to connect");
      for (const text of [...warnings, lastError]) {
        expect(text).not.toContain('FAKE-SIGNATURE');
        expect(text).not.toContain('FAKE-PUBLIC-KEY');
      }
    } finally {
      host.stop();
    }
  });
});

describe('proxy environment', () => {
  const PROXY_KEYS = ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'ALL_PROXY'];
  const teardowns = new Set();
  const runtimes = [
    ['Node', 'node', ['--import', new URL('../../../scripts/register-server-sources.mjs', import.meta.url).href]],
    ['Bun', process.versions.bun ? process.execPath : 'bun', []],
  ];

  // Runs a relay host in a child process whose only proxy settings are `env`,
  // the way the server starts: applyOutboundProxyFromEnv, then the host's own
  // dial. Resolves with the first CONNECT the fixture proxy sees, or with
  // `direct` once the host reports its control socket closed without one.
  const dialFromChild = async (runtime, relayUrl, env) => {
    const proxy = http.createServer((req, res) => { res.writeHead(502); res.end(); });
    const connects = [];
    proxy.on('connect', (req, socket) => {
      connects.push(req.url);
      // The child is killed with this tunnel still open; its reset is expected.
      socket.on('error', () => {});
      socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    });
    await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
    const proxyUrl = `http://127.0.0.1:${proxy.address().port}`;
    const childEnv = Object.fromEntries(Object.entries(process.env)
      .filter(([key]) => !PROXY_KEYS.includes(key.toUpperCase())));
    for (const [key, value] of Object.entries(env(proxyUrl))) childEnv[key] = value;

    const [, command, args] = runtime;
    const child = spawn(command, [...args, '--input-type=module', '--eval', `
      import { applyOutboundProxyFromEnv } from ${JSON.stringify(new URL('../outbound-proxy.js', import.meta.url).href)};
      import { startRelayHost } from ${JSON.stringify(new URL('./host-client.js', import.meta.url).href)};
      applyOutboundProxyFromEnv();
      startRelayHost({
        relayUrl: ${JSON.stringify(relayUrl)},
        identity: { serverId: 'proxy-test', signRelayAuth: () => ({ ts: 1, sig: 'sig', pk: 'pk' }) },
        getLocalPort: () => 1,
        logger: { warn: () => {}, info: (line) => console.log(line) },
      });
    `], { env: childEnv, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

    const teardown = async () => {
      if (!teardowns.delete(teardown)) return;
      child.kill();
      proxy.closeAllConnections?.();
      await new Promise((resolve) => proxy.close(resolve));
    };
    teardowns.add(teardown);
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    try {
      return await new Promise((resolve, reject) => {
        proxy.on('connect', (req) => resolve(req.url));
        child.stdout.on('data', (chunk) => {
          if (String(chunk).includes('[Relay] control socket closed') && connects.length === 0) resolve('direct');
        });
        child.on('error', reject);
        child.on('exit', (code) => reject(new Error(`child exited ${code}; stderr: ${stderr}`)));
      });
    } finally {
      await teardown();
    }
  };

  // A test that times out never reaches the fixture's `finally`.
  afterEach(async () => {
    await Promise.all([...teardowns].map((teardown) => teardown()));
  });

  for (const runtime of runtimes) {
    it(`dials a wss relay through HTTPS_PROXY on ${runtime[0]}`, async () => {
      expect(await dialFromChild(runtime, 'wss://upstream.invalid/ws', (proxyUrl) => ({ HTTPS_PROXY: proxyUrl })))
        .toBe('upstream.invalid:443');
    }, 15_000);

    it(`dials a relay NO_PROXY covers directly on ${runtime[0]}`, async () => {
      expect(await dialFromChild(runtime, 'wss://relay.upstream.invalid/ws', (proxyUrl) => ({ HTTPS_PROXY: proxyUrl, NO_PROXY: '.upstream.invalid' })))
        .toBe('direct');
    }, 15_000);
  }
});

describe('relayDialBypassesProxy', () => {
  it.each([
    ['wss://relay.example.com/ws', '*', true],
    ['wss://relay.example.com/ws', 'relay.example.com', true],
    ['wss://child.relay.example.com/ws', 'relay.example.com', false],
    ['wss://relay.example.com/ws', 'relay.example.com:443', true],
    ['wss://relay.example.com/ws', 'relay.example.com:8443', false],
    ['wss://example.com/ws', '.example.com', true],
    ['wss://relay.example.com/ws', '.example.com', true],
    ['wss://badexample.com/ws', '.example.com', false],
    ['wss://relay.example.com/ws', '*.example.com', true],
    ['ws://192.168.1.10:8080/ws', '192.168.1.1-192.168.1.100', true],
    ['ws://192.168.1.200:8080/ws', '192.168.1.1-192.168.1.100', false],
    ['ws://[fd00::1]:8080/ws', 'fd00::1', true],
    ['wss://[fd00::1]:8443/ws', '[fd00::1]:8443', true],
    ['wss://[fd00::1]:8443/ws', '[fd00::1]:9000', false],
    ['wss://[fd00::1]:8443/ws', '[fd00::1]', true],
    ['wss://[fd00::1]:8443/ws', 'fd00::1:8443', false],
    ['wss://[fd00::1:8443]/ws', 'fd00::1:8443', true],
    ['wss://[fd00::1]/ws', '[fd00::1]:443', true],
    ['wss://[fd00::1]:8443/ws', '[FD00:0:0::1]:8443', true],
    ['wss://[fd00::1]:8443/ws', 'fd00:0000:0000:0000:0000:0000:0000:0001', true],
    ['wss://[fd00::1]:8443/ws', '[fd00::2]:8443', false],
    ['wss://[fd00::1]:8443/ws', 'fe80::1%en0,[fd00::1]:8443', true],
    ['wss://[fd00::1]:8443/ws', '[fe80::1%en0]:8443,fd00::1', true],
    ['wss://relay.example.com/ws', 'fe80::1%en0', false],
    ['ws://127.0.0.2:8080/ws', '', true],
    ['ws://localhost:8080/ws', '', true],
    ['ws://[::1]:8080/ws', '', true],
    ['wss://relay.example.com/ws', 'other.example.org', false],
  ])('%s with NO_PROXY=%s bypasses: %s', (url, noProxy, expected) => {
    expect(relayDialBypassesProxy(url, noProxy)).toBe(expected);
  });
});
