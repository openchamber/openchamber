import { z } from 'zod';
import type { registerUsageHistoryRoutes as Register } from '../../../contracts/lib/usage-history/routes.js';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();
const query = z.object({ from: date, to: date });
const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
export const registerUsageHistoryRoutes: typeof Register = (app, { usageHistoryRuntime: runtime }) => {
  app.get('/api/usage-history', (req, res) => {
    const range = query.safeParse(req.query);
    if (!range.success) return res.status(400).json({ error: 'from and to must be YYYY-MM-DD dates' });
    try { return res.json(runtime.read(range.data)); }
    catch (error) {
      console.warn('[usage-history] failed to read:', message(error));
      return res.status(500).json({ error: 'The usage history could not be read' });
    }
  });
  app.post('/api/usage-history/sync', async (_req, res) => {
    try {
      await runtime.syncIfStale();
      return res.json(runtime.status());
    } catch (error) {
      return res.status(502).json({ error: `OpenCode did not answer: ${message(error)}` });
    }
  });
};
