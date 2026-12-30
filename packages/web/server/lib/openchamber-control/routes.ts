import express from 'express';
import { isHubRequest } from '../upstreams/own-origin.js';
import { OPENCHAMBER_PROJECT_ACTIONS_ACTIONS, OPENCHAMBER_TERMINAL_ACTIONS } from './actions.js';
import { asControlError } from './error.js';
import { NODE_AGENT_ROUTE, TARGETED_AGENT_ACTIONS, HOLDER_AGENT_ACTIONS, SCHEDULER_ACTIONS } from '../nodes/agent-actions.js';
import { parseWorkTarget } from '../nodes/delegation.js';
import { squadArtifactRefusal } from '../nodes/policy.js';
import { areRemoteMachinesBlocked, REMOTE_MACHINES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { isUnderNodesRoot, isSpaceKey } from '../nodes/paths.js';
import { isSecureOrLocalConnection } from '../security/client-address.js';
import { asNonEmptyString } from '../shared/guards.js';
import type { Application, Request } from '../shared/http-contracts.js';
import type { HubCaller } from '../node-self/routes.js';
import type { HubStanding } from '../client-auth/hub-clients.js';
import type { ControlInput } from './contracts.js';
import type { createLaterPages } from './later-pages.js';
import { carriesSecretValue, INSECURE_SECRET_ANSWER_ERROR } from './secret-request.js';
import type { createOpenChamberControlService } from './service.js';
import type { ControlErrorDetails } from './error.js';

export interface ControlRoutesOptions {
  controlService: Pick<ReturnType<typeof createOpenChamberControlService>, 'execute' | 'answerPage' | 'secretFields' | 'answerSecret' | 'forgetSavedSecret'>;
  laterPages?: Pick<ReturnType<typeof createLaterPages>, 'load' | 'snapshot'> | null;
  hubCallerOf?: (req: Request) => Promise<HubCaller | null>;
  hubStandingOf?: (req: Request) => Promise<HubStanding>;
}

interface ControlRequestFields {
  action?: unknown;
  input?: unknown;
  contextDirectory?: unknown;
}

const isAction = (value: unknown): value is string => typeof value === 'string';
const isControlInput = (value: unknown): value is ControlInput => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const AGENT_TOOL_ONLY_ACTIONS = new Map<string, string>([
  ...OPENCHAMBER_TERMINAL_ACTIONS.map((action): [string, string] => [action, 'openchamber_terminal']),
  ...OPENCHAMBER_PROJECT_ACTIONS_ACTIONS.map((action): [string, string] => [action, 'openchamber_actions']),
  ['secret.list', 'openchamber_secret'],
]);

export const registerOpenChamberControlRoutes = (app: Application, { controlService, laterPages = null, hubCallerOf = async () => null, hubStandingOf = async () => 'revoked' }: ControlRoutesOptions) => {
  app.post(['/api/openchamber/control', NODE_AGENT_ROUTE], express.json({ limit: '1mb' }), async (req, res) => {
    const controller = new AbortController();
    const abortOnDisconnect = () => {
      if (!res.writableEnded) controller.abort();
    };
    req.once('aborted', abortOnDisconnect);
    res.once('close', abortOnDisconnect);
    try {
      const body: ControlRequestFields | undefined = req.body == null ? undefined : Object(req.body);
      const action = isAction(body?.action) ? body.action : '';
      const agentTool = AGENT_TOOL_ONLY_ACTIONS.get(action);
      if (agentTool) {
        return res.status(403).json({ error: `${action} is available only to agents through the ${agentTool} tool` });
      }
      const requestInput = body?.input;
      const input = isControlInput(requestInput)
        ? requestInput
        : {};
      const hubCaller = await hubCallerOf(req);
      const blocked = hubCaller && squadArtifactRefusal(action, input);
      if (blocked) return res.status(blocked.status).json({ code: blocked.code, error: blocked.message });
      if (!hubCaller && SCHEDULER_ACTIONS.has(action) && parseWorkTarget(input.target)?.kind === 'node') {
        return res.status(403).json({ error: 'Only the agent scheduler tool can schedule on another machine.' });
      }
      const peerAction = TARGETED_AGENT_ACTIONS.has(action) || HOLDER_AGENT_ACTIONS.has(action);
      if (req.path.toLowerCase().replace(/\/$/, '') === NODE_AGENT_ROUTE) {
        if (!hubCaller || !peerAction) return res.status(403).json({ error: 'This route accepts paired hub agent actions only.' });
      } else if (hubCaller && peerAction) {
        return res.status(403).json({ error: 'Use the paired hub agent route for this action.' });
      }
      if (hubCaller && peerAction) {
        if (areRemoteMachinesBlocked()) return res.status(403).json({ code: 'enterprise_mode', error: REMOTE_MACHINES_BLOCKED_ERROR });
        const directory = asNonEmptyString(input.directory);
        if (input.target != null || body?.contextDirectory != null || (directory && (isUnderNodesRoot(directory) || isSpaceKey(directory)))) {
          return res.status(400).json({ code: 'no_transit', error: 'A paired hub can act only on this machine.' });
        }
      }
      const data = await controlService.execute(action, input, body?.contextDirectory, hubCaller ? { signal: controller.signal, hubCaller, hubStanding: () => hubStandingOf(req) } : { signal: controller.signal });
      return res.json(data);
    } catch (error) {
      const controlError = asControlError(error, 'OpenChamber control action failed');
      const failure: ControlErrorDetails & { error: string } = { error: controlError.message };
      if (controlError.code !== undefined) failure.code = controlError.code;
      if (controlError.partial === true) {
        failure.partial = true;
        failure.partialAction = controlError.partialAction;
        failure.sessionId = controlError.sessionId;
        failure.directory = controlError.directory;
      }
      return res.status(controlError.statusCode).json(failure);
    } finally {
      req.off('aborted', abortOnDisconnect);
      res.off('close', abortOnDisconnect);
    }
  });

  app.post('/api/openchamber/render/answer', express.json({ limit: '64kb' }), async (req, res) => {
    try {
      return res.json(await controlService.answerPage(req.body ?? {}));
    } catch (error) {
      const controlError = asControlError(error, 'Could not deliver the answer');
      return res.status(controlError.statusCode).json({ error: controlError.message });
    }
  });

  app.get('/api/openchamber/render/later', async (req, res) => {
    if (!laterPages) return res.status(503).json({ error: 'This server cannot keep pages open for a later answer' });
    try {
      await laterPages.load();
      const sessionId = asNonEmptyString(req.query.sessionId) ?? undefined;
      if (!sessionId && await hubCallerOf(req)) return res.status(400).json({ error: 'A hub must name the session whose pages it is reading.' });
      return res.json(laterPages.snapshot(sessionId));
    } catch (error) {
      const controlError = asControlError(error, 'Could not read the pages');
      return res.status(controlError.statusCode).json({ error: controlError.message });
    }
  });

  app.get('/api/openchamber/secret/fields', (req, res) => {
    if (isHubRequest(req)) return res.status(403).json({ error: 'Open this card in the session machine’s own window.' });
    try {
      return res.json(controlService.secretFields(req.query ?? {}));
    } catch (error) {
      const controlError = asControlError(error, 'Could not read the card');
      return res.status(controlError.statusCode).json({ error: controlError.message });
    }
  });

  app.post('/api/openchamber/secret/forget-saved', express.json({ limit: '4kb' }), async (req, res) => {
    if (isHubRequest(req)) return res.status(403).json({ error: 'Open this card in the session machine’s own window.' });
    try {
      return res.json(await controlService.forgetSavedSecret(req.body ?? {}));
    } catch (error) {
      const controlError = asControlError(error, 'Could not forget the secret');
      return res.status(controlError.statusCode).json({ error: controlError.message });
    }
  });

  app.get('/api/openchamber/secret/connection', (req, res) => res.json({ canSendValues: isSecureOrLocalConnection(req) }));

  app.post('/api/openchamber/secret/answer', express.json({ limit: '512kb' }), async (req, res) => {
    if (isHubRequest(req)) return res.status(403).json({ error: 'Open this card in the session machine’s own window.' });
    if (carriesSecretValue(req.body ?? {}) && !isSecureOrLocalConnection(req)) return res.status(403).json({ error: INSECURE_SECRET_ANSWER_ERROR, code: 'insecure_connection' });
    try {
      return res.json(await controlService.answerSecret(req.body ?? {}));
    } catch (error) {
      const controlError = asControlError(error, 'Could not save the secret');
      return res.status(controlError.statusCode).json({ error: controlError.message });
    }
  });
};
