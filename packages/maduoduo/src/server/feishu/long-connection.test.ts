import { describe, expect, it } from 'bun:test';
import { createFeishuLongConnection } from './long-connection.js';
import type { FeishuLongConnectionOptions } from './long-connection.js';

const silentLogger = { warn() {}, info() {} };

const createDeferred = () => {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const createFakeSdk = () => {
  const clients: Array<{
    options: Record<string, (...args: unknown[]) => void>;
    closed: boolean;
    startCalls: number;
    startDeferred: ReturnType<typeof createDeferred>;
  }> = [];
  class WSClient {
    options: Record<string, (...args: unknown[]) => void>;
    closed: boolean;
    startCalls: number;
    startDeferred: ReturnType<typeof createDeferred>;
    constructor(options: Record<string, (...args: unknown[]) => void>) {
      this.options = options;
      this.closed = false;
      this.startCalls = 0;
      this.startDeferred = createDeferred();
      clients.push(this);
    }

    start() {
      this.startCalls += 1;
      return this.startDeferred.promise;
    }

    close() {
      this.closed = true;
    }
  }

  return {
    clients,
    sdk: {
      WSClient,
      EventDispatcher: class {
        register() {}
      },
      Domain: { Feishu: 'feishu' },
      LoggerLevel: { warn: 2 },
    },
  };
};

const buildConnection = () => {
  const { clients, sdk } = createFakeSdk();
  const connection = createFeishuLongConnection({
    logger: silentLogger,
    loadSdk: (async () => sdk) as unknown as FeishuLongConnectionOptions['loadSdk'],
  });
  return { clients, connection };
};

const credentials = { appId: 'cli_test', appSecret: 'secret' };

describe('feishu long connection lifecycle', () => {
  it('shares one in-flight start instead of opening a second socket', async () => {
    const { clients, connection } = buildConnection();

    const first = connection.start({ ...credentials });
    const second = connection.start({ ...credentials });

    expect(second).toBe(first);

    await flush();
    expect(clients).toHaveLength(1);

    clients[0].startDeferred.resolve();
    await expect(first).resolves.toEqual({ ok: true });
  });

  it('restarts over an in-flight start without orphaning the first socket', async () => {
    const { clients, connection } = buildConnection();

    const first = connection.start({ ...credentials });
    await flush();
    expect(clients).toHaveLength(1);

    const restarted = connection.restart('manual');
    await flush();

    expect(clients).toHaveLength(2);
    expect(clients[0].closed).toBe(true);
    expect(connection.getStatus().state).toBe('connecting');

    // The abandoned socket finishing late must not resurrect the old connection
    // or overwrite the replacement's state.
    clients[0].startDeferred.resolve();
    await expect(first).resolves.toEqual({ ok: false, error: 'superseded' });
    clients[0].options.onError(new Error('stale socket error'));
    expect(connection.getStatus().lastError).toBeNull();

    clients[1].startDeferred.resolve();
    await expect(restarted).resolves.toEqual({ ok: true });
    clients[1].options.onReady();
    expect(connection.getStatus().state).toBe('connected');
  });

  it('does not create a client for a start superseded before the SDK loads', async () => {
    const { clients, connection } = buildConnection();

    const first = connection.start({ ...credentials });
    const restarted = connection.restart('manual');

    await flush();
    expect(clients).toHaveLength(1);

    await expect(first).resolves.toEqual({ ok: false, error: 'superseded' });
    clients[0].startDeferred.resolve();
    await expect(restarted).resolves.toEqual({ ok: true });
  });

  it('keeps a stopped start from creating a socket', async () => {
    const { clients, connection } = buildConnection();

    const started = connection.start({ ...credentials });
    connection.stop();

    await expect(started).resolves.toEqual({ ok: false, error: 'superseded' });
    expect(clients).toHaveLength(0);
    expect(connection.getStatus().state).toBe('idle');
  });

  it('reports alreadyRunning without creating a second socket', async () => {
    const { clients, connection } = buildConnection();

    const started = connection.start({ ...credentials });
    await flush();
    clients[0].startDeferred.resolve();
    await started;

    const again = await connection.start({ ...credentials });
    expect(again).toEqual({ ok: true, alreadyRunning: true });
    expect(clients).toHaveLength(1);
  });

  it('refuses to restart before any start', async () => {
    const { connection } = buildConnection();
    await expect(connection.restart('manual')).resolves.toEqual({ ok: false, error: 'not_started' });
  });
});
