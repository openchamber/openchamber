import { z } from 'zod';
import { areRemoteMachineFilesBlocked, REMOTE_MACHINE_FILES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { isRecord, isString } from '../shared/guards.js';
import { isHubRequest } from '../upstreams/own-origin.js';
import type * as API from '../../../contracts/lib/browser-control/routes.js';
import type { BrowserControlHandler } from '../../../contracts/lib/browser-control/http-contracts.js';

interface ControlBody { requestId?: unknown; sessionId?: unknown; action?: unknown; ok?: unknown; data?: unknown; error?: unknown }
const id = z.string().trim().min(1);
const active = z.object({ connectionId: id, previousConnectionId: id.nullable().default(null) });
export const registerBrowserControlRoutes: typeof API.registerBrowserControlRoutes = (app, { express, broker, preferredClient }) => {
  const bodyOf = (body: unknown): ControlBody | null => body && typeof body === 'object' ? { ...body } : null;
  const requestOf = (body: ControlBody | null) => isString(body?.requestId) ? body.requestId.trim() : '';
  const foreign = (body: ControlBody | null, requestId: string) =>
    !body || !isString(body.sessionId) || !isString(body.action) || !broker.matchesView(requestId, body.sessionId, body.action);
  app.post('/api/browser-control/active', express.json({ limit: '4kb' }), (req, res) => {
    const { data } = active.safeParse(req.body);
    if (!data) { res.status(400).json({ error: 'connectionId is required' }); return; }
    const preferredConnectionId = preferredClient.markActive(data.connectionId, data.previousConnectionId);
    if (preferredConnectionId) res.json({ preferredConnectionId });
    else res.status(409).json({ error: 'No open connection with that id can drive a page' });
  });
  app.post('/api/browser-control/claim', express.json({ limit: '4kb' }), (req, res) => {
    const body = bodyOf(req.body);
    const requestId = requestOf(body);
    if (!requestId) res.status(400).json({ error: 'requestId is required' });
    else if (isHubRequest(req) && foreign(body, requestId)) res.status(403).json({ error: 'This request does not belong to this browser session.' });
    else res.json({ granted: broker.claim(requestId) });
  });
  const result: BrowserControlHandler = (req, res) => {
    const body = bodyOf(req.body);
    if (!body) { res.status(400).json({ error: 'A JSON body is required' }); return; }
    const requestId = requestOf(body);
    if (!requestId) { res.status(400).json({ error: 'requestId is required' }); return; }
    const remote = isHubRequest(req);
    if (remote && foreign(body, requestId)) { res.status(403).json({ error: 'This request does not belong to this browser session.' }); return; }
    const capture = remote && body.action === 'browser.capture';
    const blocked = capture && areRemoteMachineFilesBlocked();
    const onlyError = body.ok === false && body.data === undefined;
    if (capture && !onlyError && (blocked || req.url?.split('?')[0] !== '/api/browser-control/capture-result')) {
      res.status(403).json({ error: REMOTE_MACHINE_FILES_BLOCKED_ERROR });
      return;
    }
    res.json({ matched: broker.resolve(requestId, {
      ok: body.ok === true, data: capture && isRecord(body.data) ? { ...body.data, machineCapture: true } : body.data ?? null,
      error: blocked ? REMOTE_MACHINE_FILES_BLOCKED_ERROR : isString(body.error) ? body.error : '',
    }) });
  };
  app.post('/api/browser-control/result', express.json({ limit: '2mb' }), result);
  app.post('/api/browser-control/capture-result', express.json({ limit: '48mb' }), result);
};
