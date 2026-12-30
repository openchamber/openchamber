import express from 'express';
import { z } from 'zod';

import { asControlError, OpenChamberControlError } from '../openchamber-control/error.js';
import type { Application, Request, RequestHandler } from '../shared/http-contracts.js';
import type { createReceivedPagesRuntime } from './received-runtime.js';
import { parsePublicationRequest, type createWalkthroughPublications } from './walkthroughs.js';
import { SharingOffError, type createSharePagesRuntime } from './runtime.js';

interface PageBody {
  url?: unknown;
  pin?: unknown;
  html?: unknown;
  title?: unknown;
  source?: unknown;
  action?: unknown;
  message?: unknown;
}

interface PageErrorBody {
  error: string;
  code?: unknown;
  sent?: boolean;
}

const isPageBody = (value: unknown): value is PageBody => value !== null && typeof value === 'object';

const archiveRequest = z.object({ archived: z.boolean() });
const archiveFlag = (req: Request) => {
  const parsed = archiveRequest.safeParse(req.body);
  if (!parsed.success) throw new OpenChamberControlError('archived must be a boolean', 400);
  return parsed.data.archived;
};

const BASE = '/api/openchamber/sessions/:sessionId/share-pages/:callId';

const handle = <Result>(fallback: string, work: (req: Request) => Promise<Result>): RequestHandler => async (req, res) => {
  try {
    return res.json(await work(req));
  } catch (error) {
    const controlError = asControlError(error, fallback);
    const body: PageErrorBody = { error: controlError.message };
    if (controlError.code) body.code = controlError.code;
    if (error instanceof SharingOffError) body.sent = error.sent;
    return res.status(controlError.statusCode).json(body);
  }
};

const RECEIVED = '/api/openchamber/received-pages';

export const registerReceivedPageRoutes = (app: Application, runtime: ReturnType<typeof createReceivedPagesRuntime>) => {
  app.get(`${RECEIVED}/config`, handle('Could not read the shared pages settings', () => runtime.config()));
  app.get(RECEIVED, handle('Could not read the shared pages', () => runtime.list()));
  app.post(RECEIVED, express.json({ limit: '16kb' }), handle('Could not read the share link', (req) => runtime.register(isPageBody(req.body) ? req.body.url : undefined)));
  app.get(`${RECEIVED}/:receivedId`, handle('Could not read the shared page', (req) => runtime.get(req.params.receivedId)));
  app.post(`${RECEIVED}/:receivedId/archive`, express.json({ limit: '16kb' }), handle('Could not update the page archive', (req) => (
    runtime.setArchived(req.params.receivedId, archiveFlag(req))
  )));
  app.post(`${RECEIVED}/:receivedId/status`, handle('Could not read the shared page', (req) => runtime.refreshStatus(req.params.receivedId)));
  app.post(`${RECEIVED}/:receivedId/open`, express.json({ limit: '16kb' }), handle('Could not open the shared page', (req) => (
    runtime.open(req.params.receivedId, isPageBody(req.body) ? req.body.pin : undefined)
  )));
  app.get(`${RECEIVED}/:receivedId/document`, handle('Could not read the shared page', (req) => runtime.document(req.params.receivedId)));
  app.post(`${RECEIVED}/:receivedId/answer`, express.json({ limit: '64kb' }), handle('Could not send the answer', (req) => (
    runtime.answer(req.params.receivedId, req.body)
  )));
};

export const registerSharePageRoutes = (app: Application, runtime: ReturnType<typeof createSharePagesRuntime> & { publications?: ReturnType<typeof createWalkthroughPublications> }) => {
  const { publications } = runtime;
  if (publications) app.post('/api/openchamber/share-pages/walkthrough', express.json({ limit: '40mb' }), handle('Could not manage publication', async (req) => (
    { publication: await publications(parsePublicationRequest(req.body)) }
  )));
  app.get('/api/openchamber/share-pages/waiting', handle('Could not read the pages waiting for answers', () => runtime.listWaiting()));
  app.get('/api/openchamber/share-pages/sent', handle('Could not read sent pages', () => runtime.listSent()));

  app.get(BASE, handle('Could not read the shared page', (req) => runtime.getGroup(req.params.sessionId, req.params.callId)));
  app.post(`${BASE}/archive`, express.json({ limit: '16kb' }), handle('Could not update the page archive', (req) => (
    runtime.setArchived(req.params.sessionId, req.params.callId, archiveFlag(req))
  )));

  app.post(`${BASE}/document`, express.json({ limit: '40mb' }), handle('Could not share the page', (req) => (
    runtime.uploadDocument(req.params.sessionId, req.params.callId, {
      html: isPageBody(req.body) ? req.body.html : undefined,
      title: isPageBody(req.body) ? req.body.title : undefined,
      source: isPageBody(req.body) ? req.body.source : undefined,
    })
  )));

  app.post(`${BASE}/recipients/:recipientId/cancel`, handle('Could not withdraw the link', (req) => (
    runtime.cancelRecipient(req.params.sessionId, req.params.callId, req.params.recipientId)
  )));

  app.post(`${BASE}/recipients/:recipientId/dismiss`, handle('Could not remove it from the list', (req) => (
    runtime.dismissRecipient(req.params.sessionId, req.params.callId, req.params.recipientId)
  )));

  app.post(`${BASE}/recipients/:recipientId/resend`, handle('Could not make a new link', (req) => (
    runtime.resendRecipient(req.params.sessionId, req.params.callId, req.params.recipientId)
  )));

  app.post(`${BASE}/recipients/:recipientId/contact`, express.json({ limit: '16kb' }), handle('Could not switch to a link', (req) => (
    runtime.chooseContact(req.params.sessionId, req.params.callId, req.params.recipientId, isPageBody(req.body) ? { action: req.body.action } : {})
  )));

  app.post(`${BASE}/send`, express.json({ limit: '128kb' }), handle('Could not send the message', (req) => (
    runtime.sendMessage(req.params.sessionId, req.params.callId, { message: isPageBody(req.body) ? req.body.message : undefined })
  )));

  app.get(`${BASE}/preview`, handle('Could not read the shared page', (req) => runtime.preview(req.params.sessionId, req.params.callId)));
};
