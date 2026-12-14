import assert from 'node:assert/strict';
import test from 'node:test';

import { readDirectSessionIdentity } from './direct-session-identity.mjs';

const EDGE = 'https://edge.example/instance';
const host = (overrides = {}) => ({
  id: 'host-a',
  label: 'Edge A',
  url: EDGE,
  apiUrl: EDGE,
  serverId: 'server-a',
  clientToken: 'oc_client_secret',
  requestHeaders: { 'x-proxy-token': 'saved-secret' },
  ...overrides,
});

const answering = (payload, status = 200) => async () => new Response(JSON.stringify(payload), {
  status,
  headers: { 'content-type': 'application/json' },
});

test('a saved identity is checked on the saved origin with no app credentials', async () => {
  const calls = [];
  const answer = answering({ serverId: 'server-a' });
  const result = await readDirectSessionIdentity({
    host: host(),
    sessionFetch: async (url, init) => {
      calls.push({ url, init });
      return answer();
    },
  });

  assert.deepEqual(result, { status: 'verified', serverId: 'server-a', origin: 'https://edge.example' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${EDGE}/health`);
  assert.deepEqual(calls[0].init.headers, { Accept: 'application/json' });
  assert.equal(calls[0].init.credentials, 'include');
  assert.equal(calls[0].init.redirect, 'error');
});

test('a different reported identity is refused and never handed back', async () => {
  const result = await readDirectSessionIdentity({
    host: host(),
    sessionFetch: answering({ serverId: 'server-b' }),
  });
  assert.deepEqual(result, { status: 'identity-mismatch' });
});

test('a first sign-in reports the discovered identity without deciding it', async () => {
  const result = await readDirectSessionIdentity({
    host: host({ serverId: undefined }),
    discover: true,
    sessionFetch: answering({ serverId: 'server-a' }),
  });
  assert.deepEqual(result, { status: 'discovered', serverId: 'server-a', origin: 'https://edge.example' });
});

test('discovery without a reported identity is the wrong service', async () => {
  const result = await readDirectSessionIdentity({
    host: host({ serverId: '' }),
    discover: true,
    sessionFetch: answering({}),
  });
  assert.deepEqual(result, { status: 'wrong-service' });
});

test('no saved identity and no discovery reads nothing', async () => {
  let reads = 0;
  const result = await readDirectSessionIdentity({
    host: host({ serverId: '' }),
    sessionFetch: async () => {
      reads += 1;
      return answering({ serverId: 'server-a' })();
    },
  });
  assert.deepEqual(result, { status: 'identity-unavailable' });
  assert.equal(reads, 0);
});

test('the proxy asking for sign-in is not an OpenChamber password error', async () => {
  const redirectRefusal = await readDirectSessionIdentity({
    host: host(),
    sessionFetch: async () => {
      throw new Error('Redirect was cancelled');
    },
  });
  assert.deepEqual(redirectRefusal, { status: 'not-authenticated' });

  const unauthorized = await readDirectSessionIdentity({
    host: host(),
    sessionFetch: answering({}, 401),
  });
  assert.deepEqual(unauthorized, { status: 'not-authenticated' });
});

test('a server that does not answer is unavailable', async () => {
  const result = await readDirectSessionIdentity({
    host: host(),
    sessionFetch: answering({}, 502),
  });
  assert.deepEqual(result, { status: 'unavailable' });
});

test('a health check that never answers is abandoned at the deadline', async () => {
  const result = await readDirectSessionIdentity({
    host: host(),
    schedule: (callback) => {
      callback();
      return 1;
    },
    cancel: () => {},
    sessionFetch: async (_url, init) => {
      if (init.signal.aborted) throw new Error('aborted');
      return new Promise(() => {});
    },
  });
  assert.deepEqual(result, { status: 'unavailable' });
});
