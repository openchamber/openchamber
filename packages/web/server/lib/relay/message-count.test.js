import { afterEach, describe, expect, spyOn, test } from 'bun:test';

import { startRelayFixture } from './relay-fixture.test-support.js';
import { createRelayTunnelClient as createServerClient } from './tunnel-client.js';
import { createRelayTunnelClient as createUiClient } from '../../../../ui/src/lib/relay/tunnel-client.ts';

const cleanups = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

// Counts what each side sends into the relay, the unit the relay is billed in.
const start = async (create) => {
  const counts = { up: 0, down: 0 };
  const stream = { write: null };
  const bodies = [];
  const fixture = await startRelayFixture((req, res) => {
    if (req.url === '/api/event') {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(':open\n\n');
      stream.write = (text) => res.write(text);
      return;
    }
    if (req.url === '/api/large') {
      res.setHeader('content-type', 'application/octet-stream');
      res.end(Buffer.alloc(1024 * 1024, 7));
      return;
    }
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      if (body) bodies.push(body);
      res.setHeader('content-type', 'application/json');
      res.end('{"ok":true}');
    });
  }, {
    onClient: (socket) => {
      socket.on('message', (_data, binary) => { if (binary) counts.up += 1; });
      const send = socket.send.bind(socket);
      socket.send = (data, options) => {
        if (options?.binary) counts.down += 1;
        send(data, options);
      };
    },
  });
  cleanups.push(fixture.close);
  const { relayUrl, serverId, hostEncPubJwk } = fixture.route;
  const client = create({ relayUrl, serverId, hostEncPubJwk, appVersion: '1.0.0', platform: 'test' });
  cleanups.push(client.close);
  // One round trip: whatever was sent before it has reached the relay.
  const settle = async () => { await (await client.fetch('/api/settle')).text(); };
  await settle();
  return { client, counts, stream, bodies, settle, reset: () => { counts.up = 0; counts.down = 0; } };
};

for (const [name, create] of [['the UI client', createUiClient], ['the server client', createServerClient]]) {
  describe(`relay messages of ${name}`, () => {
    test('a small request costs one message each way', async () => {
      const { client, counts, reset } = await start(create);
      reset();
      for (let index = 0; index < 5; index += 1) {
        const response = await client.fetch('/api/push/visibility', { method: 'POST', body: '{"visible":true}' });
        expect(await response.json()).toEqual({ ok: true });
      }
      expect(counts.up).toBe(5);
      expect(counts.down).toBeLessThanOrEqual(6);
    });

    if (create === createUiClient) {
      test('a request that needs no answer brings none, and shares a message with what is sent next', async () => {
        const { client, counts, bodies, settle, reset } = await start(create);
        reset();
        await client.notify?.('/api/push/visibility', { method: 'POST', body: '{"visible":true}' });
        await settle();
        expect(bodies).toEqual(['{"visible":true}']);
        expect(counts).toEqual({ up: 1, down: 1 });
      });
    }

    test('small stream events are not acknowledged one by one', async () => {
      const { client, counts, stream, settle, reset } = await start(create);
      const response = await client.fetch('/api/event');
      const reader = response.body.getReader();
      await reader.read();
      reset();
      for (let index = 0; index < 20; index += 1) {
        stream.write(`data: ${index}\n\n`);
        await reader.read();
      }
      expect(counts.down).toBe(20);
      await settle();
      expect(counts.up).toBe(1);
    });

    test('a client that only listens still proves it is alive', async () => {
      const { client, counts, stream, settle, reset } = await start(create);
      const response = await client.fetch('/api/event');
      const reader = response.body.getReader();
      await reader.read();
      await settle();
      reset();
      const realNow = Date.now;
      const clock = spyOn(Date, 'now').mockImplementation(() => realNow() + 41_000);
      cleanups.push(() => clock.mockRestore());
      stream.write('data: heartbeat\n\n');
      await reader.read();
      while (counts.up === 0) await new Promise((resolve) => setImmediate(resolve));
      stream.write('data: heartbeat\n\n');
      await reader.read();
      await settle();
      expect(counts.up).toBe(2);
    });

    test('a large body still gets the credit it needs', async () => {
      const { client, counts, reset } = await start(create);
      reset();
      const body = new Uint8Array(await (await client.fetch('/api/large')).arrayBuffer());
      expect(body.length).toBe(1024 * 1024);
      expect(body.every((byte) => byte === 7)).toBe(true);
      expect(counts.up).toBeGreaterThan(1);
      expect(counts.up).toBeLessThanOrEqual(counts.down + 1);
    });
  });
}
