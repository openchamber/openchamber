import crypto from 'node:crypto';
import path from 'node:path';

import { z } from 'zod';

import { areRemoteMachineFilesBlocked } from '../enterprise-mode.js';
import { runGitCommand } from '../git/service.js';
import { isUnderNodesRoot, isSpaceKey } from '../nodes/paths.js';
import type { RequestHandler } from '../shared/http-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import { requestedDirectories } from '../upstreams/forwarder.js';
import { IntakeError, moveFilesSchema, prepareCheckout, prepareSchema } from './intake.js';
import { checkoutStateSchema, exportAnswerSchema, exportedSchema, readCheckoutState } from './move-session.js';
import { movedSchema, moveOperationId, moveSessionId, type MovedSessions } from './moved-sessions.js';
import { originOf } from './send-project.js';

export const MOVE_PEER_ROUTE = '/api/openchamber/node/session-move';
export const MOVE_FILES_PURPOSE = 'session-move-checkout';
const session = { sessionId: moveSessionId };
const transaction = { ...session, operation: moveOperationId };
export const moveProjectsSchema = z.array(z.object({ directory: z.string(), name: z.string(), identity: z.string() }));
export const movePlanSourceSchema = z.object({
  identity: z.string(), branch: z.string().nullable(), commit: z.string(), onRemote: z.boolean(),
  uncommitted: z.boolean(), newFiles: z.array(z.string()),
});
export const moveSnapshotSchema = z.object({
  exported: exportedSchema, state: checkoutStateSchema, identity: z.string(), relative: z.string(), digest: z.string(),
  origin: z.object({ serverId: z.string().nullable(), label: z.string() }),
});
export const movePeerSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('plan'), ...session }),
  z.object({ action: z.literal('projects'), identity: z.string() }),
  z.object({ action: z.literal('capture'), ...transaction, push: z.boolean(), filesAllowed: z.boolean() }),
  z.object({ action: z.literal('prepare'), identity: z.string(), checkout: prepareSchema, sealed: z.string().optional() }),
  z.object({ action: z.literal('stage'), ...transaction, payload: z.object({ info: z.record(z.string(), z.json()), messages: z.array(z.json()), location: z.object({ directory: z.string() }) }) }),
  z.object({ action: z.literal('validate'), ...transaction, digest: z.string() }),
  z.object({ action: z.literal('delete-source'), ...transaction, destination: movedSchema }),
  z.object({ action: z.enum(['release-source', 'discard-target', 'publish-target']), ...transaction }),
]);
export type MovePeerRequest = z.infer<typeof movePeerSchema>;

export interface MoveSessionAccess {
  openCode: (method: string, route: string, body?: JsonValue) => Promise<{ status: number; body: JsonValue }>;
  assertIdle: (sessionId: string) => Promise<void>;
  machine: () => Promise<{ serverId: string | null; label: string }>;
  readProjects: () => Promise<{ path: string }[]>;
  openMachineFilePayload: (sealed: string, purpose: string) => Promise<JsonValue>;
}

const SESSION_WRITE = /^\/api\/(?:experimental\/)?(?:openchamber\/sessions|session|message-queue\/sessions|auto-review\/sessions|goals\/objective)\/([^/]+)(?:\/|$)/i;
const RAW_SESSION_WRITE = /^\/api\/(?:experimental\/)?session\/([^/]+)\/(?:prompt|synthetic|command|compact|skill|move|shell)\/?$/;
let moveJournal: MovedSessions | null = null;

const sessionWriteId = (pathname: string, route: RegExp) => {
  const raw = route.exec(pathname)?.[1];
  if (!raw) return null;
  try { return decodeURIComponent(raw); } catch { return null; }
};

const blockedWrite = (journal: MovedSessions, id: string) => {
  const moved = journal.getLocal(id);
  if (moved) return new IntakeError('session_moved', `This session moved to ${moved.machine}`);
  if (journal.isMoving(id)) return new IntakeError('session_moving', 'This session is moving right now');
  return null;
};

export function assertSessionMoveWriteAllowed(pathname: string, method?: string) {
  if (!moveJournal || method === 'GET' || method === 'HEAD' || method === 'OPTIONS' || pathname.endsWith('/view')) return;
  const id = sessionWriteId(pathname, method === undefined ? RAW_SESSION_WRITE : SESSION_WRITE);
  const refusal = id && blockedWrite(moveJournal, id);
  if (refusal) throw refusal;
}

export const guardMoveWriteUrl = <Result,>(url: (pathname: string, prefix?: string | null) => Result) => (pathname: string, prefix?: string | null) => {
  assertSessionMoveWriteAllowed(pathname);
  return url(pathname, prefix);
};

