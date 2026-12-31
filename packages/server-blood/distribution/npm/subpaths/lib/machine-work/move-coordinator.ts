import crypto from 'node:crypto';
import { posix } from 'node:path';
import { z } from 'zod';
import { IntakeError } from '../../machine-intake.js';
import { accept, type Refusal } from '../../machine-refusal.js';
import { binding } from '../../native.js';
import { areRemoteMachineFilesBlocked, areRemoteMachinesBlocked, REMOTE_MACHINE_FILES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { createMachineFileSeal, machineFileKeyProof, machineFileKeySchema } from '../node-self/file-seal.js';
import { NODE_SESSION_MOVE_WORKTREE_CAPABILITY } from '../node-self/status.js';
import { nodeKeyOf } from '../nodes/paths.js';
import { MOVE_PEER_ROUTE, movePlanSourceSchema, moveProjectsSchema, moveSnapshotSchema, moveTargetProjectsSchema } from './move-participant.js';
import { digestMoveData, MOVE_TRANSCRIPT_BYTES, MOVE_WIRE_BYTES, movePurpose, moveReceiptSchema, sealedMoveSchema,
  signMoveEnvelope, verifyMoveEnvelope } from './move-security.js';
import { newSessionId, rewriteExport } from './move-session.js';
import { MoveJournalWriteError } from './moved-sessions.js';
import { answerCode, answerError, callNodeJson } from './node-call.js';
import type { JsonValue } from '../shared/json-values.js';
import type { MoveJob } from '../../../contracts/lib/machine-work/moved-sessions.js';
import type { MovePeerRequest } from '../../../contracts/lib/machine-work/move-participant.js';
import type { prepareSchema } from '../../../contracts/lib/machine-work/intake.js';
import type * as API from '../../../contracts/lib/machine-work/move-coordinator.js';
export type { MoveMachine } from '../../../contracts/lib/machine-work/move-coordinator.js';

type Transfer = { job: MoveJob };
type Mover = ReturnType<typeof API.createMoveCoordinator>;
type Checkout = Awaited<ReturnType<Mover['plan']>>['checkouts'][number];
const checkoutRefusal = binding<(checkout: Checkout, branch: string | null) => Refusal | null>('machineWork.checkoutRefusal');
const done = z.object({ ok: z.literal(true) });
const prepared = z.object({ directory: z.string() });
const moving = (message: string, status = 503) => new IntakeError('session_moving', message, status);
const unproven = (message: string) => new IntakeError('move_proof_invalid', message);

export const createMoveCoordinator: typeof API.createMoveCoordinator = ({
  journal, requestNode, local, prepareMachineFileSeal, getRelayIdentity, openMachineFilePayload, nodeServerId,
  targetCapabilities = async () => [], rereadNodeProjects, logger = console,
}) => {
  const running = new Set<string>();
  let timer: NodeJS.Timeout | null = null;
  let closed = false;

  async function send(node: string, wire: JsonValue, action: MovePeerRequest['action']) {
    const answer = await callNodeJson(requestNode, node, 'POST', MOVE_PEER_ROUTE, wire, {
      timeoutMs: 600000, answerLimit: action === 'capture' ? MOVE_WIRE_BYTES : undefined,
    });
    const { status, body } = answer;
    if (status >= 200 && status < 300) return body;
    const code = answerCode(answer);
    if (status === 404 && code === 'machine_refused') {
      throw new IntakeError('insecure_route', 'Update OpenChamber on both computers before moving a session');
    }
    throw new IntakeError(code, answerError(answer), status);
  }
  async function call<T>(node: string | null, input: MovePeerRequest, schema: z.ZodType<T>) {
    const identity = await getRelayIdentity();
    const peer = node === null ? identity.serverId : await nodeServerId(node);
    if (!peer) throw new IntakeError('node_not_found', 'There is no such machine', 404);
    const wire = signMoveEnvelope(identity, peer, 'request', input);
    const response = node === null ? await local(wire) : await send(node, wire, input.action);
    const answer = schema.safeParse(verifyMoveEnvelope(response, peer, identity.serverId, digestMoveData(input)));
    if (!answer.success) throw new IntakeError('machine_refused', 'The machine did not confirm the move step', 502);
    return answer.data;
  }
  async function makesWorktrees({ id, name }: API.MoveMachine) {
    if (id === null) return true;
    const capabilities = await targetCapabilities(id);
    if (!capabilities) throw new IntakeError('machine_unreachable', `Could not reach ${name}`, 502);
    return capabilities.includes(NODE_SESSION_MOVE_WORKTREE_CAPABILITY);
  }
  const plan: Mover['plan'] = async (source, target, sessionId) => {
    const [details, worktreeSupported] = await Promise.all([
      call(source.id, { action: 'plan', sessionId }, movePlanSourceSchema), makesWorktrees(target)]);
    const { identity, branch, commit, onRemote } = details;
    const checkouts = worktreeSupported
      ? await call(target.id, { action: 'plan-target', identity, branch, commit }, moveTargetProjectsSchema)
      : await call(target.id, { action: 'projects', identity }, moveProjectsSchema);
    return { ...details, needsPush: !onRemote, canPush: !onRemote && branch !== null, worktreeSupported, checkouts };
  };
  async function settle(operation: string, job: MoveJob) {
    const source = { operation, sessionId: job.sessionId };
    const target = { operation, sessionId: job.copyId };
    if (job.phase !== 'commit') {
      await call(job.source, { action: 'release-source', ...source }, done);
      if (job.phase === 'staging') await call(job.target, { action: 'discard-target', ...target }, done);
      journal.finishJob(operation);
      return null;
    }
    if (!job.durable) throw unproven('The previous build did not confirm that the destination copy was durable');
    journal.confirmDurable();
    const destination = job.source === null ? job.destination : { ...job.destination, nodeId: null, key: null };
    await call(job.source, { action: 'delete-source', ...source, destination }, done);
    await call(job.target, { action: 'publish-target', ...target }, done);
    journal.finishJob(operation, job.destination);
    return { ...job.destination, pushed: job.pushed };
  }
  async function recoverOne([operation, job]: [string, MoveJob]) {
    if (running.has(operation)) return;
    running.add(operation);
    try {
      await settle(operation, job);
      if (job.phase === 'commit' && job.target !== null) rereadNodeProjects?.(job.target);
    } catch (error) {
      logger.warn(`[machine-work] Could not recover session move ${operation}: ${error instanceof IntakeError ? error.code : 'unavailable'}`);
    } finally { running.delete(operation); }
  }
  async function recover() {
    if (!areRemoteMachinesBlocked() && journal.isWritable()) await Promise.all(journal.jobs().map(recoverOne));
  }
  function schedule() {
    if (closed || timer || !journal.jobs().length) return;
    timer = setTimeout(() => {
      void recover().finally(() => {
        timer = null;
        schedule();
      });
    }, 15000).unref();
  }
  schedule();

  const move: Mover['move'] = async (source, target, sessionId, projectDirectory, push, destination = 'existing') => {
    const pending = () => journal.jobs().some(([, job]) => job.source === source.id && job.sessionId === sessionId);
    if (pending()) throw moving('A move of this session is still being recovered', 409);
    const { checkouts, worktreeSupported, branch } = await plan(source, target, sessionId);
    const chosen = checkouts.find(item => item.directory === projectDirectory);
    if (!chosen) throw new IntakeError('not_a_project', 'Choose a registered checkout of this repository', 404);
    if (destination === 'worktree' && !worktreeSupported) {
      throw new IntakeError('needs_update', `Update OpenChamber on ${target.name} to move a session into a new worktree`);
    }
    if (destination === 'existing') accept(checkoutRefusal(chosen, branch));
    const hub = await getRelayIdentity();
    const seal = target.id ? await prepareMachineFileSeal(target.id, 'session-move')
      : await createMachineFileSeal(hub.serverId, machineFileKeySchema.parse(hub.hostEncPubJwk));
    if (pending()) throw moving('This session is already part of a move', 409);
    const operation = crypto.randomUUID();
    const copyId = newSessionId();
    const base = { source: source.id, target: target.id, sessionId, copyId };
    const current: Transfer = { job: { ...base, phase: 'locking' } };
    function enter<Next extends MoveJob>(next: Next) {
      journal.saveJob(operation, next);
      current.job = next;
    }
    async function transfer() {
      enter({ ...base, phase: 'locking' });
      const hubProof = JSON.stringify(machineFileKeyProof(hub));
      const capture = await call(source.id, { action: 'capture', operation, sessionId, push, hubProof }, sealedMoveSchema);
      const snapshot = moveSnapshotSchema.parse(await openMachineFilePayload(capture.sealed, movePurpose('capture', operation)));
      const { exported, state, identity, origin } = snapshot;
      if (state.untracked.length && areRemoteMachineFilesBlocked()) throw new IntakeError('enterprise_mode', REMOTE_MACHINE_FILES_BLOCKED_ERROR, 403);
      enter({ ...base, phase: 'staging' });
      const checkout: z.output<typeof prepareSchema> = {
        directory: projectDirectory, branch: state.branch, commit: state.commit, patch: state.patch || null, untracked: state.untracked,
        ...(destination === 'worktree' && { destination }),
      };
      const request = await seal({ identity, checkout }, movePurpose('prepare', operation));
      const there = await call(target.id, { action: 'prepare', operation, sessionId: copyId, ...request }, prepared);
      const directory = posix.join(there.directory, snapshot.relative);
      const moves: [string, string][] = [[state.checkout, there.directory]];
      if (state.projectRoot !== state.checkout) moves.push([state.projectRoot, projectDirectory]);
      const at = Date.now();
      const payload = {
        ...rewriteExport(exported, moves, copyId, {
          operation, serverId: origin.serverId, label: origin.label, sessionId, directory: exported.info.location?.directory ?? state.checkout, at,
        }),
        location: { directory },
      };
      if (Buffer.byteLength(JSON.stringify(payload)) > MOVE_TRANSCRIPT_BYTES) {
        throw new IntakeError('move_transcript_too_large', 'The session history exceeds the 32 MiB move limit', 413);
      }
      const copy = await seal(payload, movePurpose('stage', operation));
      const receipt = await call(target.id, { action: 'stage', operation, sessionId: copyId, ...copy }, moveReceiptSchema);
      if (receipt.operation !== operation || receipt.sessionId !== copyId || receipt.digest !== digestMoveData(payload)) {
        throw unproven('The session move could not verify the imported history');
      }
      await call(source.id, { action: 'validate', operation, sessionId, digest: snapshot.digest }, done);
      const key = target.id ? nodeKeyOf(target.id, directory) : directory;
      const commit: MoveJob = {
        ...base, phase: 'commit', durable: true, pushed: !state.onRemote,
        destination: { nodeId: target.id, machine: target.name, sessionId: copyId, directory, key, at },
      };
      enter(commit);
      const result = await settle(operation, commit);
      const asked = posix.normalize(projectDirectory.replaceAll('\\', '/'));
      if (target.id !== null && posix.normalize(there.directory) !== asked) rereadNodeProjects?.(target.id);
      return result;
    }
    running.add(operation);
    try { return await transfer(); } catch (error) {
      if (error instanceof MoveJournalWriteError) {
        throw new IntakeError('move_journal_unavailable', 'Restart this computer to recover the session move', 503);
      }
      if (current.job.phase === 'commit') throw moving('The destination is confirmed. The move will finish when both computers are available.');
      try { await settle(operation, current.job); } catch {
        throw moving('The move could not finish. It will be rolled back when both computers are available.');
      }
      throw error;
    } finally {
      running.delete(operation);
      schedule();
    }
  };
  return {
    plan, recover, move,
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
    },
  };
};
