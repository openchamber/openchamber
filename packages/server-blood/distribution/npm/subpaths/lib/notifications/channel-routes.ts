import express from 'express';
import { isRequestBodyObject } from './inputs.js';
import type { registerNotificationChannelRoutes as Register } from '../../../contracts/lib/notifications/channel-routes.js';
import type { Response } from '../shared/http-contracts.js';
import type { NotificationFailure } from '../../../contracts/lib/notifications/inputs.js';

async function respond(res: Response, run: () => Promise<object>) {
  try { res.json(await run()); } catch (cause) {
    const failure: NotificationFailure = cause && (typeof cause === 'object' || typeof cause === 'function') ? cause : {};
    const { status, message, code } = failure;
    res.status(typeof status === 'number' && Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500)
      .json({ error: message ?? 'Request failed', code: code ?? 'INTERNAL_ERROR' });
  }
}
export const registerNotificationChannelRoutes: typeof Register = (app, { channels }) => {
  const root = '/api/notifications/channels';
  const endpoint = `${root}/:providerId/account`;
  app.get(root, (_req, res) => respond(res, async () => ({ channels: await channels.list() })));
  app.put<unknown, { providerId: string }>(endpoint, express.json({ limit: '16kb' }), (req, res) => respond(res, async () => {
    const body = isRequestBodyObject(req.body) ? req.body : {};
    const channel = await channels.connect({
      providerId: req.params.providerId,
      instance: 'instance' in body ? body.instance : undefined,
      token: 'token' in body ? body.token : undefined,
      username: 'username' in body ? body.username : undefined,
    });
    return { channel };
  }));
  app.delete<unknown, { providerId: string }>(endpoint, (req, res) => respond(res, () => channels.disconnect({ providerId: req.params.providerId })));
};