export function guardSessionMoves(journal: MovedSessions) {
  moveJournal = journal;
  const writes = new Map<string, number>();
  const guard: RequestHandler = (req, res, next) => {
    if (req.method === 'HEAD' || req.method === 'GET' || req.method === 'OPTIONS' || req.path.endsWith('/view')) return next();
    const id = sessionWriteId(req.path, SESSION_WRITE);
    if (!id) return next();
    const directories = requestedDirectories(req, new URL(req.originalUrl, 'http://localhost'));
    if (directories.some((directory) => isUnderNodesRoot(directory) || isSpaceKey(directory))) return next();
    const refusal = blockedWrite(journal, id);
    if (refusal) return res.status(refusal.status).json({ error: refusal.message, code: refusal.code });
    writes.set(id, (writes.get(id) ?? 0) + 1);
    res.once('close', () => {
      const count = writes.get(id) ?? 0;
      if (count <= 1) writes.delete(id);
      else writes.set(id, count - 1);
    });
    return next();
  };
  return {
    guard,
    hasWrite: (id: string) => writes.has(id),
    close: () => { if (moveJournal === journal) moveJournal = null; },
  };
}

const digestOf = (data: z.infer<typeof exportedSchema>) => crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');
const withData = <T>(schema: z.ZodType<T>) => z.object({ data: schema });
const receiptOf = withData(z.object({
  id: moveSessionId,
  metadata: z.object({ openchamber: z.object({ movedFrom: z.object({ operation: moveOperationId }) }) }),
}));
const sessionPath = (id: string) => `/api/session/${encodeURIComponent(id)}`;
const busy = () => new IntakeError('session_busy', 'The session is working; move it once its turn ends', 409);
const conflict = () => new IntakeError('session_moving', 'This session is already part of a move', 409);
const noFiles = () => new IntakeError('insecure_route', 'New files need a private route. Connect over HTTPS, SSH or the relay.', 409);
const checkFilePolicy = () => {
  if (areRemoteMachineFilesBlocked()) throw new IntakeError('enterprise_mode', 'Policy keeps new project files on this computer', 403);
};

