export interface DdRouteRequest {
  body?: unknown;
  query?: Record<string, unknown>;
}

export interface DdRouteResponse {
  status(code: number): DdRouteResponse;
  json(body: unknown): unknown;
}

export type DdRouteHandler = (req: DdRouteRequest, res: DdRouteResponse) => void | Promise<void>;

// Minimal app surface: the host app (express or any compatible router) parses
// JSON bodies upstream, so this module only registers handlers.
export interface DdRouteApp {
  get(path: string, handler: DdRouteHandler): void;
  put(path: string, handler: DdRouteHandler): void;
  post(path: string, handler: DdRouteHandler): void;
}

export interface DdRouteRuntime {
  getStatus(): Promise<unknown>;
  getConfig(): unknown;
  saveConfig(patch?: Record<string, unknown>): unknown;
}

export interface RegisterDdRoutesOptions {
  ddRuntime?: DdRouteRuntime;
  onConfigChange?: () => Promise<unknown> | unknown;
}

const errorMessageOf = (error: unknown, fallback: string): string => {
  if (error && typeof error === 'object' && 'message' in error && typeof (error as { message?: unknown }).message === 'string') {
    return (error as { message: string }).message;
  }
  return fallback;
};

export const registerDdRoutes = (app: DdRouteApp, { ddRuntime, onConfigChange }: RegisterDdRoutesOptions = {}): void => {
  if (!ddRuntime) {
    console.warn('[dd] runtime not provided; routes disabled');
    return;
  }

  const afterChange = async (): Promise<void> => {
    if (typeof onConfigChange === 'function') {
      await onConfigChange();
    }
  };

  app.get('/api/dd/status', async (_req, res) => {
    try {
      res.json(await ddRuntime.getStatus());
    } catch (error) {
      console.error('[API:GET /api/dd/status] Failed:', error);
      res.status(500).json({ error: errorMessageOf(error, 'Failed to read /dd status') });
    }
  });

  app.get('/api/dd/config', (_req, res) => {
    try {
      res.json(ddRuntime.getConfig());
    } catch (error) {
      console.error('[API:GET /api/dd/config] Failed:', error);
      res.status(500).json({ error: errorMessageOf(error, 'Failed to read /dd config') });
    }
  });

  app.put('/api/dd/config', async (req, res) => {
    try {
      const config = ddRuntime.saveConfig(
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? req.body as Record<string, unknown>
          : {},
      );
      await afterChange();
      res.json(config && typeof config === 'object' ? { ok: true, ...config } : { ok: true });
    } catch (error) {
      console.error('[API:PUT /api/dd/config] Failed:', error);
      res.status(500).json({ error: errorMessageOf(error, 'Failed to save /dd config') });
    }
  });
};
