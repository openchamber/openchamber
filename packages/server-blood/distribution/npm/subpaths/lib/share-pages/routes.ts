import express from 'express';
import { z } from 'zod';
import { SharingOffError } from '../../sharing-off.js';
import { asControlError, OpenChamberControlError } from '../openchamber-control/error.js';
import type { Request, RequestHandler } from '../shared/http-contracts.js';
import { parsePublicationRequest } from './walkthroughs.js';
import type * as Routes from '../../../contracts/lib/share-pages/routes.js';

const archive = z.object({ archived: z.boolean() });
type PageFailure = { error: string; code?: unknown; sent?: boolean };
const fields = z.object({
  url: z.unknown(), pin: z.unknown(), html: z.unknown(), title: z.unknown(),
  source: z.unknown(), action: z.unknown(), message: z.unknown(),
}).partial();
const body = (req: Request) => fields.safeParse(req.body).data;
function archived(req: Request) {
  const flag = archive.safeParse(req.body);
  if (!flag.success) throw new OpenChamberControlError('archived must be a boolean', 400);
  return flag.data.archived;
}
function handle<T>(fallback: string, work: (req: Request) => Promise<T>): RequestHandler {
  return async (req, res) => {
    try { return res.json(await work(req)); }
    catch (error) {
      const failure = asControlError(error, fallback);
      const data: PageFailure = { error: failure.message };
      if (failure.code) data.code = failure.code;
      if (error instanceof SharingOffError) data.sent = error.sent;
      return res.status(failure.statusCode).json(data);
    }
  };
}
const json = (limit = '16kb') => express.json({ limit });
const read = 'Could not read the shared page';
const update = 'Could not update the page archive';
export const registerReceivedPageRoutes: typeof Routes.registerReceivedPageRoutes = (app, runtime) => {
  const root = '/api/openchamber/received-pages';
  const page = `${root}/:receivedId`;
  app.get(`${root}/config`, handle('Could not read the shared pages settings', () => runtime.config()));
  app.get(root, handle('Could not read the shared pages', () => runtime.list()));
  app.post(root, json(), handle('Could not read the share link', req => runtime.register(body(req)?.url)));
  app.get(page, handle(read, req => runtime.get(req.params.receivedId)));
  app.post(`${page}/archive`, json(), handle(update, req => runtime.setArchived(req.params.receivedId, archived(req))));
  app.post(`${page}/status`, handle(read, req => runtime.refreshStatus(req.params.receivedId)));
  app.post(`${page}/open`, json(), handle('Could not open the shared page', req => runtime.open(req.params.receivedId, body(req)?.pin)));
  app.get(`${page}/document`, handle(read, req => runtime.document(req.params.receivedId)));
  app.post(`${page}/answer`, json('64kb'), handle('Could not send the answer', req => runtime.answer(req.params.receivedId, req.body)));
};
export const registerSharePageRoutes: typeof Routes.registerSharePageRoutes = (app, runtime) => {
  const root = '/api/openchamber/share-pages';
  const page = '/api/openchamber/sessions/:sessionId/share-pages/:callId';
  const recipient = `${page}/recipients/:recipientId`;
  const { publications } = runtime;
  if (publications) app.post(`${root}/walkthrough`, json('40mb'), handle('Could not manage publication', async req =>
    ({ publication: await publications(parsePublicationRequest(req.body)) })));
  app.get(`${root}/waiting`, handle('Could not read the pages waiting for answers', () => runtime.listWaiting()));
  app.get(`${root}/sent`, handle('Could not read sent pages', () => runtime.listSent()));
  app.get(page, handle(read, ({ params: p }) => runtime.getGroup(p.sessionId, p.callId)));
  app.post(`${page}/archive`, json(), handle(update, req => runtime.setArchived(req.params.sessionId, req.params.callId, archived(req))));
  app.post(`${page}/document`, json('40mb'), handle('Could not share the page', req => {
    const data = body(req);
    return runtime.uploadDocument(req.params.sessionId, req.params.callId, { html: data?.html, title: data?.title, source: data?.source });
  }));
  app.post(`${recipient}/cancel`, handle('Could not withdraw the link', ({ params: p }) =>
    runtime.cancelRecipient(p.sessionId, p.callId, p.recipientId)));
  app.post(`${recipient}/dismiss`, handle('Could not remove it from the list', ({ params: p }) =>
    runtime.dismissRecipient(p.sessionId, p.callId, p.recipientId)));
  app.post(`${recipient}/resend`, handle('Could not make a new link', ({ params: p }) =>
    runtime.resendRecipient(p.sessionId, p.callId, p.recipientId)));
  app.post(`${recipient}/contact`, json(), handle('Could not switch to a link', req => {
    const { sessionId, callId, recipientId } = req.params;
    const data = body(req);
    return runtime.chooseContact(sessionId, callId, recipientId, data ? { action: data.action } : {});
  }));
  app.post(`${page}/send`, json('128kb'), handle('Could not send the message', req =>
    runtime.sendMessage(req.params.sessionId, req.params.callId, { message: body(req)?.message })));
  app.get(`${page}/preview`, handle(read, ({ params: p }) => runtime.preview(p.sessionId, p.callId)));
};
