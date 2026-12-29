import crypto from 'node:crypto';
import path from 'node:path';

import { z } from 'zod';

import { areRemoteMachineFilesBlocked } from '../enterprise-mode.js';
import { sessionParentId } from '../session-lineage.js';
import { runGitCommand } from '../git/service.js';
import { isUnderNodesRoot, isSpaceKey } from '../nodes/paths.js';
import { createMachineFileSeal, verifyMachineFileKey } from '../node-self/file-seal.js';
import type { RelayIdentity } from '../relay/identity.js';
import type { RequestHandler } from '../shared/http-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import { requestedDirectories } from '../upstreams/forwarder.js';
import { inspectMoveCheckout, IntakeError, moveCheckoutHolderSchema, prepareCheckout, prepareSchema, restoreMoveCheckout } from './intake.js';
import { checkoutStateSchema, exportAnswerSchema, exportedSchema, readCheckoutState } from './move-session.js';
import { movedSchema, moveOperationId, moveSessionId, type MovedSessions, type MoveParticipant } from './moved-sessions.js';
import { digestMoveData, MOVE_TRANSCRIPT_BYTES, moveDigestSchema, movePurpose, signMoveEnvelope, verifyMoveEnvelope } from './move-security.js';
import { originOf } from './send-project.js';

export const MOVE_PEER_ROUTE = '/api/openchamber/node/session-move/v3';
const sessionRecordSchema = z.object({ parentID: z.unknown().optional(), metadata: z.unknown().optional() });
const sessionPageSchema = z.object({ data: z.array(sessionRecordSchema), cursor: z.object({ next: z.string().nullish() }).optional() }).loose();
const session = { sessionId: moveSessionId };
const transaction = { ...session, operation: moveOperationId };
const moveProjectEntrySchema = z.object({ directory: z.string(), name: z.string(), identity: z.string() });
export const moveProjectsSchema = z.array(moveProjectEntrySchema);
export const moveTargetProjectsSchema = z.array(moveProjectEntrySchema.extend({
  holder: moveCheckoutHolderSchema.nullable(),
  branchDiverged: z.boolean(),
  branchClash: z.boolean().optional().default(false),
}));
export const movePlanSourceSchema = z.object({
  identity: z.string(), branch: z.string().nullable(), commit: z.string(), onRemote: z.boolean(),
  uncommitted: z.boolean(), newFiles: z.array(z.string()),
});
export const moveSnapshotSchema = z.object({
  exported: exportedSchema, state: checkoutStateSchema, identity: z.string(), relative: z.string(), digest: z.string(),
  origin: z.object({ serverId: z.string().nullable(), label: z.string() }),
});
const preparePayloadSchema = z.object({ identity: z.string(), checkout: prepareSchema });
const stagePayloadSchema = z.object({
  info: z.record(z.string(), z.json()),
  messages: z.array(z.json()),
  location: z.object({ directory: z.string() }),
});
const moveMetadata = z.object({
  openchamber: z.object({ movedFrom: z.object({ operation: moveOperationId, digest: moveDigestSchema.optional() }).catchall(z.json()) }).catchall(z.json()),
}).catchall(z.json());
export const movePeerSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('plan'), ...session }),
  z.object({ action: z.literal('projects'), identity: z.string() }),
  z.object({ action: z.literal('plan-target'), identity: z.string(), branch: z.string().trim().min(1).max(250).nullable(), commit: z.string().regex(/^[0-9a-f]{40}$/) }),
  z.object({ action: z.literal('capture'), ...transaction, push: z.boolean(), hubProof: z.string().max(4096) }),
  z.object({ action: z.literal('prepare'), ...transaction, sealed: z.string() }),
  z.object({ action: z.literal('stage'), ...transaction, sealed: z.string() }),
  z.object({ action: z.literal('validate'), ...transaction, digest: z.string() }),
  z.object({ action: z.literal('delete-source'), ...transaction, destination: movedSchema }),
  z.object({ action: z.enum(['release-source', 'discard-target', 'publish-target']), ...transaction }),
]);
export type MovePeerRequest = z.infer<typeof movePeerSchema>;

