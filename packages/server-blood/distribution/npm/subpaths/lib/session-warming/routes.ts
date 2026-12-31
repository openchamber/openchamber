import { z } from 'zod';
import { isSpaceDirectory } from '../upstreams/remote-directory.js';
import { sessionIdSchema, warmingMinutesSchema } from './runtime.js';
import type { registerSessionWarmingRoutes as Register } from '../../../contracts/lib/session-warming/routes.js';

const mode = z.object({ mode: z.enum(['off', 'session', 'all']) });
const duration = z.object({ scope: z.enum(['all', 'session']), minutes: warmingMinutesSchema });
const target = z.object({ directory: z.string().trim().min(1), warm: z.boolean() });
const failure = z.object({ message: z.unknown() });
export const registerSessionWarmingRoutes: typeof Register = (app, {
  sessionWarmingRuntime: runtime, setGlobalWarming, setGlobalWarmingDuration,
}) => {
  const base = '/api/session-warming';
  app.get(base, (_, res) => res.json(runtime.snapshot()));
  app.put(`${base}/mode`, ({ body }, res) => {
    const change = mode.safeParse(body).data;
    if (!change) return res.status(400).json({ error: "mode must be 'off', 'all' or 'session'" });
    try { setGlobalWarming(change.mode === 'all'); }
    catch (error) {
      console.error('Failed to save session warming:', error);
      return res.status(500).json({ error: failure.safeParse(error).data?.message || 'Failed to save session warming' });
    }
    return res.json(runtime.setEnabled(change.mode === 'session'));
  });
  app.put(`${base}/duration`, ({ body }, res) => {
    const change = duration.safeParse(body).data;
    if (!change) return res.status(400).json({ error: "scope must be 'all' or 'session' and minutes one of 30, 60, 120, 180" });
    if (change.scope === 'session') return res.json(runtime.setMinutes(change.minutes));
    try { setGlobalWarmingDuration(change.minutes); }
    catch (error) {
      console.error('Failed to save the warm duration:', error);
      return res.status(500).json({ error: failure.safeParse(error).data?.message || 'Failed to save the warm duration' });
    }
    return res.json(runtime.snapshot());
  });
  app.put(`${base}/sessions/:sessionId`, ({ body, params }, res) => {
    const id = sessionIdSchema.safeParse(params.sessionId).data;
    const input = target.safeParse(body).data;
    if (!id || !input) return res.status(400).json({ error: 'a session id, directory and warm are required' });
    if (isSpaceDirectory(input.directory)) return res.status(400).json({ error: 'sessions in an isolated space cannot be kept warm' });
    const result = runtime.setSessionWarm(id, input.directory, input.warm);
    if ('error' in result) return res.status(409).json({ error: 'per-session warming is off' });
    return res.json(result);
  });
};
