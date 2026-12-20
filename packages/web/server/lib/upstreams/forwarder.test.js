import { PassThrough, Readable } from 'node:stream';
import express from 'express';
import { expect, it } from 'vitest';
import { createUpstreamForwarder } from './forwarder.js';

it('sandboxes upstream data and downloads ambiguous types on API and raw routes', async () => {
  const app = express();
  let type;
  const forwarder = createUpstreamForwarder({
    policy: { isKnown: () => true },
    auth: { headersFor: () => ({}) },
    requester: {
      hostFor: () => 'localhost',
      request: async () => ({
        status: 200, headers: { 'content-type': type, 'content-disposition': 'inline' }, body: Readable.from(['data']),
      }),
    },
  });
  app.use((req, res) => forwarder.forward(req, res, 'space', req.path, ''));
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const read = async (value, path = '/api/data') => {
    type = value;
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`);
    expect(await response.text()).toBe('data');
    expect(response.headers.get('content-security-policy')).toContain('sandbox');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    return response.headers;
  };
  try {
    for (const value of ['text/plain, text/html', ['application/json', 'image/svg+xml'], 'image/png; x=y, text/xml']) {
      for (const path of ['/api/data', '/api/fs/raw']) {
        const headers = await read(value, path);
        expect(headers.get('content-type')).toBe('application/octet-stream');
        expect(headers.get('content-disposition')).toBe('attachment');
      }
    }
    for (const value of ['text/html', 'application/xhtml+xml', 'image/svg+xml', 'application/xml']) {
      expect((await read(value)).get('content-type')).toBe('text/plain; charset=utf-8');
    }
    for (const value of ['application/json; charset=utf-8', 'text/event-stream', 'application/x-ndjson', 'text/plain', 'application/octet-stream']) {
      expect((await read(value)).get('content-type')).toBe(value);
    }
  } finally {
    server.close();
  }
});

const startBounded = async ({ timeoutMs, request }) => {
  const forwarder = createUpstreamForwarder({
    policy: {
      logTag: '[test]',
      name: (id) => id,
      isKnown: () => true,
      isStaleStream: () => false,
      describeFailure: (error) => ({ status: 503, code: error.message, message: error.message }),
      errors: { timedOut: () => new Error('timed_out') },
    },
    auth: { headersFor: () => ({}) },
    requester: { hostFor: () => 'localhost', request: (_id, sent) => request(sent) },
    logger: { warn: () => undefined },
  });
  const settled = [];
  const app = express();
  app.use((req, res) => { settled.push(forwarder.forward(req, res, 'machine', req.path, '', { timeoutMs })); });
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  return { url: `http://127.0.0.1:${server.address().port}/api/data`, settled, close: () => server.close() };
};

it('answers a bounded read that gets no answer in time and cancels it at the upstream', async () => {
  let signal;
  const hub = await startBounded({ timeoutMs: 30, request: (sent) => { signal = sent.signal; return new Promise(() => undefined); } });
  try {
    const response = await fetch(hub.url);
    expect(response.status).toBe(503);
    expect((await response.json()).code).toBe('timed_out');
    expect(signal.aborted).toBe(true);
  } finally {
    hub.close();
  }
});

it('ends a bounded read whose body stalls', async () => {
  const body = new PassThrough();
  const hub = await startBounded({ timeoutMs: 50, request: async () => ({ status: 200, headers: { 'content-type': 'application/json' }, body }) });
  try {
    body.write('{');
    const response = await fetch(hub.url);
    await expect(response.text()).rejects.toThrow();
    expect(body.destroyed).toBe(true);
  } finally {
    hub.close();
  }
});

it('cancels a bounded read at the upstream when the client leaves, and drops an answer that comes late', async () => {
  let started;
  const sent = new Promise((resolve) => { started = resolve; });
  let answer;
  const hub = await startBounded({ timeoutMs: 60_000, request: (request) => { started(request); return new Promise((resolve) => { answer = resolve; }); } });
  try {
    const client = new AbortController();
    const left = fetch(hub.url, { signal: client.signal }).catch(() => undefined);
    const { signal } = await sent;
    client.abort();
    await left;
    await hub.settled[0];
    expect(signal.aborted).toBe(true);
    const body = new PassThrough();
    answer({ status: 200, headers: {}, body });
    await new Promise((resolve) => body.once('close', resolve));
    expect(body.destroyed).toBe(true);
  } finally {
    hub.close();
  }
});
