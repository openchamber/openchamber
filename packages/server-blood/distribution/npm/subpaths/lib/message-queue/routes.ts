import { isRecord, isString } from '../shared/guards.js';
import type { registerMessageQueueRoutes as Register } from '../../../contracts/lib/message-queue/routes.js';
import type { Response } from '../../../contracts/lib/shared/http-contracts.js';
import { hasReadableFields, isInteger } from './runtime.js';

export const registerMessageQueueRoutes: typeof Register = (app, runtime) => {
  const base = '/api/message-queue';
  const session = `${base}/sessions/:sessionId`;
  async function send<Result>(response: Response, fallback: string, run: () => Promise<Result>) {
    try { response.json(await run()); } catch (error) {
      const fields = hasReadableFields(error) ? error : undefined;
      const status = error instanceof TypeError ? 400 : isInteger(fields?.status) ? fields.status : 500;
      response.status(status).json({ error: fields?.message ?? fallback });
    }
  }
  app.get(base, (_, res) => send(res, 'Failed to load message queue', async () => { await runtime.load(); return runtime.snapshot(); }));
  app.post(`${session}/items`, (req, res) => send(res, 'Failed to queue message', () => {
    const body = req.body;
    if (isRecord(body) && isRecord(body.item) && 'scheduledTask' in body.item && body.item.scheduledTask) throw new TypeError('scheduledTask is server-owned');
    const data = isRecord(body) ? body : {};
    const key = 'clientKey' in data ? data.clientKey : undefined;
    return runtime.enqueue(req.params.sessionId, 'directory' in data ? data.directory : undefined, 'item' in data ? data.item : undefined, key === undefined || isString(key) ? key : '');
  }));
  app.post(`${session}/take`, (req, res) => send(res, 'Failed to take queued messages', () => runtime.takeAll(req.params.sessionId)));
  app.put(`${session}/order`, (req, res) => send(res, 'Failed to reorder queue', () => runtime.reorder(req.params.sessionId,
    isRecord(req.body) && 'itemIds' in req.body ? req.body.itemIds : undefined)));
  app.delete(session, (req, res) => send(res, 'Failed to clear queue', () => runtime.clear(req.params.sessionId)));
  app.post(`${session}/items/:itemId/take`, (req, res) => send(res, 'Failed to take queued message', () => runtime.take(req.params.sessionId, req.params.itemId)));
  app.delete(`${session}/enqueues/:clientKey`, (req, res) => send(res, 'Failed to cancel queued message', () => runtime.cancelEnqueue(req.params.sessionId, req.params.clientKey ?? '')));
  app.delete(`${session}/items/:itemId`, (req, res) => send(res, 'Failed to remove queued message', () => runtime.remove(req.params.sessionId, req.params.itemId)));
};
