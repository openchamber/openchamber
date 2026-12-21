import { describe, expect, it, vi } from 'bun:test';

import { NOTIFICATION_SSE_HEARTBEAT_INTERVAL_MS, registerNotificationRoutes } from './lib/notifications/routes.js';
import { registerScheduledTaskRoutes } from './lib/scheduled-tasks/routes.js';
import { markHubRequest } from './lib/upstreams/own-origin.js';

const createRouteRegistry = () => {
  const routes = new Map();

  return {
    app: {
      get(path, handler) {
        for (const route of Array.isArray(path) ? path : [path]) {
          routes.set(`GET ${route}`, handler);
        }
      },
      post(path, handler) {
        routes.set(`POST ${path}`, handler);
      },
      put(path, handler) {
        routes.set(`PUT ${path}`, handler);
      },
      patch(path, handler) {
        routes.set(`PATCH ${path}`, handler);
      },
      delete(path, handler) {
        routes.set(`DELETE ${path}`, handler);
      },
    },
    getRoute(method, path) {
      return routes.get(`${method} ${path}`);
    },
  };
};

const createMockRequest = () => {
  const listeners = new Map();

  return {
    headers: {},
    params: {},
    on(event, handler) {
      listeners.set(event, handler);
      return this;
    },
    emit(event) {
      const handler = listeners.get(event);
      if (typeof handler === 'function') {
        handler();
      }
    },
  };
};

const createMockResponse = () => {
  const headers = new Map();
  const listeners = new Map();
  let statusCode = 200;
  let body = '';
  let flushed = false;
  let bodyFlushCount = 0;

  return {
    on(event, handler) {
      listeners.set(event, handler);
      return this;
    },
    emit(event) {
      const handler = listeners.get(event);
      if (typeof handler === 'function') {
        handler();
      }
    },
    setHeader(name, value) {
      headers.set(name.toLowerCase(), value);
    },
    getHeader(name) {
      return headers.get(name.toLowerCase());
    },
    flushHeaders() {
      flushed = true;
    },
    flush() {
      bodyFlushCount += 1;
    },
    write(chunk) {
      body += String(chunk);
      return true;
    },
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      body += JSON.stringify(payload);
      return this;
    },
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
    get flushed() {
      return flushed;
    },
    get bodyFlushCount() {
      return bodyFlushCount;
    },
  };
};

