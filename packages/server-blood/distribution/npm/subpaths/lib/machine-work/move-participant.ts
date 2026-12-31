import crypto from 'node:crypto';
import { basename, relative, sep } from 'node:path';
import { z } from 'zod';
import { IntakeError } from '../../machine-intake.js';
import { binding } from '../../native.js';
import { areRemoteMachineFilesBlocked } from '../enterprise-mode.js';
import { runGitCommand } from '../git/service.js';
import { createMachineFileSeal, verifyMachineFileKey } from '../node-self/file-seal.js';
import { isSpaceKey, isUnderNodesRoot } from '../nodes/paths.js';
import { requestedDirectories } from '../upstreams/forwarder.js';
import { inspectMoveCheckout, moveCheckoutHolderSchema, prepareCheckout, prepareSchema, restoreMoveCheckout } from './intake.js';
import { digestMoveData, MOVE_TRANSCRIPT_BYTES, moveDigestSchema, movePurpose, signMoveEnvelope, verifyMoveEnvelope } from './move-security.js';
import { checkoutStateSchema, exportAnswerSchema, exportedSchema, readCheckoutState } from './move-session.js';
import { movedSchema, moveOperationId, moveSessionId } from './moved-sessions.js';
import { originOf } from './send-project.js';
import type { MovedSessions, MoveParticipant } from '../../../contracts/lib/machine-work/moved-sessions.js';
import type * as API from '../../../contracts/lib/machine-work/move-participant.js';
export type { MovePeerRequest, MoveSessionAccess } from '../../../contracts/lib/machine-work/move-participant.js';

type Action = Extract<API.MovePeerRequest, { operation: string }>['action'];
type Step = 'start' | 'run' | 'done' | 'confirm' | 'inspect' | 'conflict';
const nextStep = binding<(action: Action, phase: string | null, same: boolean, held: boolean) => Step>('machineWork.moveStep');
const writeId = binding<(path: string, method?: string) => string | null>('machineWork.writeId');

export const MOVE_PEER_ROUTE = '/api/openchamber/node/session-move/v3';
const text = z.string();
const session = { sessionId: moveSessionId };
const transfer = { ...session, operation: moveOperationId };
const project = z.object({ directory: text, name: text, identity: text });
export const moveProjectsSchema = z.array(project);
export const moveTargetProjectsSchema = z.array(project.extend({
  holder: moveCheckoutHolderSchema.nullable(), branchDiverged: z.boolean(), branchClash: z.boolean().optional().default(false),
}));
export const movePlanSourceSchema = z.object({
  identity: text, branch: text.nullable(), commit: text, onRemote: z.boolean(), uncommitted: z.boolean(), newFiles: z.array(text),
});
export const moveSnapshotSchema = z.object({
  exported: exportedSchema, state: checkoutStateSchema, identity: text, relative: text, digest: text,
  origin: z.object({ serverId: text.nullable(), label: text }),
});
export const movePeerSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('plan'), ...session }),
  z.object({ action: z.literal('projects'), identity: text }),
  z.object({
    action: z.literal('plan-target'), identity: text, branch: text.trim().min(1).max(250).nullable(), commit: text.regex(/^[0-9a-f]{40}$/),
  }),
  z.object({ action: z.literal('capture'), ...transfer, push: z.boolean(), hubProof: text.max(4096) }),
  z.object({ action: z.literal('prepare'), ...transfer, sealed: text }),
  z.object({ action: z.literal('stage'), ...transfer, sealed: text }),
  z.object({ action: z.literal('validate'), ...transfer, digest: text }),
  z.object({ action: z.literal('delete-source'), ...transfer, destination: movedSchema }),
  z.object({ action: z.enum(['release-source', 'discard-target', 'publish-target']), ...transfer }),
]);
const preparation = z.object({ identity: text, checkout: prepareSchema });
const history = z.object({ info: z.record(text, z.json()), messages: z.array(z.json()), location: z.object({ directory: text }) });
const provenance = z.object({
  openchamber: z.object({
    movedFrom: z.object({ operation: moveOperationId, digest: moveDigestSchema.optional() }).catchall(z.json()),
  }).catchall(z.json()),
}).catchall(z.json());
const imported = z.object({ data: z.object({ id: moveSessionId, metadata: provenance }) });
const listed = z.object({ data: z.array(z.unknown()) });

