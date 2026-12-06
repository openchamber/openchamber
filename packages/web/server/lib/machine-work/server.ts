import { accountsEnabled } from '../openchamber-account/endpoint.js';
import { answerAccountsOff } from '../openchamber-account/off-switch.js';
import { parseAccountLink, type AccountKeysRuntime } from '@openchamber/account-core';

import { areRemoteMachineFilesBlocked, areRemoteMachinesBlocked, REMOTE_MACHINES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { failureCode } from '../nodes/errors.js';
import { machineKeyChanged, MachineFileSealError, type PrepareMachineFileSeal } from '../nodes/file-sealing.js';
import { NODES_ROUTE } from '../nodes/http.js';
import { NODE_ID } from '../nodes/registry.js';
import { identifyHubCaller } from '../nodes/wiring.js';
import { bindingsOf } from '../nodes/satellites.js';
import { hasRelayProvenance } from '../relay/provenance.js';
import { isLoopbackBindHost } from '../security/bind-host.js';
import type { Application, ExpressFactory, Request, Response } from '../shared/http-contracts.js';
import { z } from 'zod';

import type { NodeRecord } from '../nodes/registry.js';
import { IntakeError } from './intake.js';
import { callNodeJson, type RequestNode } from './node-call.js';
import { createProvisionJobs } from './provision-jobs.js';
import { createProjectSender, listCarryCandidates } from './send-project.js';
import { createMoveCoordinator } from './move-coordinator.js';
import { createMoveParticipant, guardSessionMoves, MOVE_PEER_ROUTE, movePeerSchema, type MoveSessionAccess } from './move-participant.js';
import { createMovedSessions, moveSessionId } from './moved-sessions.js';

export interface MachineWorkDependencies {
  requestNode: RequestNode;
  prepareMachineFileSeal: PrepareMachineFileSeal;
  isKnownNode: (nodeId: string) => Promise<boolean>;
  knownNodes: () => Promise<NodeRecord[]>;
  routeIsSecure: (node: NodeRecord) => boolean;
  validateDirectory: (directory: string) => Promise<string | null>;
  dataDir: string;
  sessions: MoveSessionAccess;
  accountKeys: () => AccountKeysRuntime | null;
  accountEmail: () => string | null;
  logger?: Pick<Console, 'warn' | 'info'>;
}

const sendSchema = z.object({
  directory: z.string().min(1).max(4096),
  files: z.array(z.string().min(1).max(1024)).max(500),
  target: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('existing'), directory: z.string().min(1).max(4096) }),
    z.object({ kind: z.literal('clone') }),
  ]),
});

const moveSchema = z.object({ projectDirectory: z.string().min(1).max(4096), push: z.boolean() });
const queryTextSchema = z.string().optional().catch(undefined);
const moveSourceSchema = z.union([z.literal('local'), z.string().regex(NODE_ID)]).optional();
const sessionIdOf = (value: string | undefined) => {
  const id = moveSessionId.safeParse(value).data;
  if (!id) throw new IntakeError('invalid_session', 'Name a session', 400);
  return id;
};

const invitationOf = async (keys: AccountKeysRuntime, accountId: string) => {
  const entry = keys.status().find((candidate) => candidate.accountId === accountId);
  if (!entry || entry.keys !== 'ready') return null;
  await keys.openInvitation(accountId);
  const link = keys.status().find((candidate) => candidate.accountId === accountId)?.invitation?.link;
  const parsed = link ? parseAccountLink(link) : null;
  return parsed?.type === 'join-account' && parsed.accountId === accountId ? parsed.code : null;
};

