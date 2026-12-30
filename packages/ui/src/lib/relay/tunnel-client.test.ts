// Unit tests for the relay tunnel client against an in-memory wire pair whose
// responder side is built from the SAME protocol modules (createHostHandshake +
// the tunnel codec). No network, no real WebSocket.

import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  exportPublicKeyJwk,
  generateEcdhKeyPair,
  type FrameDecryptor,
  type FrameEncryptor,
} from './crypto';
import { createHostHandshake } from './handshake';
import { RelayCloseCode, TunnelFrameType } from './protocol';
import { isAmbiguousTransportFailure } from './transport-error';
import {
  createFragmentAssembler,
  decodeFrameBatch,
  decodeJsonPayload,
  decodeTunnelFrame,
  encodeFrameBatch,
  encodeJsonPayload,
  encodeTunnelFrame,
  type TunnelFrame,
} from './tunnel-codec';
import {
  createRelayTunnelClient,
  isRelayLimitReached,
  type RelayTunnelClient,
  type TunnelWireSocket,
} from './tunnel-client';

const WS_OPEN = 1;
const WS_CLOSED = 3;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const isWsOpenPayload = (
  value: unknown,
): value is { path: string; query: string; protocols?: string[] } =>
  typeof value === 'object' && value !== null && typeof (value as { path?: unknown }).path === 'string';

const isHttpRequestPayload = (
  value: unknown,
): value is { method: string; path: string; query: string; headers: Record<string, string> } =>
  typeof value === 'object' && value !== null && typeof (value as { path?: unknown }).path === 'string';

class FakeEndpoint implements TunnelWireSocket {
  readyState = WS_OPEN;
  bufferedAmount = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  peer: FakeEndpoint | null = null;
  closed = false;
  // Count binary (encrypted) WS messages that cross this endpoint's send path —
  // the billable unit the batching optimization is designed to reduce.
  binarySent = 0;

  send(data: string | ArrayBuffer | Uint8Array): void {
    if (this.closed) return;
    if (typeof data !== 'string') this.binarySent += 1;
    const peer = this.peer;
    if (!peer) return;
    // Copy bytes so the receiver can't observe later mutation.
    const payload = typeof data === 'string' ? data : data instanceof Uint8Array ? data.slice() : new Uint8Array(data.slice(0));
    queueMicrotask(() => {
      if (peer.closed) return;
      peer.onmessage?.({ data: payload });
    });
  }

  close(code = 1000, reason = ''): void {
    if (this.closed) return;
    this.closed = true;
    this.readyState = WS_CLOSED;
    const peer = this.peer;
    queueMicrotask(() => this.onclose?.({ code, reason }));
    if (peer && !peer.closed) {
      peer.closed = true;
      peer.readyState = WS_CLOSED;
      queueMicrotask(() => peer.onclose?.({ code, reason }));
    }
  }
}

type MiniHostOptions = {
  silent?: boolean;
  onConnect?: () => void;
  // Delay handling of the first inbound text frame: with a delay longer than
  // the client's helloRetryMs this reproduces the first-connect race where the
  // client retries `hello` and the host answers every retry with `ready`.
  firstHelloDelayMs?: number;
  // Advertise batching from the host (default true = matches production).
  batch?: boolean;
  // Records every tunnel frame the host received, in arrival order.
  recordFrame?: (frame: TunnelFrame) => void;
};

