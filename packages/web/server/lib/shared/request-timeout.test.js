import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { withoutBodyTimeout } from './request-timeout.js';

const cleanups = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const startStreamServer = async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(':ready\n\n');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  return `http://127.0.0.1:${server.address().port}/`;
};

const recordDispatches = () => {
  const dispatcher = [Symbol.for('undici.globalDispatcher.2'), Symbol.for('undici.globalDispatcher.1')]
    .map((key) => globalThis[key])
    .find(Boolean);
  const dispatch = dispatcher.dispatch;
  const seen = [];
  dispatcher.dispatch = function record(options, handler) {
    seen.push(options);
    return dispatch.call(this, options, handler);
  };
  cleanups.push(() => { dispatcher.dispatch = dispatch; });
  return seen;
};

describe.skipIf(process.versions.bun)('withoutBodyTimeout', () => {
  it('opens a real stream with no body timer and keeps the wait for headers bounded', async () => {
    const url = await startStreamServer();
    await (await fetch(url)).body.cancel();
    const seen = recordDispatches();
    const controller = new AbortController();
    const headers = { accept: 'text/event-stream' };

    const response = await fetch(url, withoutBodyTimeout({ headers, signal: controller.signal }));
    const reader = response.body.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(':ready\n\n');
    expect(seen).toHaveLength(1);
    expect(seen[0].bodyTimeout).toBe(0);
    expect(seen[0].headersTimeout).not.toBe(0);

    controller.abort();
    await expect(reader.read()).rejects.toThrow();
  });
});
