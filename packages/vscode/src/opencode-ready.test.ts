import { describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { ConnectionStatus, OpenCodeManager } from './opencode';
import { probeExternalOpenCode, waitForApiUrl } from './opencode-ready';

type Listener = (status: ConnectionStatus, error?: string) => void;

const createManager = (initial: { status: ConnectionStatus; url: string | null }) => {
  let status = initial.status;
  let url = initial.url;
  const listeners = new Set<Listener>();

  const manager = {
    getStatus: () => status,
    getApiUrl: () => url,
    onStatusChange: (cb: Listener) => {
      listeners.add(cb);
      cb(status);
      return { dispose: () => listeners.delete(cb) };
    },
  } as unknown as OpenCodeManager;

  const transition = (next: ConnectionStatus, nextUrl: string | null) => {
    status = next;
    url = nextUrl;
    listeners.forEach((cb) => cb(status));
  };

  return { manager, transition };
};

describe('waitForApiUrl readiness gating', () => {
  test('returns immediately when already connected with a URL', async () => {
    const { manager } = createManager({ status: 'connected', url: 'http://127.0.0.1:3902' });
    assert.equal(await waitForApiUrl(manager, 1000), 'http://127.0.0.1:3902');
  });

  test('does not hand out the URL until status is connected (pre-ready spawn window)', async () => {
    // server.url is exposed while still connecting — must NOT be forwarded to.
    const { manager, transition } = createManager({ status: 'connecting', url: 'http://127.0.0.1:3902' });
    const pending = waitForApiUrl(manager, 1000);

    let resolved = false;
    void pending.then(() => { resolved = true; });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(resolved, false);

    transition('connected', 'http://127.0.0.1:3902');
    assert.equal(await pending, 'http://127.0.0.1:3902');
  });

  test('holds during a restart and resolves once reconnected', async () => {
    const { manager, transition } = createManager({ status: 'disconnected', url: null });
    const pending = waitForApiUrl(manager, 1000);

    transition('connecting', null);
    await new Promise((r) => setTimeout(r, 5));
    transition('connected', 'http://127.0.0.1:4096');
    assert.equal(await pending, 'http://127.0.0.1:4096');
  });

  test('fails fast on error status instead of burning the timeout', async () => {
    const { manager, transition } = createManager({ status: 'connecting', url: null });
    const pending = waitForApiUrl(manager, 5000);
    transition('error', null);
    // Resolves well before the 5s timeout.
    assert.equal(await pending, null);
  });

  test('falls back to whatever URL exists after the timeout', async () => {
    const { manager } = createManager({ status: 'connecting', url: null });
    assert.equal(await waitForApiUrl(manager, 20), null);
  });
});

test('external readiness follows the authenticated OpenCode response and recovers', async () => {
  const authorization = 'Basic test';
  let version: string | null = '2.4.5';
  const server = createServer((request, response) => {
    if (request.headers.authorization !== authorization) {
      response.writeHead(401).end();
    } else if (version === '1.19.6' && request.url === '/open-code/global/health') {
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ version, healthy: true }));
    } else if (version === '1.19.6') {
      response.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html>');
    } else if (request.url !== '/open-code/api/info') {
      response.writeHead(404).end();
    } else if (version === null) {
      response.writeHead(503).end();
    } else {
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ version }));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address instanceof Object);
  const url = `http://127.0.0.1:${address.port}/open-code`;
  const probe = (headers = { Authorization: authorization }) =>
    probeExternalOpenCode(url, headers, new AbortController().signal);

  try {
    assert.equal(await probe(), '2.4.5');
    assert.equal(await probe({ Authorization: 'Basic wrong' }), null);
    assert.equal(await probeExternalOpenCode(url, {}, new AbortController().signal,
      async () => ({ Authorization: authorization })), '2.4.5');
    // A cold OpenCode CLI can take longer than the probe timer to print the service password.
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      assert.equal(await probeExternalOpenCode(url, {}, new AbortController().signal, async () => {
        mock.timers.tick(8000);
        return { Authorization: authorization };
      }), '2.4.5');
    } finally {
      mock.timers.reset();
    }
    version = null;
    assert.equal(await probe(), null);
    version = 'not OpenCode';
    assert.equal(await probe(), null);
    version = '1.19.6';
    assert.equal(await probe(), '1.19.6');
    version = '2.4.6';
    assert.equal(await probe(), '2.4.6');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  assert.equal(await probe(), null);
});
