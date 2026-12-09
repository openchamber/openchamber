import { afterEach, describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFeishuStore, normalizeFeishuConfig } from './store.js';
import { createFeishuClient } from './client.js';
import type { FeishuClient } from './client.js';
import { buildSessionCard } from './card.js';
import { createFeishuRuntime } from './runtime.js';
import type { FeishuLongConnection } from './long-connection.js';

const tempDirs: string[] = [];

const makeStore = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-feishu-test-'));
  tempDirs.push(dir);
  return createFeishuStore({ filePath: path.join(dir, 'feishu.json') });
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('feishu store', () => {
  it('round-trips config and persists with 0600 permissions', () => {
    const store = makeStore();
    const saved = store.write({
      appId: 'cli_abc',
      appSecret: 'secret',
      notifyOnCompletion: true,
    });

    expect(saved.appId).toBe('cli_abc');
    expect(saved.notifyOnCompletion).toBe(true);

    const reloaded = store.read();
    expect(reloaded.appSecret).toBe('secret');
    expect(reloaded.notifyOnCompletion).toBe(true);

    if (process.platform !== 'win32') {
      const mode = fs.statSync(store.getPath()).mode & 0o777;
      expect(mode).toBe(0o600);
    }
  });

  it('replaces an existing config file on subsequent writes', () => {
    const store = makeStore();
    store.write({ appId: 'cli_1', appSecret: 's1', notifyOnCompletion: false });
    store.write({ appId: 'cli_1', appSecret: 's1', notifyOnCompletion: true, notifyOnError: true });

    const reloaded = store.read();
    expect(reloaded.notifyOnCompletion).toBe(true);
    expect(reloaded.notifyOnError).toBe(true);
  });

  it('normalizes receive identity and ignores malformed config', () => {
    const normalized = normalizeFeishuConfig({
      appId: ' cli_x ',
      receive: { openId: 'ou_1', chatId: 'oc_1', chatType: 'group' },
    });
    expect(normalized.appId).toBe('cli_x');
    expect(normalized.receive).toMatchObject({ receiveId: 'oc_1', receiveIdType: 'chat_id' });
    expect(normalizeFeishuConfig(null)).toMatchObject({ appId: '', appSecret: '', receive: null });
  });
});

describe('feishu client', () => {
  const jsonResponse = (body: unknown, status = 200) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });

  it('fetches and caches the tenant access token', async () => {
    let calls = 0;
    const client = createFeishuClient({
      fetchImpl: (async () => {
        calls += 1;
        return jsonResponse({ code: 0, tenant_access_token: 't-1', expire: 7200 });
      }) as unknown as typeof fetch,
    });

    const first = await client.getTenantAccessToken({ appId: 'a', appSecret: 's' });
    const second = await client.getTenantAccessToken({ appId: 'a', appSecret: 's' });
    expect(first).toMatchObject({ ok: true, token: 't-1' });
    expect(second.token).toBe('t-1');
    expect(calls).toBe(1);
  });

  it('reports token failures without throwing', async () => {
    const client = createFeishuClient({
      fetchImpl: (async () => jsonResponse({ code: 10003, msg: 'invalid app_secret' })) as unknown as typeof fetch,
    });
    const result = await client.getTenantAccessToken({ appId: 'a', appSecret: 'bad' });
    expect(result.ok).toBe(false);
    expect(result.error).toBe('invalid app_secret');
  });

  it('sends a card through im/v1/messages', async () => {
    const seen: Array<{ url: string; init: { headers: Record<string, string>; body: string } }> = [];
    const client = createFeishuClient({
      fetchImpl: (async (url: string, init: { headers: Record<string, string>; body: string }) => {
        seen.push({ url, init });
        if (url.includes('tenant_access_token')) {
          return jsonResponse({ code: 0, tenant_access_token: 't-1', expire: 7200 });
        }
        return jsonResponse({ code: 0, data: { message_id: 'om_1' } });
      }) as unknown as typeof fetch,
    });

    const result = await client.sendCard({
      appId: 'a',
      appSecret: 's',
      receiveIdType: 'chat_id',
      receiveId: 'oc_1',
      card: { config: {} },
    });

    expect(result).toMatchObject({ ok: true, messageId: 'om_1' });
    const sendCall = seen.find((call) => call.url.includes('/im/v1/messages'));
    if (!sendCall) throw new Error('send call not recorded');
    expect(sendCall.url).toContain('receive_id_type=chat_id');
    expect(sendCall.init.headers.Authorization).toBe('Bearer t-1');
    expect(JSON.parse(sendCall.init.body).receive_id).toBe('oc_1');
  });
});

describe('feishu card', () => {
  it('only adds a URL button for absolute http(s) urls', () => {
    const withButton = buildSessionCard({ kind: 'completion', actionUrl: 'http://127.0.0.1:3001/?session=x' });
    expect(withButton.elements.some((element) => element.tag === 'action')).toBe(true);

    const noButton = buildSessionCard({ kind: 'completion', actionUrl: '/?session=x' });
    expect(noButton.elements.some((element) => element.tag === 'action')).toBe(false);
  });

  it('defaults the completion card to an execution report title', () => {
    const card = buildSessionCard({ kind: 'completion' });
    expect(card.header.title.content).toBe('执行报告');
  });

  it('allows long execution reports up to the report limit', () => {
    const card = buildSessionCard({ kind: 'completion', body: 'x'.repeat(5000) });
    const content = card.elements[0].text?.content ?? '';
    expect(content.length).toBeLessThanOrEqual(4001);
    expect(content.endsWith('…')).toBe(true);
  });
});

