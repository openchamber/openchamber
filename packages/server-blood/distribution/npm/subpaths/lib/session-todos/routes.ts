import { z } from 'zod';
import { sessionIdSchema } from './runtime.js';
import type { registerSessionTodosRoutes as Register } from '../../../contracts/lib/session-todos/routes.js';

const query = z.object({ directory: z.string().trim().min(1) });
const hasErrorMessage = (value: unknown) => value !== null && value !== undefined && 'message' in Object(value);
export const registerSessionTodosRoutes: typeof Register = (app, { sessionTodosRuntime }) => {
  app.get('/api/session-todos/:sessionId', async (req, res) => {
    const sessionId = sessionIdSchema.safeParse(req.params.sessionId);
    const parsedQuery = query.safeParse(req.query);
    if (!sessionId.success || !parsedQuery.success) return res.status(400).json({ error: 'a session id and directory are required' });
    try { return res.json(await sessionTodosRuntime.read(sessionId.data, parsedQuery.data.directory)); }
    catch (error) {
      console.warn('[session-todos] failed to read:', (hasErrorMessage(error) ? (error as { message?: unknown }).message : undefined) ?? error);
      return res.status(502).json({ error: 'OpenCode did not answer' });
    }
  });
};