export const answerMovePeer: typeof API.answerMovePeer = async (identity, hub, owner, wire, participant) => {
  const request = verifyMoveEnvelope(wire, hub, identity.serverId, 'request');
  const input = movePeerSchema.safeParse(request).data;
  if (!input) throw new IntakeError('invalid_request', 'The session move step is invalid', 400);
  return signMoveEnvelope(identity, hub, digestMoveData(request), await participant(owner, input, hub));
};

let guarded: MovedSessions | null = null;
function refusal(journal: MovedSessions, id: string) {
  const moved = journal.getLocal(id);
  if (moved) return new IntakeError('session_moved', `This session moved to ${moved.machine}`);
  return journal.isMoving(id) ? new IntakeError('session_moving', 'This session is moving right now') : null;
}
export const assertSessionMoveWriteAllowed: typeof API.assertSessionMoveWriteAllowed = (path, method) => {
  const id = guarded && writeId(path, method);
  const refused = guarded && id && refusal(guarded, id);
  if (refused) throw refused;
};
export const guardMoveWriteUrl: typeof API.guardMoveWriteUrl = url => (path, prefix) => {
  assertSessionMoveWriteAllowed(path);
  return url(path, prefix);
};
export const guardSessionMoves: typeof API.guardSessionMoves = journal => {
  guarded = journal;
  const writes = new Map<string, number>();
  return {
    guard(req, res, next) {
      const id = writeId(req.path, req.method);
      if (!id) return next();
      const directories = requestedDirectories(req, new URL(req.originalUrl, 'http://localhost'));
      if (directories.some(path => isUnderNodesRoot(path) || isSpaceKey(path))) return next();
      const refused = refusal(journal, id);
      if (refused) return res.status(refused.status).json({ error: refused.message, code: refused.code });
      writes.set(id, (writes.get(id) ?? 0) + 1);
      res.once('close', () => {
        const left = (writes.get(id) ?? 0) - 1;
        if (left > 0) writes.set(id, left);
        else writes.delete(id);
      });
      return next();
    },
    hasWrite: id => writes.has(id),
    close() { if (guarded === journal) guarded = null; },
  };
};

const conflict = () => new IntakeError('session_moving', 'This session is already part of a move');
const unreadable = (message: string) => new IntakeError('export_failed', message);
const invalid = (message: string) => new IntakeError('invalid_request', message, 400);
const path = (id: string) => `/api/session/${encodeURIComponent(id)}`;
const succeeded = { ok: true };
function checkFilePolicy(files: number) {
  if (files && areRemoteMachineFilesBlocked()) {
    throw new IntakeError('enterprise_mode', 'Policy keeps new project files on this computer', 403);
  }
}

