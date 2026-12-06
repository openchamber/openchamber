import { accountsEnabled } from '../openchamber-account/endpoint.js';
import { answerAccountsOff } from '../openchamber-account/off-switch.js';
import express from 'express';

import { asControlError, OpenChamberControlError } from '../openchamber-control/error.js';
import type { Application, Request, RequestHandler } from '../shared/http-contracts.js';
import { bundledItemsSchema, chooseContactBundle, MAX_BUNDLED_ITEMS } from './contact-bundle.js';
import type { createReceivedPagesRuntime } from './received-runtime.js';
import { SharingOffError, type createSharePagesRuntime } from './runtime.js';

interface PageBody {
  url?: unknown;
  pin?: unknown;
  html?: unknown;
  title?: unknown;
  source?: unknown;
  action?: unknown;
  accountId?: unknown;
  root?: unknown;
  message?: unknown;
  also?: unknown;
}

interface PageErrorBody {
  error: string;
  code?: unknown;
  sent?: boolean;
}

const isPageBody = (value: unknown): value is PageBody => value !== null && typeof value === 'object';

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
  app.post(`${RECEIVED}/:receivedId/status`, handle('Could not read the shared page', (req) => runtime.refreshStatus(req.params.receivedId)));
  app.post(`${RECEIVED}/:receivedId/open`, express.json({ limit: '16kb' }), handle('Could not open the shared page', (req) => (
    runtime.open(req.params.receivedId, isPageBody(req.body) ? req.body.pin : undefined)
  )));
  if (!accountsEnabled()) {
    answerAccountsOff(app, `${RECEIVED}/:receivedId/contact`);
  }
  app.post(`${RECEIVED}/:receivedId/contact`, express.json({ limit: '16kb' }), handle('Could not mark the sender as compared', (req) => (
    runtime.compareSender(req.params.receivedId, isPageBody(req.body) ? { root: req.body.root } : {})
  )));
  app.get(`${RECEIVED}/:receivedId/document`, handle('Could not read the shared page', (req) => runtime.document(req.params.receivedId)));
  app.post(`${RECEIVED}/:receivedId/answer`, express.json({ limit: '64kb' }), handle('Could not send the answer', (req) => (
    runtime.answer(req.params.receivedId, req.body)
  )));
};

export const registerSharePageRoutes = (app: Application, runtime: ReturnType<typeof createSharePagesRuntime>) => {
  app.get('/api/openchamber/share-pages/waiting', handle('Could not read the pages waiting for answers', () => runtime.listWaiting()));

  app.get(BASE, handle('Could not read the shared page', (req) => runtime.getGroup(req.params.sessionId, req.params.callId)));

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

  if (!accountsEnabled()) answerAccountsOff(app, `${BASE}/recipients/:recipientId/contact`);
  app.post(`${BASE}/recipients/:recipientId/contact`, express.json({ limit: '16kb' }), handle<object>('Could not record the choice', async (req) => {
    const choice = isPageBody(req.body) ? { action: req.body.action, accountId: req.body.accountId, root: req.body.root } : {};
    const { sessionId, callId, recipientId } = req.params;
    if (!isPageBody(req.body) || req.body.also === undefined) return runtime.chooseContact(sessionId, callId, recipientId, choice);
    const also = bundledItemsSchema.safeParse(req.body.also);
    if (!also.success || !callId || !recipientId) throw new OpenChamberControlError(`also must be a list of at most ${MAX_BUNDLED_ITEMS} { callId, recipientId }`, 400);
    return chooseContactBundle(runtime, sessionId, [{ callId, recipientId }, ...also.data], choice);
  }));

  app.post(`${BASE}/send`, express.json({ limit: '128kb' }), handle('Could not send the message', (req) => (
    runtime.sendMessage(req.params.sessionId, req.params.callId, { message: isPageBody(req.body) ? req.body.message : undefined })
  )));

  app.get(`${BASE}/preview`, handle('Could not read the shared page', (req) => runtime.preview(req.params.sessionId, req.params.callId)));
};
