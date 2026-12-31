import express from 'express';
import { binding } from '../../native.js';
import { isHubRequest } from '../upstreams/own-origin.js';
import { OPENCHAMBER_PROJECT_ACTIONS_ACTIONS, OPENCHAMBER_TERMINAL_ACTIONS } from './actions.js';
import { asControlError } from './error.js';
import { NODE_AGENT_ROUTE, TARGETED_AGENT_ACTIONS, HOLDER_AGENT_ACTIONS, SCHEDULER_ACTIONS } from '../nodes/agent-actions.js';
import { parseAgentWorkTarget as parseWorkTarget } from '../../work-target.js';
import { squadArtifactRefusal } from '../../squad-artifact.js';
import { areRemoteMachinesBlocked, REMOTE_MACHINES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { isUnderNodesRoot, isSpaceKey } from '../nodes/paths.js';
import { isSecureOrLocalConnection } from '../security/client-address.js';
import { asNonEmptyString } from '../shared/guards.js';
import { carriesSecretValue, INSECURE_SECRET_ANSWER_ERROR } from './secret-request.js';
import type { Request, Response } from '../shared/http-contracts.js';
import type { HubCaller } from '../node-self/routes.js';
import type { ControlInput } from './contracts.js';
import type * as Routes from '../../../contracts/lib/openchamber-control/routes.js';

export type { ControlRoutesOptions } from '../../../contracts/lib/openchamber-control/routes.js';
const policy = { NODE_AGENT_ROUTE, TARGETED_AGENT_ACTIONS, HOLDER_AGENT_ACTIONS, SCHEDULER_ACTIONS,
  parseWorkTarget, squadArtifactRefusal, areRemoteMachinesBlocked, REMOTE_MACHINES_BLOCKED_ERROR, isUnderNodesRoot, isSpaceKey };
const tools = new Map<string, string>([['secret.list', 'openchamber_secret']]);
for (const action of OPENCHAMBER_TERMINAL_ACTIONS) tools.set(action, 'openchamber_terminal');
for (const action of OPENCHAMBER_PROJECT_ACTIONS_ACTIONS) tools.set(action, 'openchamber_actions');
interface Refusal { status: number; body: { error: string; code?: string } }
interface Action { action: string; input: ControlInput; directory: ControlInput['directory'] }
const receive = binding<(body: Request['body'], tools: Map<string, string>) => Action | Refusal>('controlService.receive');
const refusal = binding<(deps: typeof policy, action: Action, hub: HubCaller | null, path: string) => Refusal | null>('controlService.refusal');
const failure = binding<(error: ReturnType<typeof asControlError>) => object>('controlService.failure');

function sendError(res: Response, cause: unknown, fallback: string) {
  const error = asControlError(cause, fallback);
  return res.status(error.statusCode).json({ error: error.message });
}
function rejectHub(req: Request, res: Response) {
  if (!isHubRequest(req)) return false;
  res.status(403).json({ error: 'Open this card in the session machine’s own window.' });
  return true;
}

export const registerOpenChamberControlRoutes: typeof Routes.registerOpenChamberControlRoutes = (app, {
  controlService: service, laterPages, hubCallerOf = async () => null, hubStandingOf = async () => 'revoked',
}) => {
  app.post(['/api/openchamber/control', NODE_AGENT_ROUTE], express.json({ limit: '1mb' }), async (req, res) => {
    const controller = new AbortController();
    const abort = () => { if (!res.writableEnded) controller.abort(); };
    req.once('aborted', abort);
    res.once('close', abort);
    try {
      const request = receive(req.body, tools);
      if ('status' in request) return res.status(request.status).json(request.body);
      const hubCaller = await hubCallerOf(req);
      const denied = refusal(policy, request, hubCaller, req.path);
      if (denied) return res.status(denied.status).json(denied.body);
      const { signal } = controller;
      return res.json(await service.execute(request.action, request.input, request.directory,
        hubCaller ? { signal, hubCaller, hubStanding: () => hubStandingOf(req) } : { signal }));
    } catch (cause) {
      const error = asControlError(cause, 'OpenChamber control action failed');
      return res.status(error.statusCode).json(failure(error));
    } finally {
      req.off('aborted', abort);
      res.off('close', abort);
    }
  });
  app.post('/api/openchamber/render/answer', express.json({ limit: '64kb' }), async (req, res) => {
    try { return res.json(await service.answerPage(req.body ?? {})); }
    catch (cause) { return sendError(res, cause, 'Could not deliver the answer'); }
  });
  app.get('/api/openchamber/render/later', async (req, res) => {
    if (!laterPages) return res.status(503).json({ error: 'This server cannot keep pages open for a later answer' });
    try {
      await laterPages.load();
      const id = asNonEmptyString(req.query.sessionId) ?? undefined;
      if (!id && await hubCallerOf(req)) return res.status(400).json({ error: 'A hub must name the session whose pages it is reading.' });
      return res.json(laterPages.snapshot(id));
    } catch (cause) { return sendError(res, cause, 'Could not read the pages'); }
  });
  app.get('/api/openchamber/secret/connection', (req, res) => res.json({ canSendValues: isSecureOrLocalConnection(req) }));
  app.get('/api/openchamber/secret/fields', (req, res) => {
    if (rejectHub(req, res)) return;
    try { return res.json(service.secretFields(req.query ?? {})); }
    catch (cause) { return sendError(res, cause, 'Could not read the card'); }
  });
  app.post('/api/openchamber/secret/forget-saved', express.json({ limit: '4kb' }), async (req, res) => {
    if (rejectHub(req, res)) return;
    try { return res.json(await service.forgetSavedSecret(req.body ?? {})); }
    catch (cause) { return sendError(res, cause, 'Could not forget the secret'); }
  });
  app.post('/api/openchamber/secret/answer', express.json({ limit: '512kb' }), async (req, res) => {
    if (rejectHub(req, res)) return;
    if (carriesSecretValue(req.body ?? {}) && !isSecureOrLocalConnection(req)) {
      return res.status(403).json({ error: INSECURE_SECRET_ANSWER_ERROR, code: 'insecure_connection' });
    }
    try { return res.json(await service.answerSecret(req.body ?? {})); }
    catch (cause) { return sendError(res, cause, 'Could not save the secret'); }
  });
};