export interface MoveSessionAccess {
  openCode: (method: string, route: string, body?: JsonValue) => Promise<{ status: number; body: JsonValue }>;
  assertIdle: (sessionId: string) => Promise<void>;
  prepareImportDurability: () => Promise<(sessionId: string, operation: string, digest: string) => void>;
  machine: () => Promise<{ serverId: string | null; label: string }>;
  readProjects: () => Promise<{ path: string }[]>;
  getRelayIdentity: () => Promise<RelayIdentity>;
  openMachineFilePayload: (sealed: string, purpose: string) => Promise<JsonValue>;
}

export async function answerMovePeer(
  identity: RelayIdentity, hub: string, owner: string, wire: JsonValue, participant: ReturnType<typeof createMoveParticipant>,
) {
  const raw = verifyMoveEnvelope(wire, hub, identity.serverId, 'request');
  const input = movePeerSchema.safeParse(raw);
  if (!input.success) throw new IntakeError('invalid_request', 'The session move step is invalid', 400);
  return signMoveEnvelope(identity, hub, digestMoveData(raw), await participant(owner, input.data, hub));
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
  metadata: moveMetadata,
}));
const sessionPath = (id: string) => `/api/session/${encodeURIComponent(id)}`;
const busy = () => new IntakeError('session_busy', 'The session is working; move it once its turn ends', 409);
const conflict = () => new IntakeError('session_moving', 'This session is already part of a move', 409);
const checkFilePolicy = () => {
  if (areRemoteMachineFilesBlocked()) throw new IntakeError('enterprise_mode', 'Policy keeps new project files on this computer', 403);
};

