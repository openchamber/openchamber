import { z } from 'zod';
import { IntakeError } from '../../machine-intake.js';
import { binding } from '../../native.js';
import { areRemoteMachineFilesBlocked, areRemoteMachinesBlocked, REMOTE_MACHINES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { NODE_SECRET_ANSWER_CAPABILITY } from '../node-self/status.js';
import { MachineFileSealError } from '../nodes/file-sealing.js';
import { NODES_ROUTE } from '../nodes/http.js';
import { NODE_ID } from '../nodes/registry.js';
import { asControlError } from '../openchamber-control/error.js';
import { carriesSecretValue } from '../openchamber-control/secret-request.js';
import { isSecureOrLocalConnection } from '../security/client-address.js';
import { answerError, callNodeJson } from './node-call.js';
import type { Request, Response } from '../shared/http-contracts.js';
import type { NodeJsonAnswer } from '../../../contracts/lib/machine-work/node-call.js';
import type * as API from '../../../contracts/lib/machine-work/secret-answer.js';

type Live = ReturnType<Parameters<typeof API.registerHubSecretRoutes>[2]['liveOf']>;
type Handler = (req: Request, res: Response) => Promise<Response | undefined>;
const known = binding<(live: Live) => readonly string[] | null>('machineWork.capabilities');
export const MACHINE_SECRET_ROUTE = '/api/openchamber/node/secret';
export const SECRETS_BLOCKED_ERROR = 'The administrator keeps secrets on the computer they are typed on. Answer this card in the OpenChamber window on the machine running this session.';
export const INSECURE_CONNECTION_ERROR = 'This window reaches the hub over plain HTTP from another computer. Open the hub over HTTPS or on the hub computer itself, or answer this card on the machine running this session.';
export const secretAnswerPurpose: typeof API.secretAnswerPurpose = (session, call) => `secret-answer:${session}:${call}`;

const name = z.string().min(1).max(256);
const card = z.object({ sessionId: name.regex(/^[^:]+$/), callId: name });
const answered = card.catchall(z.json());
const sealedAnswer = card.extend({ sealed: z.string().min(1) }).strict();
const forgotten = card.extend({ env: name }).strict();
const opened = z.record(z.string(), z.json());
const coded = z.object({ code: z.string() });
const passed = new Set([400, 403, 404, 409, 413]);
const refuse = (res: Response, status: number, code: string, error: string) => res.status(status).json({ error, code });
const unnamed = (res: Response, error = 'Name the session and the call') => refuse(res, 400, 'invalid_request', error);
function relay(res: Response, answer: NodeJsonAnswer) {
  const { status, body } = answer;
  if (status >= 200 && status < 300) return res.json(body);
  return refuse(res, passed.has(status) ? status : 502, coded.safeParse(body).data?.code ?? 'machine_refused', answerError(answer));
}

export const registerHubSecretRoutes: typeof API.registerHubSecretRoutes = (app, express, {
  requestNode, prepareMachineFileSeal, knownNodes, liveOf, demandStatus, hubOf, logger = console,
}) => {
  async function capabilitiesOf(node: string) {
    const current = known(liveOf(node));
    if (current) return current;
    const status = await demandStatus(node, 8000);
    return status?.capabilities ?? (liveOf(node).reach === 'needs_update' ? [] : null);
  }
  const forMachine = (handler: (req: Request, res: Response, node: string) => Promise<Response>): Handler => async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (areRemoteMachinesBlocked()) return refuse(res, 403, 'enterprise_mode', REMOTE_MACHINES_BLOCKED_ERROR);
    const id = req.params.id ?? '';
    const machine = NODE_ID.test(id) ? (await knownNodes()).find(node => node.id === id) : undefined;
    if (!machine) return refuse(res, 404, 'node_not_found', 'There is no such machine');
    if (await hubOf(req)) return refuse(res, 403, 'no_transit', 'Answer this card from a window that sees the machine');
    if (carriesSecretValue(req.body ?? {}) && !isSecureOrLocalConnection(req)) return refuse(res, 403, 'insecure_connection', INSECURE_CONNECTION_ERROR);
    if (areRemoteMachineFilesBlocked()) return refuse(res, 403, 'enterprise_mode', SECRETS_BLOCKED_ERROR);
    const unreachable = () => refuse(res, 502, 'machine_unreachable', `Could not reach ${machine.name}`);
    const capabilities = await capabilitiesOf(id);
    if (!capabilities) return unreachable();
    if (!capabilities.includes(NODE_SECRET_ANSWER_CAPABILITY)) {
      return refuse(res, 409, 'needs_update', `Update OpenChamber on ${machine.name} to answer this card from here`);
    }
    try { return await handler(req, res, id); } catch (error) {
      if (res.headersSent) return undefined;
      if (error instanceof IntakeError || error instanceof MachineFileSealError) return refuse(res, error.status, error.code, error.message);
      logger.warn(`[secret-answer] ${req.method} ${req.path} failed: ${error instanceof Error ? error.message : String(error)}`);
      return unreachable();
    }
  };
  const route = `${NODES_ROUTE}/:id/secret`;
  app.get(`${route}/fields`, forMachine(async (req, res, node) => {
    const input = card.safeParse(req.query).data;
    if (!input) return unnamed(res);
    return relay(res, await callNodeJson(requestNode, node, 'GET', `${MACHINE_SECRET_ROUTE}/fields?${new URLSearchParams(input)}`));
  }));
  app.post(`${route}/answer`, express.json({ limit: '512kb' }), forMachine(async (req, res, node) => {
    const input = answered.safeParse(req.body).data;
    if (!input) return unnamed(res);
    const { sessionId, callId, ...values } = input;
    const seal = await prepareMachineFileSeal(node);
    const { sealed } = await seal(values, secretAnswerPurpose(sessionId, callId));
    return relay(res, await callNodeJson(requestNode, node, 'POST', `${MACHINE_SECRET_ROUTE}/answer`, { sessionId, callId, sealed }));
  }));
  app.post(`${route}/forget-saved`, express.json({ limit: '4kb' }), forMachine(async (req, res, node) => {
    const input = forgotten.safeParse(req.body).data;
    if (!input) return unnamed(res, 'Name the session, the call and the saved secret');
    return relay(res, await callNodeJson(requestNode, node, 'POST', `${MACHINE_SECRET_ROUTE}/forget-saved`, input));
  }));
};

