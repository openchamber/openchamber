import { Readable } from 'node:stream';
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
