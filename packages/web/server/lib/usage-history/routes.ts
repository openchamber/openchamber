import { z } from 'zod';
import type { createUsageHistoryRuntime } from './runtime.js';
import type { Response } from '../shared/http-contracts.js';

const dayKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const rangeSchema = z.object({
  from: dayKey.optional(),
  to: dayKey.optional(),
});

type UsageHistoryRuntime = Pick<ReturnType<typeof createUsageHistoryRuntime>, 'read' | 'status' | 'syncIfStale'>;

type RouteResponse = Response<unknown>;

interface UsageHistoryApp {
  get: (path: string, handler: (req: { query: unknown }, res: RouteResponse) => Promise<RouteResponse> | RouteResponse) => void;
  post: (path: string, handler: (req: { query: unknown }, res: RouteResponse) => Promise<RouteResponse>) => void;
}

const errorMessage = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

export const registerUsageHistoryRoutes = (app: UsageHistoryApp, { usageHistoryRuntime }: { usageHistoryRuntime: UsageHistoryRuntime }) => {
  app.get('/api/usage-history', (req, res) => {
    const range = rangeSchema.safeParse(req.query);
    if (!range.success) return res.status(400).json({ error: 'from and to must be YYYY-MM-DD dates' });
    try {
      return res.json(usageHistoryRuntime.read(range.data));
    } catch (error) {
      console.warn('[usage-history] failed to read:', errorMessage(error));
      return res.status(500).json({ error: 'The usage history could not be read' });
    }
  });

  app.post('/api/usage-history/sync', async (_req, res) => {
    try {
      await usageHistoryRuntime.syncIfStale();
      return res.json(usageHistoryRuntime.status());
    } catch (error) {
      return res.status(502).json({ error: `OpenCode did not answer: ${errorMessage(error)}` });
    }
  });
};