export function createMoveParticipant(journal: MovedSessions, { openCode, assertIdle, prepareImportDurability, machine, readProjects, openMachineFilePayload }: MoveSessionAccess) {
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
    if (Buffer.byteLength(JSON.stringify(parsed)) > MOVE_TRANSCRIPT_BYTES) throw new IntakeError('move_transcript_too_large', 'The session history exceeds the 32 MiB move limit', 413);
    if (parsed.info.parentID) throw new IntakeError('child_session', 'This session belongs to another session', 409);
    if (!parsed.info.location?.directory) throw new IntakeError('no_directory', 'The session has no folder', 409);
    return { exported: parsed, directory: parsed.info.location.directory };
  };

  const assertNoChildren = async (sessionId: string, directory?: string) => {
    const children = await openCode('GET', `/api/session?parentID=${encodeURIComponent(sessionId)}&limit=1`);
    const parsed = withData(z.array(z.unknown())).safeParse(children.body);
    if (children.status !== 200 || !parsed.success) throw new IntakeError('export_failed', 'The session tree could not be read', 409);
    if (parsed.data.data.length > 0) throw new IntakeError('child_session', 'This session has child sessions that cannot move with it', 409);
    if (!directory) return;
    let cursor: string | null = null;
    for (let page = 0; page < 20; page += 1) {
      const listed = await openCode('GET', `/api/session?directory=${encodeURIComponent(directory)}&limit=500${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      const listedPage = sessionPageSchema.safeParse(listed.body);
      if (listed.status !== 200 || !listedPage.success) throw new IntakeError('export_failed', 'The session tree could not be read', 409);
      if (listedPage.data.data.some((record) => sessionParentId(record) === sessionId)) throw new IntakeError('child_session', 'This session has child sessions that cannot move with it', 409);
      cursor = listedPage.data.cursor?.next ?? null;
      if (!cursor) return;
    }
    throw new IntakeError('export_failed', 'The session tree could not be read', 409);
  };

  const getSource = async (sessionId: string) => {
    if (journal.getLocal(sessionId)) throw new IntakeError('session_moved', 'This session already moved');
    await assertIdle(sessionId);
    const loaded = await load(sessionId);
    await assertNoChildren(sessionId, loaded.directory);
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
    if (answer.status === 404) return { kind: 'missing' as const };
    if (answer.status !== 200) throw new IntakeError('machine_refused', 'The destination session could not be read', 502);
    const data = receiptOf.safeParse(answer.body).data?.data;
    return data?.id === sessionId && data.metadata.openchamber.movedFrom.operation === operation
      ? { kind: 'imported' as const, digest: data.metadata.openchamber.movedFrom.digest ?? null } : { kind: 'other' as const };
  };

  const remove = async (sessionId: string) => {
    const answer = await openCode('DELETE', sessionPath(sessionId));
    if (answer.status !== 204 && answer.status !== 404) throw new IntakeError('machine_refused', 'The session could not be removed', 502);
  };

  async function openPayload<T>(action: 'stage' | 'prepare', operation: string, sealed: string, schema: z.ZodType<T>): Promise<T> {
    const decoded = await openMachineFilePayload(sealed, movePurpose(action, operation)).catch(() => null);
    const payload = schema.safeParse(decoded);
    if (!payload.success) throw new IntakeError('invalid_request', 'The session move payload could not be opened', 400);
    return payload.data;
  }

  return async (owner: string, input: MovePeerRequest, hubServerId: string): Promise<JsonValue> => {
    if (input.action === 'projects') return projects(input.identity);
    if (input.action === 'plan-target') {
      const matched = await projects(input.identity);
      return Promise.all(matched.map(async (project) => ({
        ...project,
        ...(await inspectMoveCheckout(project.directory, input.branch, input.commit)),
      })));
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
      const set = (phase: NonNullable<typeof entry>['phase'], digest?: string) => {
        const record: MoveParticipant = { sessionId, owner, phase };
        if (phase !== 'released' && phase !== 'discarded') {
          record.checkoutRollback = entry?.checkoutRollback;
          record.directory = entry?.directory;
        }
        if (digest !== undefined) record.digest = digest;
        journal.saveParticipant(operation, record);
      };
      switch (input.action) {
        case 'prepare': {
          const payload = await openPayload('prepare', operation, input.sealed, preparePayloadSchema);
          const digest = digestMoveData(payload);
          if (entry?.phase === 'checkout-ready' && entry.digest === digest && entry.directory) return { directory: entry.directory };
          if (entry ? entry.phase !== 'preparing' || entry.digest !== digest : journal.isMoving(sessionId) || journal.getLocal(sessionId)) throw conflict();
          const { checkout, identity } = payload;
          if (checkout.untracked.length > 0) checkFilePolicy();
          const registered = (await readProjects()).some((project) => project.path === checkout.directory);
          if (!registered || (await originOf(checkout.directory))?.identity !== identity) {
            throw new IntakeError('not_a_project', 'Choose a registered checkout of this repository', 404);
          }
          if (!entry) set('preparing', digest);
          if (entry?.checkoutRollback) await restoreMoveCheckout(entry.checkoutRollback);
          const prepared = await prepareCheckout(checkout, (checkoutRollback) => {
            if (checkoutRollback && journal.isCheckoutMoving(checkoutRollback.directory, operation)) throw conflict();
            journal.saveParticipant(operation, { sessionId, owner, phase: 'preparing', digest, checkoutRollback });
          });
          if (journal.isCheckoutMoving(prepared.directory, operation)) throw conflict();
          const checkoutRollback = journal.participant(operation)?.checkoutRollback;
          journal.saveParticipant(operation, { sessionId, owner, phase: 'checkout-ready', digest, directory: prepared.directory, checkoutRollback });
          return prepared;
        }
        case 'capture': {
          const hubKey = await verifyMachineFileKey(input.hubProof, hubServerId);
          if (!hubKey) throw new IntakeError('move_proof_invalid', 'The move could not verify the hub’s encryption key', 409);
          if (entry?.phase !== 'source') {
            if (entry || journal.isMoving(sessionId) || journal.getLocal(sessionId)) throw conflict();
            set('source');
          }
          const { exported, directory, state, identity } = await getSource(sessionId);
          if (state.untracked.length > 0) checkFilePolicy();
          if (!state.onRemote) {
            if (!state.branch) throw new IntakeError('commit_not_pushed', 'The session runs on a commit that is not on the remote; push it first');
            if (!input.push) throw new IntakeError('push_required', `${state.branch} is not on the remote yet; push it first`);
            const pushed = await runGitCommand(state.checkout, ['push', '-u', 'origin', state.branch], { network: true });
            if (!pushed.success) throw new IntakeError('push_failed', `Pushing ${state.branch} failed: ${pushed.stderr.trim()}`);
          }
          const seal = await createMachineFileSeal(hubServerId, hubKey);
          return seal({
            exported, state: { ...state, patch: Buffer.from(state.patch).toString('base64') }, identity,
            relative: path.relative(state.checkout, directory).split(path.sep).join('/'), digest: digestOf(exported), origin: await machine(),
          }, movePurpose('capture', operation));
        }
        case 'stage': {
          const payload = await openPayload('stage', operation, input.sealed, stagePayloadSchema);
          const metadata = moveMetadata.safeParse(payload.info.metadata).data;
          if (payload.info.id !== sessionId || metadata?.openchamber.movedFrom.operation !== operation) {
            throw new IntakeError('invalid_request', 'The import does not name this session move', 400);
          }
          const digest = digestMoveData(payload);
          const confirmImportDurable = await prepareImportDurability();
          if (entry?.phase === 'prepared') {
            const imported = await receipt(sessionId, operation);
            if (entry.digest !== digest || imported.kind !== 'imported' || imported.digest !== digest) throw conflict();
            confirmImportDurable(sessionId, operation, digest);
            return { operation, sessionId, digest };
          }
          if (entry?.phase === 'checkout-ready') {
            if ((await receipt(sessionId, operation)).kind !== 'missing') throw conflict();
            set('importing', digest);
          } else if (entry?.phase !== 'importing' || entry.digest !== digest) throw conflict();
          const found = await receipt(sessionId, operation);
          if (found.kind === 'other') throw conflict();
          if (found.kind === 'missing') {
            const openchamber = { ...metadata.openchamber, movedFrom: { ...metadata.openchamber.movedFrom, digest } };
            const info = { ...payload.info, metadata: { ...metadata, openchamber } };
            const answer = await openCode('POST', '/api/experimental/session/import', { ...payload, info });
            const imported = await receipt(sessionId, operation);
            if (answer.status < 200 || answer.status >= 300 || imported.kind !== 'imported' || imported.digest !== digest) {
              throw new IntakeError('import_failed', 'The destination could not import the session', 502);
            }
          } else if (found.digest !== digest) throw conflict();
          confirmImportDurable(sessionId, operation, digest);
          set('prepared', digest);
          return { operation, sessionId, digest };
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
          if (entry?.phase === 'source' || entry?.phase === 'deleting' || entry?.phase === 'deleted' || entry?.phase === 'released') throw conflict();
          if (entry && entry.phase !== 'preparing' && entry.phase !== 'checkout-ready' && (await receipt(sessionId, operation)).kind === 'imported') {
            set('discarding');
            await remove(sessionId);
          }
          if (entry?.checkoutRollback) await restoreMoveCheckout(entry.checkoutRollback);
          set('discarded');
          return { ok: true };
        case 'delete-source':
          if (entry?.phase === 'deleted') return { ok: true };
          if (entry?.phase !== 'source' && entry?.phase !== 'deleting') throw conflict();
          await assertNoChildren(sessionId);
          set('deleting');
          await remove(sessionId);
          journal.saveParticipant(operation, { sessionId, owner, phase: 'deleted' }, input.destination);
          return { ok: true };
        case 'publish-target': {
          if (entry?.phase === 'released') return { ok: true };
          if (entry?.phase !== 'prepared') throw conflict();
          const imported = await receipt(sessionId, operation);
          if (imported.kind !== 'imported' || imported.digest !== entry.digest) throw conflict();
          set('released');
          return { ok: true };
        }
      }
    });
  };
}
