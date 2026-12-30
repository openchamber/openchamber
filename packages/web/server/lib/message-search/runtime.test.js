import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createMessageSearchRuntime } from './runtime.js';

// The hub as the runtime sees it: who is listening, nothing else. It stays
// disconnected so no background walk reaches for an OpenCode.
const createHub = () => {
  const listeners = { event: 0, status: 0 };
  return {
    listeners,
    subscribeEvent: () => {
      listeners.event += 1;
      return () => { listeners.event -= 1; };
    },
    subscribeStatus: () => {
      listeners.status += 1;
      return () => { listeners.status -= 1; };
    },
    isConnected: () => false,
  };
};

describe('message search runtime', () => {
  let dataDir;
  let hub;
  const indexFile = () => path.join(dataDir, 'message-search.sqlite');
  const create = (enabled) => createMessageSearchRuntime({
    dataDir,
    buildOpenCodeUrl: () => 'http://127.0.0.1:1/',
    getOpenCodeAuthHeaders: () => ({}),
    globalEventHub: hub,
    readSettings: async () => ({ enabled }),
    logger: { warn: () => {} },
  });

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'message-search-runtime-'));
    hub = createHub();
  });
  afterEach(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('does nothing while the setting is off: no file, no listener, no answers', async () => {
    const runtime = create(false);
    const status = await runtime.status();
    expect(status).toEqual({ state: 'off', sizeBytes: 0, index: null });
    expect(fs.existsSync(indexFile())).toBe(false);
    expect(hub.listeners).toEqual({ event: 0, status: 0 });
    expect(await runtime.search({ query: 'anything', limit: 5 })).toBeNull();
  });

  it('starts from the saved setting and follows it afterwards, keeping the file when switched off', async () => {
    const runtime = create(true);
    expect((await runtime.status()).state).toBe('on');
    expect(hub.listeners).toEqual({ event: 1, status: 1 });
    expect(await runtime.search({ query: 'anything', limit: 5 })).toMatchObject({ status: 'ok', hits: [] });

    await runtime.setEnabled(false);
    const off = await runtime.status();
    expect(off.state).toBe('off');
    expect(off.sizeBytes).toBeGreaterThan(0);
    expect(hub.listeners).toEqual({ event: 0, status: 0 });
    expect(await runtime.search({ query: 'anything', limit: 5 })).toBeNull();

    await runtime.setEnabled(true);
    expect((await runtime.status()).state).toBe('on');
    expect(hub.listeners).toEqual({ event: 1, status: 1 });
    await runtime.stop();
  });

  it('stops while OpenCode never answers a request', async () => {
    const server = http.createServer(() => {});
    const asked = once(server, 'request');
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const warnings = [];
    const runtime = createMessageSearchRuntime({
      dataDir,
      buildOpenCodeUrl: () => `http://127.0.0.1:${server.address().port}/`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { ...hub, isConnected: () => true },
      readSettings: async () => ({ enabled: true }),
      logger: { warn: (...args) => warnings.push(args) },
    });
    try {
      await asked;
      await runtime.stop();
      expect(warnings).toEqual([]);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('deletes the file while off, and starts a fresh index when deleted while on', async () => {
    const runtime = create(true);
    await runtime.setEnabled(false);
    expect(fs.existsSync(indexFile())).toBe(true);
    await runtime.deleteIndex();
    expect(fs.existsSync(indexFile())).toBe(false);
    expect(await runtime.status()).toEqual({ state: 'off', sizeBytes: 0, index: null });

    await runtime.setEnabled(true);
    await runtime.deleteIndex();
    const rebuilt = await runtime.status();
    expect(rebuilt.state).toBe('on');
    expect(rebuilt.index).toMatchObject({ sessions: 0, messages: 0 });
    expect(hub.listeners).toEqual({ event: 1, status: 1 });
    await runtime.stop();
    expect(hub.listeners).toEqual({ event: 0, status: 0 });
  });
});