describe('local SSE routes', () => {
  it('serves notification SSE with nginx-safe headers', async () => {
    vi.useFakeTimers();
    const { app, getRoute } = createRouteRegistry();
    const clients = new Set();

    try {
      registerNotificationRoutes(app, {
        uiAuthController: {
          ensureSessionToken: async () => 'ui-token',
        },
        getUiSessionTokenFromRequest: () => 'ui-token',
        getUiNotificationClients: () => clients,
        writeSseEvent(res, payload) {
          res.write(`data: ${JSON.stringify(payload)}\n\n`);
        },
      });

      const handler = getRoute('GET', '/api/notifications/stream');
      const req = createMockRequest();
      const res = createMockResponse();

      await handler(req, res);

      expect(res.statusCode).toBe(200);
      expect(res.getHeader('content-type')).toContain('text/event-stream');
      expect(res.getHeader('cache-control')).toBe('no-cache, no-transform');
      expect(res.getHeader('connection')).toBe('keep-alive');
      expect(res.getHeader('x-accel-buffering')).toBe('no');
      expect(res.flushed).toBe(true);
      expect(res.body).toContain('openchamber:notification-stream-ready');
      expect(clients.has(res)).toBe(true);
      expect(vi.getTimerCount()).toBe(1);
      expect(res.bodyFlushCount).toBe(1);

      vi.advanceTimersByTime(NOTIFICATION_SSE_HEARTBEAT_INTERVAL_MS);
      expect(res.body).toContain(':heartbeat\n\n');
      expect(res.bodyFlushCount).toBe(2);

      res.emit('error');
      expect(clients.has(res)).toBe(false);
      expect(vi.getTimerCount()).toBe(0);

      const bodyAfterClose = res.body;
      vi.advanceTimersByTime(NOTIFICATION_SSE_HEARTBEAT_INTERVAL_MS);
      expect(res.body).toBe(bodyAfterClose);
    } finally {
      vi.useRealTimers();
    }
  });

  it('serves OpenChamber SSE with nginx-safe headers', async () => {
    const { app, getRoute } = createRouteRegistry();
    const clients = new Set();

    registerScheduledTaskRoutes(app, {
      getOpenChamberEventClients: () => clients,
      writeSseEvent(res, payload) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      },
    });

    const handler = getRoute('GET', '/api/openchamber/events');
    const req = createMockRequest();
    const res = createMockResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.getHeader('content-type')).toContain('text/event-stream');
    expect(res.getHeader('cache-control')).toBe('no-cache, no-transform');
    expect(res.getHeader('connection')).toBe('keep-alive');
    expect(res.getHeader('x-accel-buffering')).toBe('no');
    expect(res.flushed).toBe(true);
    expect(res.body).toContain('openchamber:event-stream-ready');
    expect(clients.has(res)).toBe(true);

    req.emit('close');
    expect(clients.has(res)).toBe(false);
  });

  it('starts a paired hub\'s tool view with the pages its session waits on, and no other stream with any', async () => {
    const { app, getRoute } = createRouteRegistry();
    registerScheduledTaskRoutes(app, {
      getOpenChamberEventClients: () => new Set(),
      writeSseEvent(res, payload) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      },
      readWaitingPages: (sessionId) => [{ id: 'call_1', sessionID: sessionId, title: 'API token' }],
    });
    const readyOf = async (route, prepare = () => {}) => {
      const req = createMockRequest();
      req.once = req.on;
      prepare(req);
      const res = createMockResponse();
      await getRoute('GET', route)(req, res);
      req.emit('close');
      return JSON.parse(res.body.split('\n\n')[0].slice('data: '.length)).properties;
    };

    const view = await readyOf('/api/openchamber/sessions/:toolSession/tool-events', (req) => {
      req.params.toolSession = 'ses_abcdefgh1';
      markHubRequest(req, 'hub-a');
    });
    expect(view.pages).toEqual([{ id: 'call_1', title: 'API token' }]);
    expect((await readyOf('/api/openchamber/events')).pages).toBeUndefined();
  });

  it('beats the OpenChamber SSE at the interval the client asks for, held between 15 and 30 s', async () => {
    vi.useFakeTimers();
    try {
      const { app, getRoute } = createRouteRegistry();
      registerScheduledTaskRoutes(app, {
        getOpenChamberEventClients: () => new Set(),
        writeSseEvent(res, payload) {
          res.write(`data: ${JSON.stringify(payload)}\n\n`);
        },
      });
      const handler = getRoute('GET', '/api/openchamber/events');
      const beatsInFiveMinutes = async (heartbeat) => {
        const req = createMockRequest();
        req.query = heartbeat === undefined ? {} : { heartbeat };
        const res = createMockResponse();
        await handler(req, res);
        vi.advanceTimersByTime(300_000);
        req.emit('close');
        return res.body.split('openchamber:heartbeat').length - 1;
      };

      // No parameter is a client built before it: the old 25 s.
      expect(await beatsInFiveMinutes(undefined)).toBe(12);
      expect(await beatsInFiveMinutes('25000')).toBe(12);
      expect(await beatsInFiveMinutes('30000')).toBe(10);
      expect(await beatsInFiveMinutes('15000')).toBe(20);
      expect(await beatsInFiveMinutes('120000')).toBe(10);
      expect(await beatsInFiveMinutes('1000')).toBe(20);
      expect(await beatsInFiveMinutes('junk')).toBe(12);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
