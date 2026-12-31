// Cross-compatibility: the JS host e2ee must interoperate with the normative TS
// modules in packages/ui/src/lib/relay. bun runs TS directly, so import the TS
// client handshake and drive a full TS-client <-> JS-host exchange both ways.

import { describe, expect, it } from 'bun:test';

import { createHostHandshake, exportPublicKeyJwk, generateEcdhKeyPair } from './e2ee.js';
import { createClientHandshake } from '../../../../ui/src/lib/relay/handshake.ts';
import {
  TunnelFrameType as JsFrameType,
  createOutboundFrameBatcher as hostBatcher,
  decodeFrameBatch as jsDecodeBatch,
  decodeTunnelFrame as jsDecode,
  encodeFrameBatch as jsEncodeBatch,
  encodeTunnelFrame as jsEncode,
  decodeDeliveryAck,
} from './tunnel-codec.js';
import {
  decodeFrameBatch as tsDecodeBatch,
  createOutboundFrameBatcher as clientBatcher,
  decodeTunnelFrame as tsDecode,
  encodeFrameBatch as tsEncodeBatch,
  encodeTunnelFrame as tsEncode,
  encodeDeliveryAck,
} from '../../../../ui/src/lib/relay/tunnel-codec.ts';
import { TunnelFrameType as TsFrameType } from '../../../../ui/src/lib/relay/protocol.ts';
import { createHostHandshake as createTsHostHandshake } from '../../../../ui/src/lib/relay/handshake.ts';
import { createStreamIdAllocator as tsStreamIds } from '../../../../ui/src/lib/relay/tunnel-codec.ts';
import { createClientHandshake as createServerClientHandshake } from './client-handshake.js';
import { createStreamIdAllocator as serverStreamIds, encodeDeliveryAck as serverEncodeDeliveryAck } from './tunnel-codec.js';
import { createRelayTunnelClient } from './tunnel-client.js';
import { startRelayFixture } from './relay-fixture.test-support.js';
import { gzipSync } from 'node:zlib';

const exchange = async (clientChannel, hostChannel) => {
  const up = await hostChannel.decryptor.decrypt(await clientChannel.encryptor.encrypt(new TextEncoder().encode('up')));
  const down = await clientChannel.decryptor.decrypt(await hostChannel.encryptor.encrypt(new TextEncoder().encode('down')));
  return [new TextDecoder().decode(up), new TextDecoder().decode(down)];
};

