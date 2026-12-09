import { afterEach, describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFeishuStore } from './store.js';
import { createFeishuRuntime } from './runtime.js';
import type { FeishuRuntime } from './runtime.js';
import { registerFeishuRoutes } from './routes.js';
import type { FeishuRouteApp, FeishuRouteHandler, FeishuRouteRequest, FeishuRouteResponse } from './routes.js';
import type { FeishuClient } from './client.js';
import type { FeishuLongConnection, FeishuLongConnectionStatus } from './long-connection.js';

type Method = 'get' | 'put' | 'post';

interface RegisteredRoute {
  method: Method;
  path: string;
  handler: FeishuRouteHandler;
}

interface TestLongConnection {
  start: (options: {
    onMessage?: (message: unknown) => void;
    onStatus?: (status: unknown) => void;
  }) => Promise<{ ok: true }>;
  stop: () => void;
  restart: (reason?: string) => Promise<{ ok: boolean }>;
  getStatus: () => FeishuLongConnectionStatus;
}

const tempDirs: string[] = [];

const idleStatus = (): FeishuLongConnectionStatus => ({
  state: 'idle',
  lastError: null,
  running: false,
  reconnectingSince: null,
  lastConnectedAt: null,
});

const buildApp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-feishu-routes-'));
  tempDirs.push(dir);
  const store = createFeishuStore({ filePath: path.join(dir, 'feishu.json') });
  const client = {
    getTenantAccessToken: async () => ({ ok: true, token: 't' }),
    sendCard: async () => ({ ok: true, messageId: 'om_route' }),
    clearTokenCache: () => {},
  };
  let handler: ((message: unknown) => void) | null = null;
  const longConnection: TestLongConnection = {
    start: async ({ onMessage }) => {
      handler = onMessage ?? null;
      return { ok: true };
    },
    stop: () => {},
    restart: async () => ({ ok: true }),
    getStatus: idleStatus,
  };
  const runtime = createFeishuRuntime({
    store,
    client: client as unknown as FeishuClient,
    longConnection: longConnection as unknown as FeishuLongConnection,
  });

  const routes: RegisteredRoute[] = [];
  const register = (method: Method) => (routePath: string, routeHandler: FeishuRouteHandler) => {
    routes.push({ method, path: routePath, handler: routeHandler });
  };
  const app: FeishuRouteApp = {
    get: register('get'),
    put: register('put'),
    post: register('post'),
  };
  registerFeishuRoutes(app, { feishuRuntime: runtime });

  const request = async <T = Record<string, unknown>>(
    method: Method,
    routePath: string,
    body?: unknown,
  ): Promise<{ status: number; body: T }> => {
    const route = routes.find((entry) => entry.method === method && entry.path === routePath);
    if (!route) throw new Error(`route not found: ${method} ${routePath}`);
    let statusCode = 200;
    let payload: unknown;
    const res: FeishuRouteResponse = {
      status: (code) => {
        statusCode = code;
        return res;
      },
      json: (value) => {
        payload = value;
        return value;
      },
    };
    const req: FeishuRouteRequest = { body };
    await route.handler(req, res);
    return { status: statusCode, body: payload as T };
  };

  return {
    app,
    runtime: runtime as FeishuRuntime,
    longConnection,
    emit: (message: unknown) => handler?.(message),
    request,
  };
};

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe('feishu routes', () => {
  it('reads, saves, tests and binds through HTTP', async () => {
    const { emit, request } = buildApp();

    const initial = await request<{ configured: boolean }>('get', '/api/feishu/config');
    expect(initial.status).toBe(200);
    expect(initial.body.configured).toBe(false);

    const saved = await request<{ configured: boolean; appSecret: string }>('put', '/api/feishu/config', {
      appId: 'cli_x',
      appSecret: 'secret',
      notifyOnCompletion: true,
    });
    expect(saved.status).toBe(200);
    expect(saved.body.configured).toBe(true);
    expect(saved.body.appSecret).toBe('secret');

    const test = await request<{ ok: boolean; stage: string }>('post', '/api/feishu/test', {});
    expect(test.status).toBe(200);
    expect(test.body).toMatchObject({ ok: true, stage: 'token' });

    const bind = await request<{ ok: boolean }>('post', '/api/feishu/bind', {});
    expect(bind.status).toBe(200);
    expect(bind.body.ok).toBe(true);

    emit({ openId: 'ou_1', chatId: 'oc_1', chatType: 'group' });

    const status = await request<{ bound: boolean; receive: { receiveId: string } }>('get', '/api/feishu/status');
    expect(status.status).toBe(200);
    expect(status.body.bound).toBe(true);
    expect(status.body.receive.receiveId).toBe('oc_1');
  });

  it('returns 400 when binding without credentials', async () => {
    const { request } = buildApp();
    const bind = await request<{ ok: boolean }>('post', '/api/feishu/bind', {});
    expect(bind.status).toBe(400);
    expect(bind.body.ok).toBe(false);
  });

  it('reconnects an already configured Feishu connection', async () => {
    const { runtime, longConnection, request } = buildApp();
    const reconnectCalls: Array<string | undefined> = [];
    longConnection.restart = async (reason) => {
      reconnectCalls.push(reason);
      return { ok: true };
    };
    longConnection.getStatus = () => ({
      state: 'connected',
      lastError: null,
      running: true,
      reconnectingSince: null,
      lastConnectedAt: null,
    });

    await request('put', '/api/feishu/config', { appId: 'cli_x', appSecret: 'secret' });

    runtime.setPersistent(true);
    const response = await request<{ ok: boolean }>('post', '/api/feishu/reconnect', {});
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });
    expect(reconnectCalls).toEqual(['manual']);
  });

  it('starts a configured connection when persistence is enabled but the socket is stopped', async () => {
    const { runtime, longConnection, request } = buildApp();
    const starts: string[] = [];
    longConnection.start = async (options) => {
      starts.push(options.appId);
      return { ok: true };
    };
    await request('put', '/api/feishu/config', { appId: 'cli_x', appSecret: 'secret' });
    runtime.setPersistent(true);
    starts.length = 0;
    const response = await request<{ ok: boolean }>('post', '/api/feishu/reconnect', {});
    expect(response.status).toBe(200);
    expect(starts).toEqual(['cli_x']);
  });
});
