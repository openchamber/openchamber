import { z } from 'zod';
import { controlErrorFields } from '../openchamber-control/error.js';
import type * as API from '../../../contracts/lib/pr-watch/routes.js';
export type { PrWatchRouteResponse, PrWatchRouteApp } from '../../../contracts/lib/pr-watch/routes.js';

const httpStatus = z.number().refine(Number.isInteger).catch(500);
export const registerPrWatchRoutes: typeof API.registerPrWatchRoutes = (app, runtime) => {
  const handle = (fallback: string, run: Parameters<API.PrWatchRouteApp['get']>[1]): typeof run =>
    async (request, response) => {
      try { await run(request, response); }
      catch (error) {
        const fields = controlErrorFields(error);
        response.status(httpStatus.parse(fields?.status)).json({ error: fields?.message ?? fallback });
      }
    };
  app.get('/api/pr-watch', handle('Failed to load pull request watches', async (_, response) => {
    await runtime.load();
    response.json(runtime.snapshot());
  }));
  app.delete('/api/pr-watch/sessions/:sessionID', handle('Failed to stop watching the pull request', async (request, response) => {
    response.json(await runtime.unwatch(request.params.sessionID, request.query.url));
  }));
};
