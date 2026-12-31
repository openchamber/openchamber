import { z } from 'zod';
import { binding } from '../../native.js';
import { hasProperties } from '../shared/object-guards.js';
import type * as API from '../../../contracts/lib/message-search/routes.js';
import type { MessageCursor, SessionCursor } from './contracts.js';

type Handler = Parameters<Parameters<typeof API.registerMessageSearchRoutes>[0]['get']>[1];
const cursor = binding<{
  (raw: string, key: 'id'): MessageCursor | null;
  (raw: string, key: 'sessionId'): SessionCursor | null;
}>('messageSearch.cursor');
const filters = binding<(value: string | string[] | undefined) => string[]>('messageSearch.filters');

const text = z.string().trim().catch('');
const role = z.enum(['user', 'assistant']);
const lifecycle = z.enum(['active', 'archived', 'all']);
const list = z.union([z.string(), z.array(z.string())]);
const querySchema = z.object({
  q: text, session: text, before: text,
  role: role.nullable().catch(null),
  order: z.enum(['asc', 'desc']).catch('desc'),
  limit: z.coerce.number().int().catch(20),
  directory: list.catch([]),
  lifecycle: lifecycle.catch('all'),
});
const sessionsSchema = z.object({
  q: text, before: text.optional(),
  role: role.optional(),
  lifecycle: lifecycle.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  directory: list.optional(),
  exclude: list.optional(),
});
const OFF = { error: 'Message search is off on this server' };

const guarded = (fallback: string, handler: Handler): Handler => async (req, res) => {
  try { return await handler(req, res); } catch (error) {
    return res.status(500).json({ error: (hasProperties(error) ? error.message : undefined) || fallback });
  }
};

export const registerMessageSearchRoutes: typeof API.registerMessageSearchRoutes = (app, { messageSearchRuntime: runtime }) => {
  app.get('/api/openchamber/message-search/status', guarded('Could not read the search index status',
    async (_req, res) => res.json(await runtime.status())));
  app.delete('/api/openchamber/message-search/index', guarded('Could not delete the search index', async (_req, res) => {
    await runtime.deleteIndex();
    return res.json(await runtime.status());
  }));
  app.get('/api/openchamber/message-search', guarded('Search failed', async (req, res) => {
    const query = querySchema.parse({ role: null, ...req.query });
    const result = await runtime.search({
      query: query.q, sessionId: query.session || null, directories: filters(query.directory), role: query.role,
      lifecycle: query.lifecycle, before: cursor(query.before, 'id'), limit: query.limit, order: query.order,
    });
    if (!result) return res.status(503).json(OFF);
    return res.json({ ...result, next: result.next ? `${result.next.createdAt}:${result.next.id}` : null });
  }));
  app.get('/api/openchamber/message-search/sessions', guarded('Search failed', async (req, res) => {
    const parsed = sessionsSchema.safeParse(req.query);
    if (!parsed.success || !Object.hasOwn(req.query, 'q')) return res.status(400).json({ error: 'Invalid message search parameters' });
    const query = parsed.data;
    const exclude = filters(query.exclude);
    if (exclude.length > 200) return res.status(400).json({ error: 'Too many excluded sessions' });
    const before = query.before ? cursor(query.before, 'sessionId') : null;
    if (query.before && !before) return res.status(400).json({ error: 'Invalid message search cursor' });
    const result = await runtime.searchSessions({
      query: query.q, directories: filters(query.directory), role: query.role ?? null,
      lifecycle: query.lifecycle ?? 'all', before, limit: query.limit ?? 20, exclude,
    });
    if (!result) return res.status(503).json(OFF);
    if (result.status === 'query-too-short') return res.json(result);
    return res.json({ ...result, next: result.next ? `${result.next.createdAt}:${result.next.sessionId}` : null });
  }));
};
