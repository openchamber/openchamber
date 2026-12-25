import { createHook } from 'node:async_hooks';
import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { withoutBodyTimeout } from './request-timeout.js';

const cleanups = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const openStream = async (init) => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(':ready\n\n');
    cleanups.push(() => res.end());
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  const controller = new AbortController();
  const response = await fetch(`http://127.0.0.1:${server.address().port}/`, init({ signal: controller.signal }));
  const reader = response.body.getReader();
  cleanups.push(() => reader.cancel().catch(() => {}));
  return { text: new TextDecoder().decode((await reader.read()).value) };
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Timer callbacks Node ran while an open stream carried nothing. */
const timersWhileIdle = async (init) => {
  const timers = new Set();
  let fired = 0;
  const hook = createHook({
    init: (id, type) => { if (type === 'Timeout') timers.add(id); },
    before: (id) => { if (timers.has(id)) fired += 1; },
  }).enable();
  cleanups.push(() => hook.disable());
  const { text } = await openStream(init);
  expect(text).toBe(':ready\n\n');
  await wait(1200);
  fired = 0;
  await wait(2600);
  return fired - 1;
};

describe.skipIf(process.versions.bun)('withoutBodyTimeout', () => {
  it('lets an open stream sit without waking the process', async () => {
    expect(await timersWhileIdle(withoutBodyTimeout)).toBeLessThanOrEqual(0);
  });

  it('saves the ticks a plain request keeps running', async () => {
    expect(await timersWhileIdle((init) => init)).toBeGreaterThan(2);
  });
});
