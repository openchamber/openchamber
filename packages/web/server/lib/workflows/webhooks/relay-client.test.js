import { describe, expect, it } from 'vitest';

import { createHookRelayClient } from './relay-client.js';

const signer = { serverId: 'server', pk: 'pk', bodyHash: () => 'hash', sign: (message) => message };

describe('hook relay client', () => {
  it('never signs two calls with the same timestamp, so the relay takes every sync', async () => {
    const sent = [];
    const client = createHookRelayClient({
      getSigner: async () => signer,
      now: () => 1_000,
      fetchImpl: async (_url, init) => {
        sent.push(Number(init.headers['x-openchamber-ts']));
        return new Response(JSON.stringify({ pending: {}, dropped: {}, events: [] }), { status: 200 });
      },
    });
    const encKey = { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' };
    await client.sync('https://relay.example', encKey, []);
    await client.collect('https://relay.example', {});
    await client.sync('https://relay.example', encKey, []);
    expect(sent).toEqual([1_000, 1_001, 1_002]);
  });

  it('follows a clock set back instead of signing ahead of it', async () => {
    const times = [10_000, 2_000];
    const sent = [];
    const client = createHookRelayClient({
      getSigner: async () => signer,
      now: () => times.shift(),
      fetchImpl: async (_url, init) => {
        sent.push(Number(init.headers['x-openchamber-ts']));
        return new Response(JSON.stringify({ pending: {}, dropped: {} }), { status: 200 });
      },
    });
    const encKey = { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' };
    await client.sync('https://relay.example', encKey, []);
    await client.sync('https://relay.example', encKey, []);
    expect(sent).toEqual([10_000, 2_000]);
  });
});