// A minimal host responder wired to one endpoint. Answers a few routes so the
// client's HTTP/WS/abort paths can be exercised end to end.
const attachMiniHost = (endpoint: FakeEndpoint, hostPrivateKey: CryptoKey, options: MiniHostOptions = {}): void => {
  const handshake = createHostHandshake(hostPrivateKey, { batch: options.batch });
  let encryptor: FrameEncryptor | null = null;
  let decryptor: FrameDecryptor | null = null;
  let batchNegotiated = false;
  const assembler = createFragmentAssembler();
  const httpBodies = new Map<number, Uint8Array[]>();
  const aborted = new Set<number>();
  let sendChain: Promise<void> = Promise.resolve();
  let recvChain: Promise<void> = Promise.resolve();

  const sendFrame = (frame: Uint8Array): void => {
    sendChain = sendChain.then(async () => {
      if (!encryptor || endpoint.closed) return;
      // When batching is negotiated the client always expects a container tag,
      // so wrap even single frames (tag 0x00). The host here does not coalesce.
      const plaintext = batchNegotiated ? encodeFrameBatch([frame]) : frame;
      endpoint.send(await encryptor.encrypt(plaintext));
    });
  };

  const respondJson = (streamId: number, status: number, body: unknown): void => {
    sendFrame(encodeTunnelFrame(TunnelFrameType.HttpResponse, streamId, encodeJsonPayload({ status, headers: { 'content-type': 'application/json' } })));
    sendFrame(encodeTunnelFrame(TunnelFrameType.HttpBody, streamId, textEncoder.encode(JSON.stringify(body))));
    sendFrame(encodeTunnelFrame(TunnelFrameType.StreamEnd, streamId, new Uint8Array(0)));
  };

  const handleTunnelFrame = (frame: TunnelFrame): void => {
    options.recordFrame?.(frame);
    if (options.silent) return;
    if (frame.frameType === TunnelFrameType.Ping) {
      sendFrame(encodeTunnelFrame(TunnelFrameType.Pong, frame.streamId, new Uint8Array(0)));
      return;
    }
    if (frame.frameType === TunnelFrameType.HttpRequest) {
      const req = decodeJsonPayload(frame.payload, isHttpRequestPayload);
      httpBodies.set(frame.streamId, []);
      (endpoint as FakeEndpoint & { pendingPath?: Map<number, string> }).pendingPath ??= new Map();
      (endpoint as FakeEndpoint & { pendingPath: Map<number, string> }).pendingPath.set(frame.streamId, req.path);
      return;
    }
    if (frame.frameType === TunnelFrameType.HttpBody) {
      httpBodies.get(frame.streamId)?.push(frame.payload);
      return;
    }
    if (frame.frameType === TunnelFrameType.StreamAbort) {
      aborted.add(frame.streamId);
      return;
    }
    if (frame.frameType === TunnelFrameType.StreamEnd) {
      const paths = (endpoint as FakeEndpoint & { pendingPath?: Map<number, string> }).pendingPath;
      const path = paths?.get(frame.streamId) ?? '';
      const bodyChunks = httpBodies.get(frame.streamId) ?? [];
      const total = bodyChunks.reduce((sum, c) => sum + c.length, 0);
      const body = new Uint8Array(total);
      let off = 0;
      for (const c of bodyChunks) {
        body.set(c, off);
        off += c.length;
      }
      const streamId = frame.streamId;
      if (path === '/health') {
        respondJson(streamId, 200, { ok: true });
      } else if (path === '/echo-body') {
        sendFrame(encodeTunnelFrame(TunnelFrameType.HttpResponse, streamId, encodeJsonPayload({ status: 200, headers: {} })));
        sendFrame(encodeTunnelFrame(TunnelFrameType.HttpBody, streamId, body));
        sendFrame(encodeTunnelFrame(TunnelFrameType.StreamEnd, streamId, new Uint8Array(0)));
      } else if (path === '/stream') {
        sendFrame(encodeTunnelFrame(TunnelFrameType.HttpResponse, streamId, encodeJsonPayload({ status: 200, headers: {} })));
        const emit = (index: number): void => {
          if (aborted.has(streamId)) return;
          if (index >= 3) {
            sendFrame(encodeTunnelFrame(TunnelFrameType.StreamEnd, streamId, new Uint8Array(0)));
            return;
          }
          sendFrame(encodeTunnelFrame(TunnelFrameType.HttpBody, streamId, textEncoder.encode(`chunk${index};`)));
          setTimeout(() => emit(index + 1), 10);
        };
        emit(0);
      } else if (path === '/never-ends') {
        sendFrame(encodeTunnelFrame(TunnelFrameType.HttpResponse, streamId, encodeJsonPayload({ status: 200, headers: {} })));
        const pump = (): void => {
          if (aborted.has(streamId) || endpoint.closed) return;
          sendFrame(encodeTunnelFrame(TunnelFrameType.HttpBody, streamId, textEncoder.encode('tick;')));
          setTimeout(pump, 10);
        };
        pump();
      } else {
        respondJson(streamId, 404, { error: 'not found' });
      }
      return;
    }
    if (frame.frameType === TunnelFrameType.WsOpen) {
      const open = decodeJsonPayload(frame.payload, isWsOpenPayload);
      sendFrame(encodeTunnelFrame(TunnelFrameType.WsOpened, frame.streamId, encodeJsonPayload(open.protocols?.length ? { protocol: open.protocols[0] } : {})));
      return;
    }
    if (frame.frameType === TunnelFrameType.WsText) {
      const complete = assembler.push(frame);
      if (!complete) return;
      const text = textDecoder.decode(complete);
      sendFrame(encodeTunnelFrame(TunnelFrameType.WsText, frame.streamId, textEncoder.encode(`echo:${text}`)));
      return;
    }
    if (frame.frameType === TunnelFrameType.WsClose) {
      sendFrame(encodeTunnelFrame(TunnelFrameType.WsClose, frame.streamId, frame.payload));
    }
  };

  let firstHelloDelayed = false;
  endpoint.onmessage = (event) => {
    const data = event.data;
    recvChain = recvChain.then(async () => {
      if (typeof data === 'string') {
        if (options.firstHelloDelayMs && !firstHelloDelayed) {
          firstHelloDelayed = true;
          await new Promise((resolve) => setTimeout(resolve, options.firstHelloDelayMs));
        }
        const action = await handshake.handleText(data);
        if (action.type === 'established') {
          encryptor = action.channel.encryptor;
          decryptor = action.channel.decryptor;
          batchNegotiated = action.batch;
          if (action.replyText) endpoint.send(action.replyText);
          options.onConnect?.();
        } else if (action.type === 'send-text' && action.text) {
          endpoint.send(action.text);
        }
        return;
      }
      if (!decryptor) return;
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data as ArrayBuffer);
      const plaintext = await decryptor.decrypt(bytes);
      const frames = batchNegotiated ? decodeFrameBatch(plaintext) : [plaintext];
      for (const frame of frames) handleTunnelFrame(decodeTunnelFrame(frame));
    });
  };
};

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// Returns as soon as the condition holds, or at the deadline; the assertions that follow report a miss.
const waitUntil = async (condition: () => boolean, deadlineMs: number): Promise<void> => {
  const deadline = Date.now() + deadlineMs;
  while (!condition() && Date.now() < deadline) await wait(2);
};

