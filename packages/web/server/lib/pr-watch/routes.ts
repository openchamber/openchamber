import type { PrWatchStopResult, PublicPrWatchSnapshot, createPrWatchRuntime } from './runtime.js';

const isFailureObject = (value: unknown): value is object => value !== null
  && (typeof value === 'object' || typeof value === 'function');
const hasHttpStatus = (value: unknown): value is { status: number } => isFailureObject(value)
  && 'status' in value && Number.isInteger(value.status);
const failureMessage = (cause: unknown) => (isFailureObject(cause) && 'message' in cause ? cause.message : undefined);

type PrWatchRuntime = ReturnType<typeof createPrWatchRuntime>;
type PrWatchRouteBody = PublicPrWatchSnapshot | PrWatchStopResult | { error: unknown };

export interface PrWatchRouteResponse {
  status: (status: number) => PrWatchRouteResponse;
  json: (body: PrWatchRouteBody) => void;
}

export interface PrWatchRouteApp {
  get: (route: string, handler: (req: { params: { sessionID?: string }; query: { url?: unknown } }, res: PrWatchRouteResponse) => Promise<void>) => void;
  delete: PrWatchRouteApp['get'];
}

export function registerPrWatchRoutes(app: PrWatchRouteApp, runtime: PrWatchRuntime) {
  const respondError = (res: PrWatchRouteResponse, cause: unknown, fallback: string) => {
    res.status(hasHttpStatus(cause) ? cause.status : 500).json({ error: failureMessage(cause) ?? fallback });
  };

  app.get('/api/pr-watch', async (_req, res) => {
    try {
      await runtime.load();
      res.json(runtime.snapshot());
    } catch (error) {
      respondError(res, error, 'Failed to load pull request watches');
    }
  });

  app.delete('/api/pr-watch/sessions/:sessionID', async (req, res) => {
    try {
      res.json(await runtime.unwatch(req.params.sessionID, req.query.url));
    } catch (error) {
      respondError(res, error, 'Failed to stop watching the pull request');
    }
  });
}
