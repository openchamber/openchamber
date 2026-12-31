import { z } from 'zod';
import { sessionIdSchema } from './runtime.js';
import type { registerSessionTodosRoutes as Register } from '../../../contracts/lib/session-todos/routes.js';

const query = z.object({ directory: z.string().trim().min(1) });
export const registerSessionTodosRoutes: typeof Register = (app, { sessionTodosRuntime }) => {
  app.get('/api/session-todos/:sessionId', async (req, res) => {
    const id = sessionIdSchema.safeParse(req.params.sessionId).data;
    const target = query.safeParse(req.query).data;
    if (!id || !target) return res.status(400).json({ error: 'a session id and directory are required' });
    try { return res.json(await sessionTodosRuntime.read(id, target.directory)); }
    catch (error) {
      console.warn('[session-todos] failed to read:', error instanceof Error ? error.message : error);
      return res.status(502).json({ error: 'OpenCode did not answer' });
    }
  });
};