const setupClient = async (
  hostOptions: MiniHostOptions = {},
  clientOverrides: Partial<Parameters<typeof createRelayTunnelClient>[0]> = {},
): Promise<{
  client: RelayTunnelClient;
  connectionCount: () => number;
  killWire: (code?: number) => void;
  sendTextToClient: (text: string) => void;
  clientBinaryCount: () => number;
  setBufferedAmount: (bytes: number) => void;
  connectionUrls: string[];
}> => {
  const hostKeyPair = await generateEcdhKeyPair();
  const hostPubJwk = await exportPublicKeyJwk(hostKeyPair.publicKey);
  let count = 0;
  const connectionUrls: string[] = [];
  let lastClientEndpoint: FakeEndpoint | null = null;
  let lastHostEndpoint: FakeEndpoint | null = null;
  const client = createRelayTunnelClient({
    relayUrl: 'wss://relay.test/ws',
    serverId: 'server-1',
    hostEncPubJwk: hostPubJwk,
    helloRetryMs: 20,
    pingIntervalMs: 40,
    pingTimeoutMs: 120,
    reconnectBaseDelayMs: 20,
    reconnectMaxDelayMs: 80,
    ...clientOverrides,
    createWireSocket: (url) => {
      connectionUrls.push(url);
      count += 1;
      const clientEndpoint = new FakeEndpoint();
      const hostEndpoint = new FakeEndpoint();
      clientEndpoint.peer = hostEndpoint;
      hostEndpoint.peer = clientEndpoint;
      lastClientEndpoint = clientEndpoint;
      lastHostEndpoint = hostEndpoint;
      attachMiniHost(hostEndpoint, hostKeyPair.privateKey, hostOptions);
      queueMicrotask(() => clientEndpoint.onopen?.());
      return clientEndpoint;
    },
  });
  return {
    client,
    connectionUrls,
    connectionCount: () => count,
    killWire: (code = 1006) => lastClientEndpoint?.close(code, 'killed'),
    sendTextToClient: (text: string) => lastHostEndpoint?.send(text),
    clientBinaryCount: () => lastClientEndpoint?.binarySent ?? 0,
    setBufferedAmount: (bytes) => {
      if (!lastClientEndpoint) throw new Error('No open wire');
      lastClientEndpoint.bufferedAmount = bytes;
    },
  };
};

let openClients: RelayTunnelClient[] = [];
afterEach(() => {
  for (const client of openClients) client.close();
  openClients = [];
});

const track = (client: RelayTunnelClient): RelayTunnelClient => {
  openClients.push(client);
  return client;
};