export function createMoveParticipant(journal: MovedSessions, { openCode, assertIdle, machine, readProjects, openMachineFilePayload }: MoveSessionAccess) {
  const operations = new Map<string, Promise<unknown>>();

  const exclusive = <T,>(sessionId: string, run: () => Promise<T>) => {
    const work = (operations.get(sessionId) ?? Promise.resolve()).catch(() => undefined).then(run);
    operations.set(sessionId, work);
    return work.finally(() => { if (operations.get(sessionId) === work) operations.delete(sessionId); });
  };

  const load = async (sessionId: string) => {
    const answer = await openCode('GET', `/api/experimental/session/${encodeURIComponent(sessionId)}/export`);
    const parsed = exportAnswerSchema.safeParse(answer.body).data?.data;
    if (!parsed || parsed.info.id !== sessionId || answer.status !== 200) throw new IntakeError('export_failed', 'The session could not be read whole', 409);
    if (parsed.info.parentID) throw new IntakeError('child_session', 'This session belongs to another session', 409);
    if (!parsed.info.location?.directory) throw new IntakeError('no_directory', 'The session has no folder', 409);
    return { exported: parsed, directory: parsed.info.location.directory };
  };

  const assertNoChildren = async (sessionId: string) => {
    const children = await openCode('GET', `/api/session?parentID=${encodeURIComponent(sessionId)}&limit=1`);
    const parsed = withData(z.array(z.unknown())).safeParse(children.body);
    if (children.status !== 200 || !parsed.success) throw new IntakeError('export_failed', 'The session tree could not be read', 409);
    if (parsed.data.data.length > 0) throw new IntakeError('child_session', 'This session has child sessions that cannot move with it', 409);
  };

  const getSource = async (sessionId: string) => {
    if (journal.getLocal(sessionId)) throw new IntakeError('session_moved', 'This session already moved');
    await assertIdle(sessionId);
    const loaded = await load(sessionId);
    await assertNoChildren(sessionId);
    const state = await readCheckoutState(loaded.directory);
    const origin = await originOf(state.projectRoot);
    if (!origin) throw new IntakeError('no_remote', 'The project has no remote the machine could fetch from', 400);
    return { ...loaded, state, identity: origin.identity };
  };

  const projects = async (identity: string) => (await Promise.all((await readProjects()).map(async ({ path: directory }) => {
    const origin = await originOf(directory).catch((error) => {
      if (error instanceof IntakeError && error.code === 'not_a_repository') return null;
      throw error;
    });
    return origin?.identity === identity ? { directory, name: path.basename(directory), identity } : null;
  }))).flatMap((project) => project ? [project] : []);

  const receipt = async (sessionId: string, operation: string) => {
    const answer = await openCode('GET', sessionPath(sessionId));
    if (answer.status === 404) return 'missing';
    if (answer.status !== 200) throw new IntakeError('machine_refused', 'The destination session could not be read', 502);
    const data = receiptOf.safeParse(answer.body).data?.data;
    return data?.id === sessionId && data.metadata.openchamber.movedFrom.operation === operation ? 'ours' : 'other';
  };

  const remove = async (sessionId: string) => {
    const answer = await openCode('DELETE', sessionPath(sessionId));
    if (answer.status !== 204 && answer.status !== 404) throw new IntakeError('machine_refused', 'The session could not be removed', 502);
  };

  return async (owner: string, input: MovePeerRequest): Promise<JsonValue> => {
    if (input.action === 'projects') return projects(input.identity);
    if (input.action === 'prepare') {
      let checkout = input.checkout;
      if (input.sealed !== undefined) {
        checkFilePolicy();
        const encoded = await openMachineFilePayload(input.sealed, MOVE_FILES_PURPOSE).catch(() => null);
        const untracked = moveFilesSchema.safeParse(encoded).data;
        if (!untracked || checkout.untracked.length > 0) throw new IntakeError('invalid_request', 'The carried files could not be opened', 400);
        checkout = { ...checkout, untracked };
      }
      if (checkout.untracked.length > 0) checkFilePolicy();
      const registered = (await readProjects()).some((entry) => entry.path === checkout.directory);
      if (!registered || (await originOf(checkout.directory))?.identity !== input.identity) {
        throw new IntakeError('not_a_project', 'Choose a registered checkout of this repository', 404);
      }
      return prepareCheckout(checkout);
    }
    const { sessionId } = input;
    if (input.action === 'plan') {
      if (journal.isMoving(sessionId)) throw conflict();
      const { state, identity } = await getSource(sessionId);
      return { identity, branch: state.branch, commit: state.commit, onRemote: state.onRemote, uncommitted: Boolean(state.patch || state.untracked.length), newFiles: state.untracked.map((file) => file.path) };
    }

    const { operation } = input;
    return exclusive(sessionId, async () => {
      const entry = journal.participant(operation);
      if (entry && (entry.owner !== owner || entry.sessionId !== sessionId)) throw conflict();
      const set = (phase: NonNullable<typeof entry>['phase']) => journal.saveParticipant(operation, { sessionId, owner, phase });
      switch (input.action) {
        case 'capture': {
          if (entry?.phase !== 'source') {
            if (entry || journal.isMoving(sessionId) || journal.getLocal(sessionId)) throw conflict();
            set('source');
          }
          const { exported, directory, state, identity } = await getSource(sessionId);
          if (state.untracked.length > 0) {
            checkFilePolicy();
            if (!input.filesAllowed) throw noFiles();
          }
          if (!state.onRemote) {
            if (!state.branch) throw new IntakeError('commit_not_pushed', 'The session runs on a commit that is not on the remote; push it first');
            if (!input.push) throw new IntakeError('push_required', `${state.branch} is not on the remote yet; push it first`);
            const pushed = await runGitCommand(state.checkout, ['push', '-u', 'origin', state.branch]);
            if (!pushed.success) throw new IntakeError('push_failed', `Pushing ${state.branch} failed: ${pushed.stderr.trim()}`);
          }
          return { exported, state, identity, relative: path.relative(state.checkout, directory).split(path.sep).join('/'), digest: digestOf(exported), origin: await machine() };
        }
        case 'stage': {
          if (entry?.phase === 'prepared') return { ok: true };
          if (!entry) {
            if (journal.isMoving(sessionId) || journal.getLocal(sessionId) || await receipt(sessionId, operation) !== 'missing') throw conflict();
            set('importing');
          } else if (entry.phase !== 'importing') throw conflict();
          if (input.payload.info.id !== sessionId) throw new IntakeError('invalid_request', 'The import does not name this session', 400);
          const found = await receipt(sessionId, operation);
          if (found === 'other') throw conflict();
          if (found === 'missing') {
            const answer = await openCode('POST', '/api/experimental/session/import', input.payload);
            if (answer.status < 200 || answer.status >= 300 || await receipt(sessionId, operation) !== 'ours') {
              throw new IntakeError('import_failed', 'The destination could not import the session', 502);
            }
          }
          set('prepared');
          return { ok: true };
        }
        case 'validate': {
          if (entry?.phase !== 'source') throw conflict();
          await assertIdle(sessionId);
          await assertNoChildren(sessionId);
          if (digestOf((await load(sessionId)).exported) !== input.digest) throw busy();
          return { ok: true };
        }
        case 'release-source':
          if (entry && entry.phase !== 'source' && entry.phase !== 'released') throw conflict();
          set('released');
          return { ok: true };
        case 'discard-target':
          if (entry?.phase === 'discarded') return { ok: true };
          if (entry && entry.phase !== 'importing' && entry.phase !== 'prepared') throw conflict();
          if (entry && await receipt(sessionId, operation) === 'ours') await remove(sessionId);
          set('discarded');
          return { ok: true };
        case 'delete-source':
          if (entry?.phase === 'deleted') return { ok: true };
          if (entry?.phase !== 'source') throw conflict();
          await assertNoChildren(sessionId);
          await remove(sessionId);
          journal.saveParticipant(operation, { sessionId, owner, phase: 'deleted' }, input.destination);
          return { ok: true };
        case 'publish-target':
          if (entry?.phase === 'released') return { ok: true };
          if (entry?.phase !== 'prepared' || await receipt(sessionId, operation) !== 'ours') throw conflict();
          set('released');
          return { ok: true };
      }
    });
  };
}