export const registerMachineSecretRoutes: typeof API.registerMachineSecretRoutes = (app, express, { secrets, hubOf, openSealed }) => {
  const fromHub = (handler: (req: Request, res: Response) => Promise<Response>): Handler => async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!await hubOf(req)) return refuse(res, 403, 'hub_only', 'Only a hub that added this computer as a machine may answer its cards here');
    if (areRemoteMachineFilesBlocked()) return refuse(res, 403, 'enterprise_mode', SECRETS_BLOCKED_ERROR);
    try { return await handler(req, res); } catch (error) {
      const { statusCode, message } = asControlError(error, 'Could not answer the card');
      return res.status(statusCode).json({ error: message });
    }
  };
  app.get(`${MACHINE_SECRET_ROUTE}/fields`, fromHub(async (req, res) => {
    const input = card.safeParse(req.query).data;
    if (!input) return unnamed(res);
    try { return res.json({ card: secrets.secretFields(input) }); } catch (error) {
      const { statusCode, message } = asControlError(error, '');
      if (statusCode !== 404) throw error;
      return secrets.isSecretWaiting(input) ? res.json({ card: null }) : refuse(res, 404, 'not_waiting', message);
    }
  }));
  app.post(`${MACHINE_SECRET_ROUTE}/answer`, express.json({ limit: '1mb' }), fromHub(async (req, res) => {
    const input = sealedAnswer.safeParse(req.body).data;
    if (!input) return unnamed(res, 'Name the session and the call, with the sealed answer');
    const { sessionId, callId, sealed } = input;
    const values = opened.safeParse(await openSealed(sealed, secretAnswerPurpose(sessionId, callId)).catch(() => null)).data;
    if (!values) return refuse(res, 400, 'invalid_sealed_answer', 'The sealed answer is not for this card');
    return res.json(await secrets.answerSecret({ ...values, sessionId, callId }));
  }));
  app.post(`${MACHINE_SECRET_ROUTE}/forget-saved`, express.json({ limit: '4kb' }), fromHub(async (req, res) => {
    const input = forgotten.safeParse(req.body).data;
    if (!input) return unnamed(res, 'Name the session, the call and the saved secret');
    return res.json(await secrets.forgetSavedSecret(input));
  }));
};