export const createMoveParticipant: typeof API.createMoveParticipant = (journal, access) => {
  const { openCode, assertIdle, machine, readProjects } = access;
  const queue = new Map<string, Promise<void>>();
  function serial<T>(id: string, run: () => Promise<T>) {
    const work = (queue.get(id) ?? Promise.resolve()).then(run);
    const tail = work.then(() => undefined, () => undefined).then(() => { if (queue.get(id) === tail) queue.delete(id); });
    queue.set(id, tail);
    return work;
  }
  async function load(id: string) {
    const answer = await openCode('GET', `/api/experimental/session/${encodeURIComponent(id)}/export`);
    const exported = exportAnswerSchema.safeParse(answer.body).data?.data;
    if (answer.status !== 200 || exported?.info.id !== id) throw unreadable('The session could not be read whole');
    if (Buffer.byteLength(JSON.stringify(exported)) > MOVE_TRANSCRIPT_BYTES) {
      throw new IntakeError('move_transcript_too_large', 'The session history exceeds the 32 MiB move limit', 413);
    }
    if (exported.info.parentID) throw new IntakeError('child_session', 'This session belongs to another session');
    const directory = exported.info.location?.directory;
    if (!directory) throw new IntakeError('no_directory', 'The session has no folder');
    return { exported, directory, digest: crypto.createHash('sha256').update(JSON.stringify(exported)).digest('hex') };
  }
  async function assertAlone(id: string) {
    const answer = await openCode('GET', `/api/session?parentID=${encodeURIComponent(id)}&limit=1`);
    const children = listed.safeParse(answer.body).data?.data;
    if (answer.status !== 200 || !children) throw unreadable('The session tree could not be read');
    if (children.length) throw new IntakeError('child_session', 'This session has child sessions that cannot move with it');
  }
  async function readSource(id: string) {
    if (journal.getLocal(id)) throw new IntakeError('session_moved', 'This session already moved');
    await assertIdle(id);
    const loaded = await load(id);
    await assertAlone(id);
    const state = await readCheckoutState(loaded.directory);
    const origin = await originOf(state.projectRoot);
    if (!origin) throw new IntakeError('no_remote', 'The project has no remote the machine could fetch from', 400);
    return { ...loaded, state, identity: origin.identity };
  }
  async function matching(identity: string) {
    const rows = await Promise.all((await readProjects()).map(async ({ path: directory }) => {
      const origin = await originOf(directory).catch(error => {
        if (error instanceof IntakeError && error.code === 'not_a_repository') return null;
        throw error;
      });
      return origin?.identity === identity ? [{ directory, name: basename(directory), identity }] : [];
    }));
    return rows.flat();
  }
  async function receipt(id: string, operation: string) {
    const answer = await openCode('GET', path(id));
    if (answer.status === 404) return { kind: 'missing' as const };
    if (answer.status !== 200) throw new IntakeError('machine_refused', 'The destination session could not be read', 502);
    const data = imported.safeParse(answer.body).data?.data;
    const from = data?.id === id ? data.metadata.openchamber.movedFrom : undefined;
    return from?.operation === operation ? { kind: 'imported' as const, digest: from.digest ?? null } : { kind: 'other' as const };
  }
  async function remove(id: string) {
    const { status } = await openCode('DELETE', path(id));
    if (status !== 204 && status !== 404) throw new IntakeError('machine_refused', 'The session could not be removed', 502);
  }
  async function unseal<T>(action: 'prepare' | 'stage', operation: string, sealed: string, schema: z.ZodType<T>) {
    const payload = schema.safeParse(await access.openMachineFilePayload(sealed, movePurpose(action, operation)).catch(() => null));
    if (!payload.success) throw invalid('The session move payload could not be opened');
    return payload.data;
  }

  return async (owner, input, hub) => {
    if (input.action === 'projects') return matching(input.identity);
    if (input.action === 'plan-target') {
      return Promise.all((await matching(input.identity)).map(async row => ({
        ...row, ...await inspectMoveCheckout(row.directory, input.branch, input.commit),
      })));
    }
    const { sessionId } = input;
    if (input.action === 'plan') {
      if (journal.isMoving(sessionId)) throw conflict();
      const { identity, state } = await readSource(sessionId);
      const { branch, commit, onRemote, patch, untracked } = state;
      return { identity, branch, commit, onRemote, uncommitted: Boolean(patch || untracked.length), newFiles: untracked.map(file => file.path) };
    }
    const { operation, action } = input;
    return serial(sessionId, async () => {
      const entry = journal.participant(operation);
      if (entry && (entry.owner !== owner || entry.sessionId !== sessionId)) throw conflict();
      const held = () => journal.isMoving(sessionId) || journal.getLocal(sessionId) !== null;
      function advance(digest?: string) {
        const step = nextStep(action, entry?.phase ?? null, digest !== undefined && entry?.digest === digest, held());
        if (step === 'conflict') throw conflict();
        return step;
      }
      function save(phase: MoveParticipant['phase'], digest?: string) {
        const next: MoveParticipant = { sessionId, owner, phase };
        if (phase !== 'released' && phase !== 'discarded') {
          next.checkoutRollback = entry?.checkoutRollback;
          next.directory = entry?.directory;
        }
        if (digest !== undefined) next.digest = digest;
        journal.saveParticipant(operation, next);
      }
      switch (input.action) {
        case 'prepare': {
          const payload = await unseal('prepare', operation, input.sealed, preparation);
          const digest = digestMoveData(payload);
          const step = advance(digest);
          if (step === 'done' && entry?.directory) return { directory: entry.directory };
          if (step === 'done') throw conflict();
          const { checkout, identity } = payload;
          checkFilePolicy(checkout.untracked.length);
          const known = (await readProjects()).some(item => item.path === checkout.directory);
          if (!known || (await originOf(checkout.directory))?.identity !== identity) {
            throw new IntakeError('not_a_project', 'Choose a registered checkout of this repository', 404);
          }
          if (step === 'start') save('preparing', digest);
          if (entry?.checkoutRollback) await restoreMoveCheckout(entry.checkoutRollback);
          const row = { sessionId, owner, digest };
          const prepared = await prepareCheckout(checkout, checkoutRollback => {
            if (checkoutRollback && journal.isCheckoutMoving(checkoutRollback.directory, operation)) throw conflict();
            journal.saveParticipant(operation, { ...row, phase: 'preparing', checkoutRollback });
          });
          const { directory } = prepared;
          if (journal.isCheckoutMoving(directory, operation)) throw conflict();
          const checkoutRollback = journal.participant(operation)?.checkoutRollback;
          journal.saveParticipant(operation, { ...row, phase: 'checkout-ready', directory, checkoutRollback });
          return prepared;
        }
        case 'capture': {
          const key = await verifyMachineFileKey(input.hubProof, hub);
          if (!key) throw new IntakeError('move_proof_invalid', 'The move could not verify the hub’s encryption key');
          if (advance() === 'start') save('source');
          const { exported, directory, digest, state, identity } = await readSource(sessionId);
          const { checkout, branch, onRemote, untracked } = state;
          checkFilePolicy(untracked.length);
          if (!onRemote) {
            if (!branch) throw new IntakeError('commit_not_pushed', 'The session runs on a commit that is not on the remote; push it first');
            if (!input.push) throw new IntakeError('push_required', `${branch} is not on the remote yet; push it first`);
            const pushed = await runGitCommand(checkout, ['push', '-u', 'origin', branch], { network: true });
            if (!pushed.success) throw new IntakeError('push_failed', `Pushing ${branch} failed: ${pushed.stderr.trim()}`);
          }
          const seal = await createMachineFileSeal(hub, key);
          return seal({
            exported, state: { ...state, patch: Buffer.from(state.patch).toString('base64') }, identity,
            relative: relative(checkout, directory).split(sep).join('/'), digest, origin: await machine(),
          }, movePurpose('capture', operation));
        }
        case 'stage': {
          const payload = await unseal('stage', operation, input.sealed, history);
          const metadata = provenance.safeParse(payload.info.metadata).data;
          if (payload.info.id !== sessionId || metadata?.openchamber.movedFrom.operation !== operation) {
            throw invalid('The import does not name this session move');
          }
          const digest = digestMoveData(payload);
          const persist = await access.prepareImportDurability();
          const done = { operation, sessionId, digest };
          const step = advance(digest);
          let found = await receipt(sessionId, operation);
          if (step === 'confirm') {
            if (entry?.digest !== digest || found.kind !== 'imported' || found.digest !== digest) throw conflict();
            persist(sessionId, operation, digest);
            return done;
          }
          if (step === 'start') {
            if (found.kind !== 'missing') throw conflict();
            save('importing', digest);
            found = await receipt(sessionId, operation);
          }
          if (found.kind === 'other' || found.kind === 'imported' && found.digest !== digest) throw conflict();
          if (found.kind === 'missing') {
            const { openchamber } = metadata;
            const marked = { ...metadata, openchamber: { ...openchamber, movedFrom: { ...openchamber.movedFrom, digest } } };
            const { status } = await openCode('POST', '/api/experimental/session/import', { ...payload, info: { ...payload.info, metadata: marked } });
            const result = await receipt(sessionId, operation);
            if (status < 200 || status >= 300 || result.kind !== 'imported' || result.digest !== digest) {
              throw new IntakeError('import_failed', 'The destination could not import the session', 502);
            }
          }
          persist(sessionId, operation, digest);
          save('prepared', digest);
          return done;
        }
        case 'validate':
          advance();
          await assertIdle(sessionId);
          await assertAlone(sessionId);
          if ((await load(sessionId)).digest !== input.digest) {
            throw new IntakeError('session_busy', 'The session is working; move it once its turn ends');
          }
          return succeeded;
        case 'release-source':
          advance();
          save('released');
          return succeeded;
        case 'discard-target': {
          const step = advance();
          if (step === 'done') return succeeded;
          if (step === 'inspect' && (await receipt(sessionId, operation)).kind === 'imported') {
            save('discarding');
            await remove(sessionId);
          }
          if (entry?.checkoutRollback) await restoreMoveCheckout(entry.checkoutRollback);
          save('discarded');
          return succeeded;
        }
        case 'delete-source':
          if (advance() === 'done') return succeeded;
          await assertAlone(sessionId);
          save('deleting');
          await remove(sessionId);
          journal.saveParticipant(operation, { sessionId, owner, phase: 'deleted' }, input.destination);
          return succeeded;
        case 'publish-target': {
          if (advance() === 'done') return succeeded;
          const found = await receipt(sessionId, operation);
          if (found.kind !== 'imported' || found.digest !== entry?.digest) throw conflict();
          save('released');
          return succeeded;
        }
      }
    });
  };
};
