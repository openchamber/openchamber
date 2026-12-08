import { z } from 'zod';
import { isHubRequest } from '../upstreams/own-origin.js';
import { isRecord } from '../shared/guards.js';
import { areRemoteMachineFilesBlocked, REMOTE_MACHINE_FILES_BLOCKED_ERROR } from '../enterprise-mode.js';

import type { createBrowserControlBroker } from './broker.js';
import type { BrowserControlApp, BrowserControlHandler } from './http-contracts.js';
import type { PreferredBrowserClient } from './preferred-client.js';

const activeBodySchema = z.object({
  connectionId: z.string().trim().min(1),
  previousConnectionId: z.string().trim().min(1).nullable().default(null),
});

interface ResultBody {
  sessionId?: unknown;
  action?: unknown;
  requestId?: unknown;
  ok?: unknown;
  data?: unknown;
  error?: unknown;
}

const isResultBody = (value: unknown): value is ResultBody => Boolean(value) && typeof value === 'object';
const isString = (value: unknown): value is string => typeof value === 'string';

export function registerBrowserControlRoutes(app: Pick<BrowserControlApp, 'post'>, { express, broker, preferredClient }: {
  express: { json: (options: { limit: string }) => BrowserControlHandler };
  broker: Pick<ReturnType<typeof createBrowserControlBroker>, 'claim' | 'resolve' | 'matchesView'>;
  preferredClient: Pick<PreferredBrowserClient, 'markActive'>;
}) {
  app.post('/api/browser-control/active', express.json({ limit: '4kb' }), (req, res) => {
    const body = activeBodySchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: 'connectionId is required' });
      return;
    }
    const preferredConnectionId = preferredClient.markActive(body.data.connectionId, body.data.previousConnectionId);
    if (!preferredConnectionId) {
      res.status(409).json({ error: 'No open connection with that id can drive a page' });
      return;
    }
    res.json({ preferredConnectionId });
  });

  app.post('/api/browser-control/claim', express.json({ limit: '4kb' }), (req, res) => {
    const body: unknown = req.body;
    const requestId = isResultBody(body) && isString(body.requestId) ? body.requestId.trim() : '';
    if (!requestId) {
      res.status(400).json({ error: 'requestId is required' });
      return;
    }
    if (isHubRequest(req) && (!isResultBody(body) || !isString(body.sessionId) || !isString(body.action) || !broker.matchesView(requestId, body.sessionId, body.action))) {
      res.status(403).json({ error: 'This request does not belong to this browser session.' });
      return;
    }
    res.json({ granted: broker.claim(requestId) });
  });

  const result: BrowserControlHandler = (req, res) => {
    const body: unknown = req.body;
    if (!isResultBody(body)) {
      res.status(400).json({ error: 'A JSON body is required' });
      return;
    }

    const requestId = isString(body.requestId) ? body.requestId.trim() : '';
    if (!requestId) {
      res.status(400).json({ error: 'requestId is required' });
      return;
    }

    if (isHubRequest(req) && (!isString(body.sessionId) || !isString(body.action) || !broker.matchesView(requestId, body.sessionId, body.action))) {
      res.status(403).json({ error: 'This request does not belong to this browser session.' });
      return;
    }
    if (isHubRequest(req) && body.action === 'browser.capture' && (req.url?.split('?')[0] !== '/api/browser-control/capture-result' || areRemoteMachineFilesBlocked())) {
      res.status(403).json({ error: REMOTE_MACHINE_FILES_BLOCKED_ERROR });
      return;
    }
    const matched = broker.resolve(requestId, {
      ok: body.ok === true,
      data: isHubRequest(req) && body.action === 'browser.capture' && isRecord(body.data)
        ? { ...body.data, machineCapture: true } : body.data ?? null,
      error: isString(body.error) ? body.error : '',
    });

    res.json({ matched });
  };
  app.post('/api/browser-control/result', express.json({ limit: '2mb' }), result);
  app.post('/api/browser-control/capture-result', express.json({ limit: '2mb' }), result);
}