export function createMachineWork({ requestNode, prepareMachineFileSeal, isKnownNode, knownNodes, routeIsSecure, validateDirectory, dataDir, sessions, accountKeys, accountEmail, logger = console }: MachineWorkDependencies) {
  const projects = createProjectSender({ requestNode, prepareMachineFileSeal });
  const journal = createMovedSessions(dataDir);
  const writes = guardSessionMoves(journal);
  const participant = createMoveParticipant(journal, {
    ...sessions,
    assertIdle: async (id) => {
      if (writes.hasWrite(id)) throw new IntakeError('session_busy', 'A change to this session is still in progress');
      await sessions.assertIdle(id);
    },
  });
  const mover = createMoveCoordinator({ journal, local: (input) => participant('local', input), requestNode, prepareMachineFileSeal, logger });
  const provisioning = createProvisionJobs({
    callNode: (nodeId) => async (method, path, body) => callNodeJson(requestNode, nodeId, method, path, body, { timeoutMs: path.endsWith('/sync/now') ? 10 * 60_000 : 30_000 }),
    invitationFor: async (accountId) => {
      const keys = accountKeys();
      return keys ? invitationOf(keys, accountId) : null;
    },
    ownAccountIds: () => accountKeys()?.status().map((entry) => entry.accountId) ?? [],
    accountEmail,
    logger,
  });

  const withNode = (handler: (req: Request, res: Response, nodeId: string) => Promise<void> | void) => async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (areRemoteMachinesBlocked()) {
      res.status(403).json({ error: REMOTE_MACHINES_BLOCKED_ERROR, code: 'enterprise_mode' });
      return;
    }
    const requested = req.params.id;
    const nodeId = requested !== undefined && NODE_ID.test(requested) ? requested : null;
    if (!nodeId || !await isKnownNode(nodeId)) {
      res.status(404).json({ error: 'There is no such machine', code: 'node_not_found' });
      return;
    }
    try {
      await handler(req, res, nodeId);
    } catch (error) {
      if (error instanceof IntakeError) {
        if (!res.headersSent) res.status(error.status).json({ error: error.message, code: error.code });
        return;
      }
      if (error instanceof MachineFileSealError) {
        if (!res.headersSent) res.status(error.status).json({ error: error.message, code: error.code });
        return;
      }
      logger.warn(`[machine-work] ${req.method} ${req.path} failed: ${error instanceof Error ? error.message : error}`);
      if (!res.headersSent) res.status(502).json({ error: error instanceof Error ? error.message : String(error), code: 'machine_work_failed' });
    }
  };

  const localDirectory = async (value: string | undefined) => {
    const directory = value?.trim() ? await validateDirectory(value.trim()) : null;
    if (!directory) throw new IntakeError('invalid_directory', 'Name a project folder on this computer', 400);
    return directory;
  };

  const registerRoutes = (app: Application, express: ExpressFactory) => {
    const moveContext = async (res: Response, run: () => Promise<void>) => {
      res.setHeader('Cache-Control', 'no-store');
      if (areRemoteMachinesBlocked()) return res.status(403).json({ error: REMOTE_MACHINES_BLOCKED_ERROR, code: 'enterprise_mode' });
      try { await run(); } catch (error) {
        if (error instanceof IntakeError || error instanceof MachineFileSealError) return res.status(error.status).json({ error: error.message, code: error.code });
        return res.status(502).json({ error: 'The session move could not reach one of its computers', code: failureCode(error) });
      }
    };
    const places = async (sourceName: string | undefined, targetName: string | undefined) => {
      const nodes = await knownNodes();
      const place = async (value: string | undefined) => {
        if (value === 'local' || value === undefined) return { id: null, name: (await sessions.machine()).label, secure: true };
        const node = nodes.find((entry) => entry.id === value);
        if (!node) throw new IntakeError('node_not_found', 'There is no such machine', 404);
        return { id: node.id, name: node.name, secure: routeIsSecure(node) };
      };
      const [source, target] = await Promise.all([place(sourceName), place(targetName)]);
      if (source.id === target.id) throw new IntakeError('invalid_request', 'Choose a different machine', 400);
      return { source, target };
    };
    const movePlaces = (req: Request) => {
      const source = moveSourceSchema.safeParse(req.query.source);
      if (!source.success) throw new IntakeError('invalid_request', 'Name the source computer', 400);
      return places(source.data, req.params.id);
    };
    const moveRoute = `${NODES_ROUTE}/:id/sessions/:sessionId/move`;
    app.get(moveRoute, (req, res) => moveContext(res, async () => {
      if (await identifyHubCaller(req)) throw new IntakeError('no_transit', 'Start a move from the window that sees both computers', 403);
      const { source, target } = await movePlaces(req);
      res.json(await mover.plan(source, target, sessionIdOf(req.params.sessionId)));
    }));
    app.post(moveRoute, express.json({ limit: '8kb' }), (req, res) => moveContext(res, async () => {
      if (await identifyHubCaller(req)) throw new IntakeError('no_transit', 'Start a move from the window that sees both computers', 403);
      const parsed = moveSchema.safeParse(req.body);
      if (!parsed.success) throw new IntakeError('invalid_request', 'Name the project folder there', 400);
      const { source, target } = await movePlaces(req);
      res.json(await mover.move(source, target, sessionIdOf(req.params.sessionId), parsed.data.projectDirectory, parsed.data.push));
    }));
    app.post(MOVE_PEER_ROUTE, async (req, res, next) => {
      if (areRemoteMachinesBlocked()) return res.status(403).json({ error: REMOTE_MACHINES_BLOCKED_ERROR, code: 'enterprise_mode' });
      if (!await identifyHubCaller(req)) return res.status(403).json({ error: 'Only a connected hub can move sessions', code: 'hub_internal_only' });
      next();
    }, express.json({ limit: '50mb' }), (req, res) => moveContext(res, async () => {
      const caller = await identifyHubCaller(req);
      if (!caller) throw new IntakeError('hub_internal_only', 'Only a connected hub can move sessions', 403);
      const parsed = movePeerSchema.safeParse(req.body);
      if (!parsed.success) throw new IntakeError('invalid_request', 'The session move step is invalid', 400);
      const input = parsed.data;
      const privateRoute = req.secure || hasRelayProvenance(req) || isLoopbackBindHost(req.socket.remoteAddress ?? '');
      if (input.action === 'prepare' && input.checkout.untracked.length > 0 && !privateRoute) {
        throw new IntakeError('insecure_route', 'New files need a private route. Connect over HTTPS, SSH or the relay.');
      }
      res.json(await participant(caller.hub, input.action === 'capture' && !privateRoute ? { ...input, filesAllowed: false } : input));
    }));
    app.get(`${NODES_ROUTE}/session-moves/:sessionId`, async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = moveSessionId.safeParse(req.params.sessionId).data;
      const redirect = id ? journal.get(id) : null;
      if (redirect && (areRemoteMachinesBlocked() || redirect.nodeId !== null && !await isKnownNode(redirect.nodeId))) {
        return res.json({ redirect: { ...redirect, key: null } });
      }
      return res.json({ redirect });
    });

    app.get(`${NODES_ROUTE}/carry-candidates`, async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      if (areRemoteMachinesBlocked()) return res.status(403).json({ error: REMOTE_MACHINES_BLOCKED_ERROR, code: 'enterprise_mode' });
      try {
        return res.json(await listCarryCandidates(await localDirectory(queryTextSchema.parse(req.query.directory))));
      } catch (error) {
        if (error instanceof IntakeError) return res.status(error.status).json({ error: error.message, code: error.code });
        return res.status(500).json({ error: error instanceof Error ? error.message : String(error), code: 'machine_work_failed' });
      }
    });
    app.get(`${NODES_ROUTE}/:id/projects/match`, withNode(async (req, res, nodeId) => {
      const record = (await knownNodes()).find((node) => node.id === nodeId) ?? null;
      const match = await projects.match(nodeId, await localDirectory(queryTextSchema.parse(req.query.directory))).catch((error) => {
        if (record && failureCode(error) === 'server_mismatch') throw machineKeyChanged(record.name);
        throw error;
      });
      const kept = record !== null && bindingsOf(record).some((binding) => binding.identity === match.identity && !binding.removing);
      let fileSealError: 'machine_key_changed' | 'unavailable' | undefined;
      const routeIsSecure = !areRemoteMachineFilesBlocked() && await prepareMachineFileSeal(nodeId).then(() => true, (error) => {
        const code = failureCode(error);
        if (code !== 'insecure_route') fileSealError = code === 'machine_key_changed' ? code : 'unavailable';
        return false;
      });
      res.json({ ...match, kept, routeIsSecure, fileSealError });
    }));
    app.post(`${NODES_ROUTE}/:id/projects/send`, express.json({ limit: '64kb' }), withNode(async (req, res, nodeId) => {
      const parsed = sendSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Name the project, the files and where it goes', code: 'invalid_request' });
        return;
      }
      const record = (await knownNodes()).find((node) => node.id === nodeId) ?? null;
      res.json(await projects.send(nodeId, {
        directory: await localDirectory(parsed.data.directory),
        files: parsed.data.files,
        target: parsed.data.target,
        machine: record?.name ?? nodeId,
      }));
    }));
    if (!accountsEnabled()) {
      answerAccountsOff(app, `${NODES_ROUTE}/:id/account`);
      return;
    }
    app.get(`${NODES_ROUTE}/:id/account`, withNode((_req, res, nodeId) => { res.json({ job: provisioning.get(nodeId) }); }));
    app.post(`${NODES_ROUTE}/:id/account`, withNode((_req, res, nodeId) => { res.json({ job: provisioning.start(nodeId) }); }));
    app.post(`${NODES_ROUTE}/:id/account/match-seen`, withNode((_req, res, nodeId) => { res.json({ job: provisioning.matchSeen(nodeId) }); }));
    app.delete(`${NODES_ROUTE}/:id/account`, withNode((_req, res, nodeId) => { res.json({ job: provisioning.cancel(nodeId) }); }));
  };

  return {
    registerRoutes,
    guardMovedSessions: writes.guard,
    close: () => { mover.close(); writes.close(); provisioning.close(); },
  };
}
