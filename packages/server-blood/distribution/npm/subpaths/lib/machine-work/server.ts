import { parseAccountLink, type AccountKeysRuntime } from '@openchamber/account-core';
import { z } from 'zod';
import { IntakeError } from '../../machine-intake.js';
import { binding } from '../../native.js';
import { areRemoteMachineFilesBlocked, areRemoteMachinesBlocked, REMOTE_MACHINES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { failureCode, failureMessage } from '../nodes/errors.js';
import { machineKeyChanged, MachineFileSealError } from '../nodes/file-sealing.js';
import { NODE_SESSION_READ_TIMEOUT_MS } from '../nodes/host.js';
import { NODES_ROUTE } from '../nodes/http.js';
import { NODE_ID } from '../nodes/registry.js';
import { bindingsOf } from '../nodes/satellites.js';
import { identifyHubCaller } from '../nodes/wiring.js';
import { accountsEnabled } from '../openchamber-account/endpoint.js';
import { answerAccountsOff } from '../openchamber-account/off-switch.js';
import { moveDestinationSchema } from './intake.js';
import { createMoveCoordinator } from './move-coordinator.js';
import { answerMovePeer, createMoveParticipant, guardSessionMoves, MOVE_PEER_ROUTE } from './move-participant.js';
import { MOVE_WIRE_BYTES } from './move-security.js';
import { createMovedSessions, MoveJournalWriteError, moveSessionId } from './moved-sessions.js';
import { callNodeJson } from './node-call.js';
import { createProvisionJobs } from './provision-jobs.js';
import { createProjectSender, listCarryCandidates } from './send-project.js';
import type { Request, Response } from '../shared/http-contracts.js';
import type * as API from '../../../contracts/lib/machine-work/server.js';
export type { MachineWorkDependencies } from '../../../contracts/lib/machine-work/server.js';

type Live = ReturnType<NonNullable<API.MachineWorkDependencies['liveOfNode']>>;
const known = binding<(live: Live) => readonly string[] | null>('machineWork.capabilities');
const folder = z.string().min(1).max(4096);
const sending = z.object({
  directory: folder, files: z.array(z.string().min(1).max(1024)).max(500),
  target: z.discriminatedUnion('kind', [z.object({ kind: z.literal('existing'), directory: folder }), z.object({ kind: z.literal('clone') })]),
});
const moving = z.object({ projectDirectory: folder, push: z.boolean(), destination: moveDestinationSchema.optional() });
const query = z.string().optional().catch(undefined);
const origin = z.union([z.literal('local'), z.string().regex(NODE_ID)]).optional();
const refuse = (res: Response, status: number, code: string, error: string) => res.status(status).json({ error, code });
const invalid = (message: string) => new IntakeError('invalid_request', message, 400);
const noMachine = () => new IntakeError('node_not_found', 'There is no such machine', 404);
const refuseBlocked = (res: Response) => refuse(res, 403, 'enterprise_mode', REMOTE_MACHINES_BLOCKED_ERROR);
function sessionOf(req: Request) {
  const id = moveSessionId.safeParse(req.params.sessionId).data;
  if (!id) throw new IntakeError('invalid_session', 'Name a session', 400);
  return id;
}
async function invitationOf(keys: AccountKeysRuntime, accountId: string) {
  const current = () => keys.status().find(entry => entry.accountId === accountId);
  if (current()?.keys !== 'ready') return null;
  await keys.openInvitation(accountId);
  const link = current()?.invitation?.link;
  const invitation = link ? parseAccountLink(link) : null;
  return invitation?.type === 'join-account' && invitation.accountId === accountId ? invitation.code : null;
}

export const createMachineWork: typeof API.createMachineWork = ({
  requestNode, prepareMachineFileSeal, isKnownNode, knownNodes, liveOfNode, demandNodeStatus, rereadNodeProjects,
  validateDirectory, dataDir, sessions, accountKeys, accountEmail, logger = console,
}) => {
  const { getRelayIdentity, openMachineFilePayload } = sessions;
  const sender = createProjectSender({ requestNode, prepareMachineFileSeal });
  const journal = createMovedSessions(dataDir);
  const writes = guardSessionMoves(journal);
  const participant = createMoveParticipant(journal, {
    ...sessions,
    async assertIdle(id) {
      if (writes.hasWrite(id)) throw new IntakeError('session_busy', 'A change to this session is still in progress');
      await sessions.assertIdle(id);
    },
  });
  const nodeOf = async (id: string) => (await knownNodes()).find(node => node.id === id) ?? null;
  const mover = createMoveCoordinator({
    journal, requestNode, prepareMachineFileSeal, rereadNodeProjects, getRelayIdentity, openMachineFilePayload, logger,
    async targetCapabilities(id) {
      if (!liveOfNode) return null;
      const current = known(liveOfNode(id));
      if (current || !demandNodeStatus) return current;
      return (await demandNodeStatus(id, NODE_SESSION_READ_TIMEOUT_MS))?.capabilities ?? known(liveOfNode(id));
    },
    nodeServerId: async id => (await nodeOf(id))?.serverId ?? null,
    async local(wire) {
      const identity = await getRelayIdentity();
      return answerMovePeer(identity, identity.serverId, 'local', wire, participant);
    },
  });
  const provisioning = createProvisionJobs({
    callNode: id => (method, path, body) => callNodeJson(requestNode, id, method, path, body, { timeoutMs: path.endsWith('/sync/now') ? 600000 : 30000 }),
    async invitationFor(accountId) {
      const keys = accountKeys();
      return keys && invitationOf(keys, accountId);
    },
    ownAccountIds: () => accountKeys()?.status().map(entry => entry.accountId) ?? [],
    accountEmail, logger,
  });
  async function localFolder(value: string | undefined) {
    const path = value?.trim();
    const directory = path ? await validateDirectory(path) : null;
    if (!directory) throw new IntakeError('invalid_directory', 'Name a project folder on this computer', 400);
    return directory;
  }
  const forNode = (handler: (req: Request, res: Response, id: string) => Promise<void> | void) => async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (areRemoteMachinesBlocked()) return void refuseBlocked(res);
    const id = req.params.id ?? '';
    if (!NODE_ID.test(id) || !await isKnownNode(id)) return void refuse(res, 404, 'node_not_found', 'There is no such machine');
    try { await handler(req, res, id); } catch (error) {
      const refused = error instanceof IntakeError || error instanceof MachineFileSealError;
      if (!refused) logger.warn(`[machine-work] ${req.method} ${req.path} failed: ${failureMessage(error)}`);
      if (res.headersSent) return;
      if (refused) refuse(res, error.status, error.code, error.message);
      else refuse(res, 502, 'machine_work_failed', failureMessage(error));
    }
  };
  async function moveRoute(res: Response, run: () => Promise<void>) {
    res.setHeader('Cache-Control', 'no-store');
    if (areRemoteMachinesBlocked()) return refuseBlocked(res);
    try { await run(); } catch (error) {
      if (error instanceof IntakeError || error instanceof MachineFileSealError) return refuse(res, error.status, error.code, error.message);
      if (error instanceof MoveJournalWriteError) {
        return refuse(res, 503, 'move_journal_unavailable', 'Restart the computer whose move journal could not be saved');
      }
      return res.status(502).json({ error: 'The session move could not reach one of its computers', code: failureCode(error) });
    }
  }
  async function assertDirect(req: Request) {
    if (await identifyHubCaller(req)) throw new IntakeError('no_transit', 'Start a move from the window that sees both computers', 403);
  }
  async function placesOf(req: Request) {
    const from = origin.safeParse(req.query.source);
    if (!from.success) throw invalid('Name the source computer');
    const nodes = await knownNodes();
    async function place(value = 'local') {
      if (value === 'local') return { id: null, name: (await sessions.machine()).label };
      const node = nodes.find(item => item.id === value);
      if (!node) throw noMachine();
      return { id: node.id, name: node.name };
    }
    const [source, target] = await Promise.all([place(from.data), place(req.params.id)]);
    if (source.id === target.id) throw invalid('Choose a different machine');
    return { source, target };
  }
  return {
    guardMovedSessions: writes.guard,
    close() {
      mover.close();
      writes.close();
      provisioning.close();
    },
    registerRoutes(app, express) {
      const route = `${NODES_ROUTE}/:id`;
      const session = `${route}/sessions/:sessionId/move`;
      app.get(session, (req, res) => moveRoute(res, async () => {
        await assertDirect(req);
        const { source, target } = await placesOf(req);
        res.json(await mover.plan(source, target, sessionOf(req)));
      }));
      app.post(session, express.json({ limit: '8kb' }), (req, res) => moveRoute(res, async () => {
        await assertDirect(req);
        const input = moving.safeParse(req.body).data;
        if (!input) throw invalid('Name the project folder there');
        const { source, target } = await placesOf(req);
        res.json(await mover.move(source, target, sessionOf(req), input.projectDirectory, input.push, input.destination));
      }));
      const noHub = 'Only a connected hub can move sessions';
      app.post(MOVE_PEER_ROUTE, async (req, res, next) => {
        if (areRemoteMachinesBlocked()) return refuseBlocked(res);
        if (!await identifyHubCaller(req)) return refuse(res, 403, 'hub_internal_only', noHub);
        next();
      }, express.json({ limit: MOVE_WIRE_BYTES }), (req, res) => moveRoute(res, async () => {
        const caller = await identifyHubCaller(req);
        if (!caller) throw new IntakeError('hub_internal_only', noHub, 403);
        const wire = z.json().safeParse(req.body);
        if (!wire.success) throw invalid('The session move step is invalid');
        res.json(await answerMovePeer(await getRelayIdentity(), caller.hub, caller.hub, wire.data, participant));
      }));
      app.get(`${NODES_ROUTE}/session-moves/:sessionId`, async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        const id = moveSessionId.safeParse(req.params.sessionId).data;
        const redirect = id ? journal.get(id) : null;
        const lost = redirect && (areRemoteMachinesBlocked() || redirect.nodeId !== null && !await isKnownNode(redirect.nodeId));
        return res.json({ redirect: lost ? { ...redirect, key: null } : redirect });
      });
      app.get(`${NODES_ROUTE}/carry-candidates`, async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        if (areRemoteMachinesBlocked()) return refuseBlocked(res);
        try { return res.json(await listCarryCandidates(await localFolder(query.parse(req.query.directory)))); } catch (error) {
          if (error instanceof IntakeError) return refuse(res, error.status, error.code, error.message);
          return refuse(res, 500, 'machine_work_failed', failureMessage(error));
        }
      });
      app.get(`${route}/projects/match`, forNode(async (req, res, id) => {
        const record = await nodeOf(id);
        const match = await sender.match(id, await localFolder(query.parse(req.query.directory))).catch(error => {
          throw record && failureCode(error) === 'server_mismatch' ? machineKeyChanged(record.name) : error;
        });
        const kept = record !== null && bindingsOf(record).some(item => item.identity === match.identity && !item.removing);
        const reason = areRemoteMachineFilesBlocked() ? 'insecure_route'
          : await prepareMachineFileSeal(id).then(() => 'secure', error => failureCode(error) ?? 'unavailable');
        const fileSealError = reason === 'secure' || reason === 'insecure_route' ? undefined
          : reason === 'machine_key_changed' ? reason : 'unavailable';
        res.json({ ...match, kept, routeIsSecure: reason === 'secure', fileSealError });
      }));
      app.post(`${route}/projects/send`, express.json({ limit: '64kb' }), forNode(async (req, res, id) => {
        const input = sending.safeParse(req.body).data;
        if (!input) throw invalid('Name the project, the files and where it goes');
        const { files, target } = input;
        const machine = (await nodeOf(id))?.name ?? id;
        res.json(await sender.send(id, { directory: await localFolder(input.directory), files, target, machine }));
      }));
      const account = `${route}/account`;
      if (!accountsEnabled()) return answerAccountsOff(app, account);
      app.get(account, forNode((_req, res, id) => { res.json({ job: provisioning.get(id) }); }));
      app.post(account, forNode((_req, res, id) => { res.json({ job: provisioning.start(id) }); }));
      app.post(`${account}/match-seen`, forNode((_req, res, id) => { res.json({ job: provisioning.matchSeen(id) }); }));
      app.delete(account, forNode((_req, res, id) => { res.json({ job: provisioning.cancel(id) }); }));
    },
  };
};
