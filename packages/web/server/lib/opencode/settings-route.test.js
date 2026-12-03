import { afterEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import express from 'express';
import request from 'supertest';

const { registerOpenCodeRoutes } = await import('./routes.js');
const bunVersion = Object.getOwnPropertyDescriptor(process.versions, 'bun');
const proxyApi = Object.getOwnPropertyDescriptor(http, 'setGlobalProxyFromEnv');

const createApp = () => {
  let settings = {};
  const persistSettings = vi.fn(async (body) => {
    settings = { ...settings, ...body };
    return settings;
  });
  const app = express();
  app.use(express.json());
  registerOpenCodeRoutes(app, {
    persistSettings,
    readSettingsFromDiskMigrated: async () => settings,
    formatSettingsResponse: (document) => document,
    takeSetAsideSettingsFiles: () => [],
  });
  return { app, persistSettings };
};

describe('PUT /api/config/settings outbound proxy guard', () => {
  afterEach(() => {
    delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
    if (bunVersion) Object.defineProperty(process.versions, 'bun', bunVersion);
    else Reflect.deleteProperty(process.versions, 'bun');
    if (proxyApi) Object.defineProperty(http, 'setGlobalProxyFromEnv', proxyApi);
    else Reflect.deleteProperty(http, 'setGlobalProxyFromEnv');
  });

  it('refuses the proxy while enterprise mode is on', async () => {
    process.env.OPENCHAMBER_ENTERPRISE_MODE = '1';
    const { app, persistSettings } = createApp();

    const response = await request(app)
      .put('/api/config/settings')
      .send({ outboundProxyUrl: 'http://proxy.example:3128' });

    expect(response.status).toBe(403);
    expect(response.body.code).toBe('enterprise_mode');
    expect(persistSettings).not.toHaveBeenCalled();
  });

  it('refuses a proxy URL that does not parse before saving anything', async () => {
    const { app, persistSettings } = createApp();

    const response = await request(app)
      .put('/api/config/settings')
      .send({ outboundProxyUrl: 'ftp://proxy.example' });

    expect(response.status).toBe(400);
    expect(persistSettings).not.toHaveBeenCalled();
  });

  it('advertises support before a URL has been set and accepts saving and clearing it', async () => {
    Object.defineProperty(process.versions, 'bun', { configurable: true, value: '1.4.3' });
    const { app } = createApp();
    const path = '/api/config/settings?surface=web';
    await request(app).get(path).expect(200, { outboundProxySupported: true });
    const outboundProxyUrl = 'https://proxy.example:8443';
    await request(app).put(path).send({ outboundProxyUrl }).expect(200);
    await request(app).get(path).expect(200, { outboundProxySupported: true, outboundProxyUrl });
    await request(app).put(path).send({ outboundProxyUrl: '' }).expect(200);
    await request(app).get(path).expect(200, { outboundProxySupported: true, outboundProxyUrl: '' });
  });

  it('hides support and rejects mobile writes, while allowing other mobile settings', async () => {
    Object.defineProperty(process.versions, 'bun', { configurable: true, value: '1.4.3' });
    const { app, persistSettings } = createApp();
    const path = '/api/config/settings?surface=mobile';
    await request(app).get(path).expect(200, { outboundProxySupported: false });
    await request(app).put(path).send({ outboundProxyUrl: '' }).expect(403);
    expect(persistSettings).not.toHaveBeenCalled();
    await request(app).put(path).send({ locale: 'de' }).expect(200);
  });

  it('advertises support on a Node server whose proxy API yields a dispatcher', async () => {
    Reflect.deleteProperty(process.versions, 'bun');
    const undici8 = Symbol.for('undici.globalDispatcher.2');
    const key = undici8 in globalThis ? undici8 : Symbol.for('undici.globalDispatcher.1');
    const installProxy = () => {
      const previous = globalThis[key];
      globalThis[key] = { dispatch: () => true, close: async () => {} };
      return () => { globalThis[key] = previous; };
    };
    Object.defineProperty(http, 'setGlobalProxyFromEnv', { configurable: true, value: installProxy });
    const { app } = createApp();
    await request(app).get('/api/config/settings?surface=desktop').expect(200, { outboundProxySupported: true });
    await request(app).put('/api/config/settings?surface=desktop').send({ outboundProxyUrl: 'http://proxy.example:3128' }).expect(200);
  });

  it('hides support on a Node server whose proxy API installs no dispatcher it can take', async () => {
    Reflect.deleteProperty(process.versions, 'bun');
    Object.defineProperty(http, 'setGlobalProxyFromEnv', { configurable: true, value: () => () => {} });
    const { app, persistSettings } = createApp();
    await request(app).get('/api/config/settings?surface=desktop').expect(200, { outboundProxySupported: false });
    await request(app).put('/api/config/settings?surface=desktop').send({ outboundProxyUrl: 'http://proxy.example' }).expect(501);
    expect(persistSettings).not.toHaveBeenCalled();
  });

  it('hides support and refuses to save when the server can apply neither proxy mechanism', async () => {
    Reflect.deleteProperty(process.versions, 'bun');
    Object.defineProperty(http, 'setGlobalProxyFromEnv', { configurable: true, value: undefined });
    const { app, persistSettings } = createApp();
    const path = '/api/config/settings?surface=desktop';
    await request(app).get(path).expect(200, { outboundProxySupported: false });
    await request(app).put(path).send({ outboundProxyUrl: 'http://proxy.example' }).expect(501);
    expect(persistSettings).not.toHaveBeenCalled();
  });
});
