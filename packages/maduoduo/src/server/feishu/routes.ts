import type { FeishuRuntime } from './runtime.js';

export interface FeishuRouteRequest {
  body?: unknown;
  params?: Record<string, string>;
  query?: Record<string, unknown>;
}

export interface FeishuRouteResponse {
  status: (code: number) => FeishuRouteResponse;
  json: (body: unknown) => unknown;
}

export type FeishuRouteHandler = (
  req: FeishuRouteRequest,
  res: FeishuRouteResponse,
) => void | Promise<void>;

/**
 * Minimal app surface used by the Feishu routes. The host provides the real
 * router (Express or an equivalent); JSON bodies are expected to be parsed
 * upstream, so no body-parser middleware is registered here.
 */
export interface FeishuRouteApp {
  get: (path: string, handler: FeishuRouteHandler) => unknown;
  put: (path: string, handler: FeishuRouteHandler) => unknown;
  post: (path: string, handler: FeishuRouteHandler) => unknown;
}

export interface FeishuRouteOptions {
  feishuRuntime?: FeishuRuntime;
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  (value !== null && typeof value === 'object' ? value as Record<string, unknown> : null);

const messageOf = (error: unknown): string => {
  if (!error || typeof error !== 'object') {
    return typeof error === 'string' ? error : '';
  }
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' ? message : '';
};

export const registerFeishuRoutes = (app: FeishuRouteApp, { feishuRuntime }: FeishuRouteOptions = {}): void => {
  if (!feishuRuntime) {
    console.warn('[feishu] runtime not provided; routes disabled');
    return;
  }

  app.get('/api/feishu/config', (req, res) => {
    try {
      const config = feishuRuntime.getConfig();
      res.json({
        appId: config.appId,
        appSecret: config.appSecret,
        receive: config.receive,
        notifyOnCompletion: config.notifyOnCompletion,
        notifyOnError: config.notifyOnError,
        configured: Boolean(config.appId && config.appSecret),
      });
    } catch (error) {
      console.error('[API:GET /api/feishu/config] Failed:', error);
      res.status(500).json({ error: messageOf(error) || 'Failed to read Feishu config' });
    }
  });

  app.put('/api/feishu/config', (req, res) => {
    try {
      const config = feishuRuntime.saveConfig(req.body ?? {});
      res.json({
        ok: true,
        appId: config.appId,
        appSecret: config.appSecret,
        receive: config.receive,
        notifyOnCompletion: config.notifyOnCompletion,
        notifyOnError: config.notifyOnError,
        configured: Boolean(config.appId && config.appSecret),
      });
    } catch (error) {
      console.error('[API:PUT /api/feishu/config] Failed:', error);
      res.status(500).json({ error: messageOf(error) || 'Failed to save Feishu config' });
    }
  });

  app.post('/api/feishu/test', async (req, res) => {
    try {
      const result = await feishuRuntime.test(req.body ?? {});
      res.status(result.ok ? 200 : 502).json(result);
    } catch (error) {
      console.error('[API:POST /api/feishu/test] Failed:', error);
      res.status(500).json({ ok: false, stage: 'token', error: messageOf(error) || 'Feishu test failed' });
    }
  });

  app.post('/api/feishu/bind', async (req, res) => {
    try {
      const body = asRecord(req.body);
      const timeoutMs = Number(body?.timeoutMs);
      const result = await feishuRuntime.startBind({
        timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.min(timeoutMs, 300000) : undefined,
      });
      res.status(result.ok ? 200 : 400).json(result);
    } catch (error) {
      console.error('[API:POST /api/feishu/bind] Failed:', error);
      res.status(500).json({ ok: false, error: messageOf(error) || 'Failed to start Feishu binding' });
    }
  });

  app.post('/api/feishu/unbind', (req, res) => {
    try {
      feishuRuntime.unbind();
      res.json({ ok: true });
    } catch (error) {
      console.error('[API:POST /api/feishu/unbind] Failed:', error);
      res.status(500).json({ ok: false, error: messageOf(error) || 'Failed to unbind Feishu session' });
    }
  });

  app.post('/api/feishu/reconnect', async (req, res) => {
    try {
      const result = await feishuRuntime.reconnect();
      res.status(result.ok ? 200 : 400).json(result);
    } catch (error) {
      console.error('[API:POST /api/feishu/reconnect] Failed:', error);
      res.status(500).json({ ok: false, error: messageOf(error) || 'Failed to reconnect Feishu' });
    }
  });

  app.get('/api/feishu/status', (req, res) => {
    try {
      res.json(feishuRuntime.getStatus());
    } catch (error) {
      console.error('[API:GET /api/feishu/status] Failed:', error);
      res.status(500).json({ error: messageOf(error) || 'Failed to read Feishu status' });
    }
  });
};