describe('createRelayTunnelClient', () => {
  test('reports client software on the initial connection and reconnect', async () => {
    const { client, connectionUrls, killWire } = await setupClient();
    track(client);
    await client.fetch('/health');
    killWire();
    await waitUntil(() => connectionUrls.length > 1, 100);
    await client.fetch('/health');
    expect(connectionUrls.length).toBeGreaterThanOrEqual(2);
    for (const url of connectionUrls) {
      const params = new URL(url).searchParams;
      expect(params.get('appId')).toBe('openchamber');
      expect(/^\d+\.\d+\.\d+/.test(params.get('appVersion') ?? '')).toBe(true);
      expect(params.get('platform')).toBe('web');
      expect(params.get('role')).toBe('client');
      expect(params.get('serverId')).toBe('server-1');
    }
  });

  test('performs concurrent fetches over one tunnel', async () => {
    const { client } = await setupClient();
    track(client);
    const [a, b, c] = await Promise.all([
      client.fetch('/health'),
      client.fetch('/health'),
      client.fetch('/echo-body', { method: 'POST', body: 'payload-xyz' }),
    ]);
    expect(a.status).toBe(200);
    expect(await a.json()).toEqual({ ok: true });
    expect(b.status).toBe(200);
    expect(await b.text()).toBe(await new Response('{"ok":true}').text());
    expect(await c.text()).toBe('payload-xyz');
  });

  test('a Blob streams through the encrypted wire only as the socket drains, without blocking other requests', async () => {
    const frames: TunnelFrame[] = [];
    const { client, setBufferedAmount } = await setupClient({ recordFrame: (frame) => frames.push(frame) });
    track(client);
    await client.fetch('/health');
    setBufferedAmount(2 ** 20);
    const progress: number[][] = [];
    let streamed = false;
    class Upload extends Blob {
      override stream() {
        streamed = true;
        return new ReadableStream<Uint8Array<ArrayBuffer>>({
          start(controller) {
            controller.enqueue(textEncoder.encode('first'));
            controller.enqueue(textEncoder.encode('second'));
            controller.close();
          },
        });
      }
    }
    const response = client.fetch('/echo-body', {
      method: 'POST', body: new Upload(['firstsecond'], { type: 'video/mp4' }),
      onUploadProgress: (sent, size) => progress.push([sent, size]),
    });
    expect(await (await client.fetch('/health')).json()).toEqual({ ok: true });
    expect(streamed).toBe(true);
    expect(progress).toEqual([]);
    expect(frames.some((frame) => frame.frameType === TunnelFrameType.HttpBody)).toBe(false);
    setBufferedAmount(0);
    expect(await (await response).text()).toBe('firstsecond');
    expect(progress).toEqual([[5, 11], [11, 11]]);
    const request = frames.filter((frame) => frame.frameType === TunnelFrameType.HttpRequest)
      .map((frame) => decodeJsonPayload(frame.payload, isHttpRequestPayload)).find((head) => head.method === 'POST');
    expect(request?.headers['content-type']).toBe('video/mp4');
  });

  test('cancelling while the wire is full stops reads and sends an abort instead of more body frames', async () => {
    const frames: TunnelFrame[] = [];
    const { client, setBufferedAmount } = await setupClient({ recordFrame: (frame) => frames.push(frame) });
    track(client);
    await client.fetch('/health');
    setBufferedAmount(2 ** 20);
    const controller = new AbortController();
    let closed = false;
    const body = new ReadableStream<Uint8Array>({
      pull(stream) { stream.enqueue(new Uint8Array(1024)); },
      cancel() { closed = true; },
    });
    const response = client.fetch('/echo-body', { method: 'POST', body, signal: controller.signal });
    await client.fetch('/health');
    controller.abort();
    expect(await response.catch((error) => error)).toMatchObject({ name: 'AbortError' });
    await wait(40);
    expect(closed).toBe(true);
    expect(frames.some((frame) => frame.frameType === TunnelFrameType.StreamAbort)).toBe(true);
    expect(frames.some((frame) => frame.frameType === TunnelFrameType.HttpBody)).toBe(false);
  });

  test('a body source with zero chunks still delivers an explicit empty body frame', async () => {
    const frames: TunnelFrame[] = [];
    const { client } = await setupClient({ recordFrame: (frame) => frames.push(frame) });
    track(client);
    const emptyStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.close();
      },
    });
    const response = await client.fetch('/echo-body', { method: 'POST', body: emptyStream });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('');
    // The head declares hasBody, so the host must see at least one HttpBody
    // frame — otherwise it treats the body as lost in transit and aborts.
    const request = frames.find((frame) => frame.frameType === TunnelFrameType.HttpRequest);
    expect(request).toBeDefined();
    const bodyFrames = frames.filter((frame) => frame.frameType === TunnelFrameType.HttpBody && frame.streamId === request!.streamId);
    expect(bodyFrames.length).toBe(1);
    expect(bodyFrames[0]!.payload.length).toBe(0);
  });

  test('streams a response body incrementally', async () => {
    const { client } = await setupClient();
    track(client);
    const response = await client.fetch('/stream');
    expect(response.body).not.toBeNull();
    const reader = response.body!.getReader();
    const chunks: string[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) chunks.push(textDecoder.decode(value));
    }
    expect(chunks.join('')).toBe('chunk0;chunk1;chunk2;');
    // The body arrived as multiple frames, not one buffered blob.
    expect(chunks.length).toBeGreaterThan(1);
  });

  // A POST that dies after dispatch may already have been processed by the
  // server. Callers must be able to tell that apart from a definite failure —
  // a prompt re-sent on this error produces a second AI response (#2425).
  test('tags an in-flight request killed by reconnect as an ambiguous failure', async () => {
    const { client, killWire } = await setupClient({ silent: true });
    track(client);
    const pending = client.fetch('/api/session/s1/prompt_async', { method: 'POST', body: '{}' });
    let caught: unknown = null;
    const settled = pending.catch((error: unknown) => {
      caught = error;
    });
    await wait(20);
    killWire();
    await settled;
    expect(caught).toBeInstanceOf(Error);
    expect(isAmbiguousTransportFailure(caught)).toBe(true);
  });

  test('opens, echoes, and closes a tunneled WebSocket', async () => {
    const { client } = await setupClient();
    track(client);
    const socket = client.openWebSocket('/api/global/event/ws?x=1');
    const opened = new Promise<void>((resolve) => {
      socket.onopen = () => resolve();
    });
    await opened;
    expect(socket.readyState).toBe(WS_OPEN);
    const message = new Promise<string>((resolve) => {
      socket.onmessage = (event) => {
        if (typeof event.data === 'string') resolve(event.data);
      };
    });
    socket.send('hello');
    expect(await message).toBe('echo:hello');
    const closed = new Promise<number>((resolve) => {
      socket.onclose = (event) => resolve(event.code);
    });
    socket.close(1000, 'done');
    await closed;
    expect(socket.readyState).toBe(WS_CLOSED);
  });

  test('fails open streams on reconnect and recovers on retry', async () => {
    const { client, connectionCount, killWire } = await setupClient();
    track(client);
    const response = await client.fetch('/never-ends');
    const reader = response.body!.getReader();
    await reader.read();
    const socket = client.openWebSocket('/api/event/ws');
    const socketClosed = new Promise<number>((resolve) => {
      socket.onclose = (event) => resolve(event.code);
    });
    const firstConnections = connectionCount();

    // Kill the relay socket: all open streams must fail so callers' retry
    // machinery recovers. Tunnel-killed sockets close with 1012.
    killWire();
    await expect(reader.read()).rejects.toThrow();
    expect(await socketClosed).toBe(1012);

    // The client reconnects a fresh wire and works again.
    const health = await client.fetch('/health');
    expect(health.status).toBe(200);
    expect(connectionCount()).toBeGreaterThan(firstConnections);
  });

  test('a relay retire frame drops the wire like a relay close and reconnects', async () => {
    const { client, connectionCount, sendTextToClient } = await setupClient();
    track(client);
    await client.fetch('/health');
    const firstConnections = connectionCount();

    sendTextToClient(JSON.stringify({ type: 'relay-retire', code: 1012, reason: 'Host went away, reconnect' }));

    await waitUntil(() => connectionCount() > firstConnections, 150);
    expect(connectionCount()).toBeGreaterThan(firstConnections);
    expect((await client.fetch('/health')).status).toBe(200);
  });

  test('a relay retire frame with a terminal code parks like that close', async () => {
    const { client, connectionCount, sendTextToClient } = await setupClient();
    track(client);
    await client.fetch('/health');
    const connections = connectionCount();

    sendTextToClient(JSON.stringify({ type: 'relay-retire', code: RelayCloseCode.DuplicateClient, reason: 'Duplicate client' }));

    await wait(150);
    expect(client.getStatus()).toMatchObject({
      state: 'error',
      lastError: 'relay connection replaced by another client',
      closeCode: RelayCloseCode.DuplicateClient,
    });
    expect(connectionCount()).toBe(connections);
  });

  test('reconnects when keepalive times out against a silent host', async () => {
    const { client, connectionCount } = await setupClient({ silent: true });
    track(client);
    // Wait for the first handshake to establish, then for the keepalive timeout
    // to fire and trigger a reconnect (a new wire connection).
    await waitUntil(() => connectionCount() > 1, 400);
    expect(connectionCount()).toBeGreaterThan(1);
  });

  test('outbound retries cannot hide a silent peer', async () => {
    const { client } = await setupClient({ silent: true }, {
      batch: false, pingTimeoutMs: 40, reconnectBaseDelayMs: 2000, reconnectMaxDelayMs: 2000,
    });
    track(client);
    let requests = 0;
    const timer = setInterval(() => {
      requests++;
      void client.fetch('/health').catch(() => undefined);
    }, 10);
    try {
      await wait(250);
      expect(requests).toBeGreaterThan(10);
      expect(client.getStatus()).toEqual({ state: 'reconnecting', lastError: 'relay keepalive timeout' });
    } finally {
      clearInterval(timer);
    }
  });

  test('continuing inbound stream data stays healthy without idle pings', async () => {
    const frames: TunnelFrame[] = [];
    const { client, connectionCount } = await setupClient({ recordFrame: frame => frames.push(frame) }, { batchWindowMs: 5 });
    track(client);
    const response = await client.fetch('/never-ends');
    await wait(250);
    expect(connectionCount()).toBe(1);
    expect(client.getStatus().state).toBe('connected');
    expect(frames.some(frame => frame.frameType === TunnelFrameType.Ping)).toBe(false);
    await response.body?.cancel();
  });

  for (const code of [RelayCloseCode.AuthFailed, RelayCloseCode.DuplicateClient, RelayCloseCode.LimitExceeded]) {
    test(`terminal relay rejection ${code} rejects subsequent HTTP and WS opens`, async () => {
      const { client, killWire, connectionCount } = await setupClient();
      track(client);
      await client.fetch('/health');
      killWire(code);
      await wait(10);
      expect(client.getStatus().state).toBe('error');
      expect(client.getStatus().terminal).toBe(true);
      const reason = client.getStatus().lastError;
      await expect(client.fetch('/health')).rejects.toThrow(reason);
      const socket = client.openWebSocket('/api/terminal/ws');
      const closed = await new Promise<string>(resolve => { socket.onclose = event => resolve(event.reason); });
      expect(closed).toBe(reason);
      await wait(100);
      expect(connectionCount()).toBe(1);
    });
  }

  test('survives duplicate ready frames from a slow first handshake (first-request 500 regression)', async () => {
    // firstHelloDelayMs > helloRetryMs (20ms): the client retries `hello`
    // several times, and the host answers every retry with `ready`. The
    // duplicate `ready` frames arrive after the client established and must
    // NOT reset the channel or fail the first in-flight request.
    const { client, connectionCount, sendTextToClient } = await setupClient({ firstHelloDelayMs: 70 });
    track(client);
    // First request in flight with a streamed response...
    const response = await client.fetch('/stream');
    const reader = response.body!.getReader();
    await reader.read();
    // ...when a straggler duplicate `ready` (the host's answer to a retried
    // hello) lands on the established channel. Real-world timing: the retry
    // answer crosses the relay ~helloRetryMs after the first `ready`.
    sendTextToClient(JSON.stringify({ t: 'ready', v: 1 }));
    const chunks: string[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) chunks.push(textDecoder.decode(value));
    }
    expect(chunks.join('')).toContain('chunk');
    expect(connectionCount()).toBe(1);
    expect(client.getStatus().state).toBe('connected');
    const again = await client.fetch('/health');
    expect(again.status).toBe(200);
    expect(connectionCount()).toBe(1);
  });

  test('fails closed on non-ready plaintext after establishment', async () => {
    const { client, connectionCount, sendTextToClient } = await setupClient();
    track(client);
    await client.fetch('/health');
    expect(connectionCount()).toBe(1);
    sendTextToClient('{"anything":"plaintext"}');
    // The channel must reset (fail closed) and the client reconnect a new wire.
    await waitUntil(() => connectionCount() > 1, 150);
    expect(connectionCount()).toBeGreaterThan(1);
  });

  test('a request that needs no answer survives a host that answers anyway', async () => {
    const heads: string[] = [];
    const { client } = await setupClient({
      recordFrame: (frame) => { if (frame.frameType === TunnelFrameType.HttpRequest) heads.push(textDecoder.decode(frame.payload)); },
    });
    track(client);
    await client.notify?.('/health', { method: 'POST', body: '{}' });
    expect(await (await client.fetch('/health')).json()).toEqual({ ok: true });
    expect(heads.length).toBe(2);
    expect(heads[0]).toContain('x-openchamber-tunnel-no-answer');
    expect(client.getStatus().state).toBe('connected');
  });

  test('publishes status transitions to subscribers', async () => {
    const { client } = await setupClient();
    track(client);
    const seen: string[] = [];
    client.subscribeStatus((status) => seen.push(status.state));
    await client.fetch('/health');
    expect(seen).toContain('connected');
  });

  test('sends a burst of WS messages in order, without waiting for the batch window, in few wire messages', async () => {
    const received: TunnelFrame[] = [];
    const { client, clientBinaryCount } = await setupClient(
      { recordFrame: (frame) => received.push(frame) },
      { batchWindowMs: 60_000 },
    );
    track(client);
    const socket = client.openWebSocket('/api/event/ws');
    await new Promise<void>((resolve) => {
      socket.onopen = () => resolve();
    });

    const echoes: string[] = [];
    socket.onmessage = (event) => {
      if (typeof event.data === 'string') echoes.push(event.data);
    };

    const BURST = 50;
    const baseline = clientBinaryCount(); // WsOpen etc. before the burst
    for (let i = 0; i < BURST; i += 1) socket.send(`m${i}`);

    // Far less than the batch window: nothing here may wait for it.
    const deadline = Date.now() + 2_000;
    while (echoes.length < BURST && Date.now() < deadline) await wait(1);
    const burstWireMessages = clientBinaryCount() - baseline;

    const bodyFrames = received.filter((f) => f.frameType === TunnelFrameType.WsText);
    expect(bodyFrames.length).toBe(BURST);
    // Order preserved: the host saw m0..m49 in sequence.
    expect(bodyFrames.map((f) => textDecoder.decode(f.payload))).toEqual(
      Array.from({ length: BURST }, (_, i) => `m${i}`),
    );
    // Echoes arrived in order too.
    expect(echoes).toEqual(Array.from({ length: BURST }, (_, i) => `echo:m${i}`));

    // At most 32 frames share one encrypted message.
    expect(burstWireMessages).toBe(2);
  });

  test('a request with a body travels as one wire message', async () => {
    const received: TunnelFrame[] = [];
    const { client, clientBinaryCount } = await setupClient({ recordFrame: (frame) => received.push(frame) });
    track(client);
    await client.fetch('/health');
    const baseline = clientBinaryCount();
    received.length = 0;
    await client.fetch('/health', { method: 'POST', body: '{"visible":true}' });
    expect(received.map((frame) => frame.frameType)).toEqual([
      TunnelFrameType.HttpRequest, TunnelFrameType.HttpBody, TunnelFrameType.StreamEnd,
    ]);
    expect(clientBinaryCount() - baseline).toBe(1);
  });

  test('keepalive: no ping while frames flow, ping fires after idle', async () => {
    const pings: number[] = [];
    const { client } = await setupClient(
      {
        recordFrame: (frame) => {
          if (frame.frameType === TunnelFrameType.Ping) pings.push(Date.now());
        },
      },
      { pingIntervalMs: 40, pingTimeoutMs: 5_000, batchWindowMs: 20 },
    );
    track(client);
    const socket = client.openWebSocket('/api/event/ws');
    await new Promise<void>((resolve) => {
      socket.onopen = () => resolve();
    });

    // Keep traffic flowing faster than the ping interval for a few intervals.
    const busyUntil = Date.now() + 200;
    while (Date.now() < busyUntil) {
      socket.send('keepbusy');
      await wait(10);
    }
    expect(pings.length).toBe(0);

    // Now go idle: a ping must appear once we exceed the interval.
    await waitUntil(() => pings.length > 0, 150);
    expect(pings.length).toBeGreaterThan(0);
  });

  test('negotiates legacy (no batch) when the host does not advertise batching', async () => {
    // Host advertises batch:false -> both directions fall back to one frame per
    // encrypted message. Everything still works end to end.
    const { client } = await setupClient({ batch: false });
    track(client);
    const socket = client.openWebSocket('/api/event/ws');
    await new Promise<void>((resolve) => {
      socket.onopen = () => resolve();
    });
    const message = new Promise<string>((resolve) => {
      socket.onmessage = (event) => {
        if (typeof event.data === 'string') resolve(event.data);
      };
    });
    socket.send('legacy');
    expect(await message).toBe('echo:legacy');
    const health = await client.fetch('/health');
    expect(health.status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Terminal close recovery.
// A relay close code in TERMINAL_RELAY_CLOSE_CODES (auth failed, duplicate
// client, limit exceeded) parks the client in 'error' without the usual backoff —
// but those codes occur transiently in the field (relay-side stale state after
// a host restart, a same-identity probe dial taking the leg). Without a
// recovery path the only remedy is recreating the client (= force-restarting
// the mobile app). These tests pin the recovery paths: the visibility/online
// wake, and one slow retry for every refusal but the limit.

describe('terminal close recovery', () => {
  // Minimal window/document shims, installed only for this block: the wake
  // path installs listeners only when these exist, and 'visible' keeps
  // isOfflineOrHidden() false.
  type ShimListener = () => void;
  const shimEvents = new Map<string, Set<ShimListener>>();
  const shimAddEventListener = (type: string, listener: ShimListener): void => {
    let listeners = shimEvents.get(type);
    if (!listeners) {
      listeners = new Set<ShimListener>();
      shimEvents.set(type, listeners);
    }
    listeners.add(listener);
  };
  const shimRemoveEventListener = (type: string, listener: ShimListener): void => {
    shimEvents.get(type)?.delete(listener);
  };
  const fireShimEvent = (type: string): void => {
    for (const listener of [...(shimEvents.get(type) ?? [])]) listener();
  };
  beforeEach(() => {
    Object.defineProperty(globalThis, 'window', {
      value: { addEventListener: shimAddEventListener, removeEventListener: shimRemoveEventListener },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: { visibilityState: 'visible', addEventListener: shimAddEventListener, removeEventListener: shimRemoveEventListener },
      configurable: true,
      writable: true,
    });
  });
  afterEach(() => {
    shimEvents.clear();
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'document');
  });

  for (const code of [RelayCloseCode.AuthFailed, RelayCloseCode.DuplicateClient]) {
    test(`a refusal ${code} left by a host restart is retried on its own while the app stays open`, async () => {
      const { client, connectionCount, killWire } = await setupClient({}, { terminalRetryDelayMs: 60 });
      track(client);
      await client.fetch('/health');
      killWire(code);
      await waitUntil(() => client.getStatus().terminal === true, 1_000);
      await waitUntil(() => client.getStatus().state === 'connected', 1_000);
      expect((await client.fetch('/health')).status).toBe(200);
      expect(connectionCount()).toBe(2);
    });
  }

  test('a refusal is not retried on a timer while the app is hidden, only on return', async () => {
    const { client, connectionCount, killWire } = await setupClient({}, { terminalRetryDelayMs: 20 });
    track(client);
    await client.fetch('/health');
    Object.assign(document, { visibilityState: 'hidden' });
    killWire(RelayCloseCode.DuplicateClient);
    await wait(100);
    expect(connectionCount()).toBe(1);
    Object.assign(document, { visibilityState: 'visible' });
    fireShimEvent('visibilitychange');
    expect((await client.fetch('/health')).status).toBe(200);
    expect(connectionCount()).toBe(2);
  });

  test('a limit refusal carries its close code and parks without redialing', async () => {
    const { client, connectionCount, killWire } = await setupClient({}, { terminalRetryDelayMs: 20 });
    track(client);
    await client.fetch('/health');
    const before = connectionCount();
    killWire(RelayCloseCode.LimitExceeded);
    await wait(200);
    expect(client.getStatus()).toEqual({
      state: 'error',
      lastError: 'relay connection limit reached',
      terminal: true,
      closeCode: RelayCloseCode.LimitExceeded,
    });
    expect(isRelayLimitReached(client.getStatus())).toBe(true);
    expect(connectionCount()).toBe(before);
  });

  test('other terminal refusals are not read as the limit', async () => {
    const { client, killWire } = await setupClient();
    track(client);
    await client.fetch('/health');
    killWire(RelayCloseCode.AuthFailed);
    await wait(60);
    expect(client.getStatus().closeCode).toBe(RelayCloseCode.AuthFailed);
    expect(isRelayLimitReached(client.getStatus())).toBe(false);
  });

  test('retry() makes one fresh attempt from a terminal park and clears the limit state', async () => {
    const { client, connectionCount, killWire } = await setupClient();
    track(client);
    await client.fetch('/health');
    const before = connectionCount();
    killWire(RelayCloseCode.LimitExceeded);
    await wait(60);
    client.retry();
    const health = await client.fetch('/health');
    expect(health.status).toBe(200);
    expect(connectionCount()).toBe(before + 1);
    expect(client.getStatus()).toEqual({ state: 'connected' });
    expect(isRelayLimitReached(client.getStatus())).toBe(false);
  });

  test('retry() does nothing while the tunnel is not parked', async () => {
    const { client, connectionCount } = await setupClient();
    track(client);
    await client.fetch('/health');
    const before = connectionCount();
    client.retry();
    await wait(60);
    expect(connectionCount()).toBe(before);
    expect(client.getStatus().state).toBe('connected');
  });


  test('visibility wake revives a terminal-dead client without a restart', async () => {
    const { client, connectionCount, killWire } = await setupClient();
    track(client);
    await client.fetch('/health');
    const before = connectionCount();
    killWire(RelayCloseCode.DuplicateClient);
    await wait(60);
    expect(client.getStatus().state).toBe('error');
    // The user foregrounds the app: visibilitychange -> wake -> one fresh
    // connect attempt. This is the field remedy (open the app) made automatic.
    fireShimEvent('visibilitychange');
    const health = await client.fetch('/health');
    expect(health.status).toBe(200);
    expect(connectionCount()).toBe(before + 1);
    expect(client.getStatus().state).toBe('connected');
  });
});