describe('relay JS-host <-> TS-client cross compatibility', () => {
  for (const [name, create, decode] of [['host', hostBatcher, (frames) => frames], ['client', clientBatcher, tsDecodeBatch]]) {
    it(`${name} delivers the first body per stream and terminal input without advancing the clock`, () => {
      const received = [];
      const batcher = create({ now: () => 1, sendBatch: (batch) => received.push(...decode(batch)) });
      const send = (type, id) => batcher.enqueue(jsEncode(type, id, new Uint8Array([1])));
      try {
        for (const id of [1, 3]) {
          send(JsFrameType.HttpRequest, id);
          send(JsFrameType.HttpBody, id);
          expect(received.at(-1)[0]).toBe(JsFrameType.HttpBody);
        }
        send(JsFrameType.HttpBody, 3);
        expect(received).toHaveLength(4);
        for (const type of [JsFrameType.WsText, JsFrameType.WsBinary]) {
          send(type, 5);
          expect(received.at(-1)[0]).toBe(type);
        }
        expect(received).toHaveLength(7);
      } finally { batcher.dispose(); }
    });
  }
  it('negotiates flow control independently of batching, with legacy fallback on either side', async () => {
    const keys = await generateEcdhKeyPair();
    const pub = await exportPublicKeyJwk(keys.publicKey);
    for (const batch of [false, true]) {
      for (const clientFlow of [false, true]) {
        for (const hostFlow of [false, true]) {
          const client = await createClientHandshake(pub, { batch, flowControl: clientFlow });
          const host = createHostHandshake(keys.privateKey, { batch, flowControl: hostFlow });
          const ready = await host.handleText(client.helloText);
          const established = await client.handleText(ready.replyText);
          expect(ready.flowControl).toBe(clientFlow && hostFlow);
          expect(established.flowControl).toBe(clientFlow && hostFlow);
          expect(established.batch).toBe(batch);
          expect((await host.handleText(client.helloText)).text).toBe(ready.replyText);
        }
      }
    }
    expect(TsFrameType).toMatchObject(JsFrameType);
    for (const bytes of [0, 8197, 2 ** 32 + 17, Number.MAX_SAFE_INTEGER]) {
      expect(decodeDeliveryAck(encodeDeliveryAck(bytes))).toBe(bytes);
    }
    expect(() => decodeDeliveryAck(new Uint8Array(7))).toThrow();
    expect(() => decodeDeliveryAck(new Uint8Array(8).fill(255))).toThrow();
  });
  it('completes a handshake and exchanges frames both ways', async () => {
    const hostKeys = await generateEcdhKeyPair();
    const hostPubJwk = await exportPublicKeyJwk(hostKeys.publicKey);

    const jsHost = createHostHandshake(hostKeys.privateKey);
    const tsClient = await createClientHandshake(hostPubJwk);

    // TS client hello -> JS host establishes and replies ready.
    const hostAction = await jsHost.handleText(tsClient.helloText);
    expect(hostAction.type).toBe('established');
    const hostChannel = hostAction.channel;

    // JS host ready -> TS client establishes.
    const clientAction = await tsClient.handleText(hostAction.replyText);
    expect(clientAction.type).toBe('established');
    const clientChannel = clientAction.channel;

    // TS client -> JS host.
    const up = new TextEncoder().encode('ts client speaking');
    const upPlain = await hostChannel.decryptor.decrypt(await clientChannel.encryptor.encrypt(up));
    expect(new TextDecoder().decode(upPlain)).toBe('ts client speaking');

    // JS host -> TS client.
    const down = new TextEncoder().encode('js host replying');
    const downPlain = await clientChannel.decryptor.decrypt(await hostChannel.encryptor.encrypt(down));
    expect(new TextDecoder().decode(downPlain)).toBe('js host replying');
  });

  it('tunnel frames are byte-compatible across TS and JS codecs', () => {
    const payload = new TextEncoder().encode('{"method":"GET"}');
    const tsFrame = tsEncode(TsFrameType.HttpRequest, 5, payload);
    const jsFrame = jsEncode(JsFrameType.HttpRequest, 5, payload);
    expect(Array.from(jsFrame)).toEqual(Array.from(tsFrame));

    const decodedByJs = jsDecode(tsFrame);
    const decodedByTs = tsDecode(jsFrame);
    expect(decodedByJs.streamId).toBe(5);
    expect(decodedByTs.streamId).toBe(5);
    expect(decodedByJs.frameType).toBe(TsFrameType.HttpRequest);
  });

  it('negotiates batching between a TS client and a JS host, then exchanges a batch', async () => {
    const hostKeys = await generateEcdhKeyPair();
    const hostPubJwk = await exportPublicKeyJwk(hostKeys.publicKey);

    const jsHost = createHostHandshake(hostKeys.privateKey);
    const tsClient = await createClientHandshake(hostPubJwk);

    const hostAction = await jsHost.handleText(tsClient.helloText);
    expect(hostAction.type).toBe('established');
    expect(hostAction.batch).toBe(true);
    const clientAction = await tsClient.handleText(hostAction.replyText);
    expect(clientAction.type).toBe('established');
    expect(clientAction.batch).toBe(true);

    // TS client encodes a multi-frame batch -> JS host decodes it byte-identically.
    const frames = [
      tsEncode(TsFrameType.HttpBody, 1, new TextEncoder().encode('alpha')),
      tsEncode(TsFrameType.HttpBody, 1, new TextEncoder().encode('beta')),
      tsEncode(TsFrameType.HttpBody, 1, new TextEncoder().encode('gamma')),
    ];
    const overWire = await hostAction.channel.decryptor.decrypt(
      await clientAction.channel.encryptor.encrypt(tsEncodeBatch(frames)),
    );
    const jsFrames = jsDecodeBatch(overWire);
    expect(jsFrames.length).toBe(3);
    jsFrames.forEach((frame, index) => expect(Array.from(frame)).toEqual(Array.from(frames[index])));

    // JS host encodes a batch -> TS client decodes it.
    const downFrames = [
      jsEncode(JsFrameType.HttpBody, 1, new TextEncoder().encode('down-1')),
      jsEncode(JsFrameType.HttpBody, 1, new TextEncoder().encode('down-2')),
    ];
    const downWire = await clientAction.channel.decryptor.decrypt(
      await hostAction.channel.encryptor.encrypt(jsEncodeBatch(downFrames)),
    );
    const tsFrames = tsDecodeBatch(downWire);
    expect(tsFrames.length).toBe(2);
    tsFrames.forEach((frame, index) => expect(Array.from(frame)).toEqual(Array.from(downFrames[index])));
  });

  it('falls back to legacy (no batch) when either peer does not advertise batching', async () => {
    const hostKeys = await generateEcdhKeyPair();
    const hostPubJwk = await exportPublicKeyJwk(hostKeys.publicKey);

    // Legacy JS host (batch:false) vs batch-capable TS client -> batching off.
    const legacyHost = createHostHandshake(hostKeys.privateKey, { batch: false });
    const tsClient = await createClientHandshake(hostPubJwk);
    const hostAction = await legacyHost.handleText(tsClient.helloText);
    expect(hostAction.type).toBe('established');
    expect(hostAction.batch).toBe(false);
    const clientAction = await tsClient.handleText(hostAction.replyText);
    expect(clientAction.type).toBe('established');
    expect(clientAction.batch).toBe(false);

    // Legacy wire: plaintext is a single raw tunnel frame (no container tag).
    const frame = tsEncode(TsFrameType.HttpBody, 1, new TextEncoder().encode('legacy'));
    const overWire = await hostAction.channel.decryptor.decrypt(
      await clientAction.channel.encryptor.encrypt(frame),
    );
    expect(jsDecode(overWire).frameType).toBe(JsFrameType.HttpBody);

    // Batch-capable JS host vs legacy TS client (batch:false) -> also off.
    const host2 = createHostHandshake(hostKeys.privateKey);
    const legacyClient = await createClientHandshake(hostPubJwk, { batch: false });
    const host2Action = await host2.handleText(legacyClient.helloText);
    expect(host2Action.batch).toBe(false);
    const client2Action = await legacyClient.handleText(host2Action.replyText);
    expect(client2Action.batch).toBe(false);
  });

  it('the server port of the client handshakes with the JS host and with the TS host, with the same negotiation', async () => {
    const keys = await generateEcdhKeyPair();
    const pub = await exportPublicKeyJwk(keys.publicKey);
    for (const createHost of [createHostHandshake, createTsHostHandshake]) {
      for (const batch of [false, true]) {
        for (const flowControl of [false, true]) {
          const client = await createServerClientHandshake(pub, { batch, flowControl });
          const host = createHost(keys.privateKey, { batch: true, flowControl: true });
          const ready = await host.handleText(client.helloText);
          expect(ready.type).toBe('established');
          const established = await client.handleText(ready.replyText);
          expect(established.type).toBe('established');
          expect([established.batch, established.flowControl]).toEqual([batch, flowControl]);
          expect([ready.batch, ready.flowControl]).toEqual([batch, flowControl]);
          expect(await exchange(established.channel, ready.channel)).toEqual(['up', 'down']);
          expect((await client.handleText(ready.replyText)).type).toBe('ignore');
          expect((await client.handleText('{"t":"hello"}')).type).toBe('fail');
        }
      }
    }
  });

  it('the server port numbers streams and acknowledges delivery byte for byte as the TS client does', () => {
    const server = serverStreamIds();
    const ts = tsStreamIds();
    expect([server.next(), server.next(), server.next()]).toEqual([ts.next(), ts.next(), ts.next()]);
    for (const bytes of [0, 8197, 2 ** 32 + 17]) {
      expect(Array.from(serverEncodeDeliveryAck(bytes))).toEqual(Array.from(encodeDeliveryAck(bytes)));
      expect(decodeDeliveryAck(serverEncodeDeliveryAck(bytes))).toBe(bytes);
    }
  });

  it('the server port of the tunnel client carries HTTP, gzip, streamed bodies and a WebSocket through the real host', async () => {
    const { WebSocketServer } = await import('ws');
    const sockets = new WebSocketServer({ noServer: true });
    const fixture = await startRelayFixture((req, res) => {
      if (req.headers.authorization !== 'Bearer fixture-token') {
        res.writeHead(401).end();
        return;
      }
      if (req.url === '/api/big') {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ text: 'x'.repeat(4096) }));
        return;
      }
      if (req.url === '/api/gz') {
        res.writeHead(200, { 'content-type': 'application/octet-stream' }).end(gzipSync('not decoded twice'));
        return;
      }
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => res.writeHead(200, { 'content-type': 'text/plain' }).end(`${req.method} ${req.url} ${Buffer.concat(chunks).toString()}`));
    }, {
      onUpgrade: (req, socket, head) => sockets.handleUpgrade(req, socket, head, (ws) => ws.on('message', (data, binary) => ws.send(data, { binary }))),
    });
    const client = createRelayTunnelClient({ ...fixture.route, appVersion: '9.9.9', platform: 'test-hub' });
    try {
      const headers = { authorization: 'Bearer fixture-token' };
      const big = await client.fetch('/api/big', { headers });
      expect((await big.json()).text).toHaveLength(4096);
      const opaque = await client.fetch('/api/gz', { headers });
      expect(Buffer.from(await opaque.arrayBuffer()).equals(gzipSync('not decoded twice'))).toBe(true);
      expect(opaque.headers.get('x-openchamber-tunnel-content-encoding')).toBeNull();
      expect(big.headers.get('x-openchamber-tunnel-content-encoding')).toBeNull();
      async function* parts() {
        yield new TextEncoder().encode('one ');
        yield new TextEncoder().encode('two');
      }
      const posted = await client.fetch('/api/echo?q=1', { method: 'POST', headers, body: parts() });
      expect(await posted.text()).toBe('POST /api/echo?q=1 one two');
      expect((await client.fetch('/api/echo')).status).toBe(401);
      const socket = client.openWebSocket('/api/terminal/ws?oc_url_token=t');
      const echoed = await new Promise((resolve, reject) => {
        socket.onopen = () => socket.send('ping');
        socket.onmessage = (event) => resolve(event.data);
        socket.onclose = (event) => reject(new Error(`closed ${event.code} ${event.reason}`));
      });
      expect(echoed).toBe('ping');
      socket.close();
      expect(fixture.clientUrls[0].searchParams.get('appVersion')).toBe('9.9.9');
      expect(fixture.clientUrls[0].searchParams.get('platform')).toBe('test-hub');
    } finally {
      client.close();
      for (const ws of sockets.clients) ws.terminate();
      sockets.close();
      fixture.close();
    }
  });
});