describe('feishu runtime', () => {
  const createFakeClient = (overrides = {}) => ({
    getTenantAccessToken: async () => ({ ok: true, token: 't' }),
    sendCard: async () => ({ ok: true, messageId: 'om_test' }),
    clearTokenCache: () => {},
    ...overrides,
  });

  const createFakeLongConnection = () => {
    let handler: ((message: unknown) => void) | null = null;
    let status = { state: 'idle', lastError: null, running: false };
    return {
      start: async ({ onMessage, onStatus }: { onMessage?: (message: unknown) => void; onStatus?: (value: unknown) => void }) => {
        handler = onMessage ?? null;
        status = { state: 'connected', lastError: null, running: true };
        onStatus?.({ state: 'connected', lastError: null });
        return { ok: true };
      },
      stop: () => {
        status = { state: 'idle', lastError: null, running: false };
      },
      getStatus: () => status,
      emit: (message: unknown) => handler?.(message),
    };
  };

  const asClient = (client: ReturnType<typeof createFakeClient>): FeishuClient =>
    client as unknown as FeishuClient;

  const asLongConnection = (connection: ReturnType<typeof createFakeLongConnection>): FeishuLongConnection =>
    connection as unknown as FeishuLongConnection;

  it('skips notifications when disabled', async () => {
    const store = makeStore();
    store.write({ appId: 'a', appSecret: 's', notifyOnCompletion: false, notifyOnError: false });
    const runtime = createFeishuRuntime({
      store,
      client: asClient(createFakeClient()),
      longConnection: asLongConnection(createFakeLongConnection()),
    });
    const result = await runtime.sendCompletion({ title: 't' });
    expect(result).toEqual({ skipped: true, reason: 'disabled' });
  });

  it('skips notifications when no target conversation is bound', async () => {
    const store = makeStore();
    store.write({ appId: 'a', appSecret: 's', notifyOnCompletion: true });
    const runtime = createFeishuRuntime({
      store,
      client: asClient(createFakeClient()),
      longConnection: asLongConnection(createFakeLongConnection()),
    });
    const result = await runtime.sendCompletion({ title: 't' });
    expect(result).toEqual({ skipped: true, reason: 'not_configured' });
  });

  it('validates credentials and reports token-only success without a bound conversation', async () => {
    const store = makeStore();
    const runtime = createFeishuRuntime({
      store,
      client: asClient(createFakeClient()),
      longConnection: asLongConnection(createFakeLongConnection()),
    });
    const result = await runtime.test({ appId: 'a', appSecret: 's' });
    expect(result).toMatchObject({ ok: true, stage: 'token', delivered: false });
  });

  it('binds the target conversation from an inbound message', async () => {
    const store = makeStore();
    store.write({ appId: 'a', appSecret: 's' });
    const longConnection = createFakeLongConnection();
    const runtime = createFeishuRuntime({
      store,
      client: asClient(createFakeClient()),
      longConnection: asLongConnection(longConnection),
    });

    const started = await runtime.startBind({ timeoutMs: 5000 });
    expect(started.ok).toBe(true);
    expect(runtime.getStatus().binding.active).toBe(true);

    longConnection.emit({ openId: 'ou_1', chatId: 'oc_1', chatType: 'group' });

    const status = runtime.getStatus();
    expect(status.bound).toBe(true);
    expect(status.receive).toMatchObject({ receiveId: 'oc_1', receiveIdType: 'chat_id' });
    expect(status.binding.active).toBe(false);
  });

  it('builds an absolute session URL from the public base and omits it otherwise', () => {
    const store = makeStore();
    const withPublic = createFeishuRuntime({
      store,
      client: asClient(createFakeClient()),
      longConnection: asLongConnection(createFakeLongConnection()),
      getPublicBaseUrl: () => 'https://remote.example/',
    });
    expect(withPublic.buildSessionUrl('ses_1')).toBe('https://remote.example/?session=ses_1');
    expect(withPublic.getStatus().deepLinkAvailable).toBe(true);

    const withoutPublic = createFeishuRuntime({
      store,
      client: asClient(createFakeClient()),
      longConnection: asLongConnection(createFakeLongConnection()),
      env: {},
    });
    expect(withoutPublic.buildSessionUrl('ses_1')).toBe('');
    expect(withoutPublic.getStatus().deepLinkAvailable).toBe(false);
  });

  it('preserves the stored secret when saving blank and clears binding on credential change', async () => {
    const store = makeStore();
    store.write({
      appId: 'a',
      appSecret: 'secret',
      receive: { openId: 'ou_1', chatId: 'oc_1', receiveId: 'oc_1', receiveIdType: 'chat_id' },
    });
    const runtime = createFeishuRuntime({
      store,
      client: asClient(createFakeClient()),
      longConnection: asLongConnection(createFakeLongConnection()),
    });

    const saved = runtime.saveConfig({ notifyOnCompletion: true });
    expect(saved.appSecret).toBe('secret');
    expect(saved.receive).not.toBeNull();

    const changed = runtime.saveConfig({ appId: 'b' });
    expect(changed.receive).toBeNull();
  });
});
