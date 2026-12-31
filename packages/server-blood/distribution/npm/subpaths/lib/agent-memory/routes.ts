import express from 'express';
import { binding } from '../../native.js';
import { isRecord } from '../shared/guards.js';
import { isMemoryText, isMemoryType } from './contracts.js';
import type { MemoryTarget, MemoryWriteInput } from './contracts.js';
import type { DreamState, DreamRecord } from './runtime.js';
import type { RequestHandler, Response } from '../shared/http-contracts.js';
import type { registerAgentMemoryRoutes as Register } from '../../../contracts/lib/agent-memory/routes.js';

const dream = binding<(state: DreamState | null) => (DreamRecord & { canUndo: boolean }) | null>('core.memoryDream');
const user = { origin: 'user' } as const;
const base = '/api/agent-memory';
const parse = express.json({ limit: '1mb' });
function failure(res: Response, cause: unknown, fallback: string) {
  const message = cause instanceof Error ? cause.message : fallback;
  if (cause instanceof Error && 'status' in cause && cause.status === 409) return res.status(409).json({ error: message });
  if (/is required|unsupported characters|holds at most/.test(message)) return res.status(400).json({ error: message });
  return res.status(500).json({ error: message || fallback });
}
type Scoped = (target: MemoryTarget, req: Parameters<RequestHandler>[0], res: Response) => ReturnType<RequestHandler>;
const scoped = (fallback: string, handle: Scoped): RequestHandler => async (req, res) => {
  const { scope, projectId } = req.query;
  if (scope !== 'global' && scope !== 'project') return res.status(400).json({ error: 'scope must be global or project' });
  const target: MemoryTarget = { scope };
  if (scope === 'project') {
    if (!isMemoryText(projectId) || !projectId.trim()) return res.status(400).json({ error: 'projectId is required for project scope' });
    target.projectId = projectId;
  }
  try { return await handle(target, req, res); }
  catch (error) { return failure(res, error, fallback); }
};
export const registerAgentMemoryRoutes: typeof Register = (app, { agentMemoryRuntime: runtime, isAgentMemoryEnabled }) => {
  const enabled: RequestHandler = async (_, res, next) => {
    try {
      if (isAgentMemoryEnabled && !await isAgentMemoryEnabled()) return res.status(404).json({ error: 'Agent memory is disabled', disabled: true });
    } catch { return res.status(503).json({ error: 'Agent memory availability is unknown' }); }
    return next();
  };
  const readFailure = 'Failed to read agent memory';
  app.get(base, enabled, scoped(readFailure, async (target, _, res) => res.json(await runtime.read(target))));
  app.get(`${base}/all`, enabled, async ({ query }, res) => {
    const id = isMemoryText(query.projectId) && query.projectId.trim() ? query.projectId : null;
    try {
      const [all, global, project] = await Promise.all([
        runtime.readAll(id), runtime.readDreamState({ scope: 'global' }),
        id ? runtime.readDreamState({ scope: 'project', projectId: id }) : null,
      ]);
      return res.json({ ...all, dream: { global: dream(global), project: dream(project) } });
    } catch (error) { return failure(res, error, readFailure); }
  });
  app.post(`${base}/dream/undo`, enabled, scoped('Failed to undo the dreaming pass', async (target, _, res) => {
    const restored = await runtime.undoDream(target, user);
    return restored ? res.json(restored) : res.status(409).json({ error: 'There is no dreaming pass to undo' });
  }));
  app.patch(`${base}/:memoryId`, enabled, parse, scoped('Failed to save memory', async (target, { body, params }, res) => {
    if (!isRecord(body)) return res.status(400).json({ error: 'Body must be an object' });
    const patch: MemoryWriteInput = {};
    for (const key of ['title', 'body'] as const) {
      if (body[key] === undefined) continue;
      if (!isMemoryText(body[key])) return res.status(400).json({ error: `${key} must be a string` });
      patch[key] = body[key];
    }
    if (body.type !== undefined) {
      if (!isMemoryType(body.type)) return res.status(400).json({ error: 'type must be fact, preference, or reference' });
      patch.type = body.type;
    }
    const updated = await runtime.update(target, params.memoryId, patch, user);
    return updated ? res.json(updated) : res.status(404).json({ error: 'Memory not found' });
  }));
  app.delete(`${base}/:memoryId`, enabled, scoped('Failed to delete memory', async (target, { params }, res) => {
    const result = await runtime.remove(target, params.memoryId, user);
    return result.deleted ? res.json(result) : res.status(404).json({ error: 'Memory not found' });
  }));
};
