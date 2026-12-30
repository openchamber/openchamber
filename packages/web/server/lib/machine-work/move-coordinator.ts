import crypto from 'node:crypto';
import path from 'node:path';

import { z } from 'zod';

import { areRemoteMachineFilesBlocked, areRemoteMachinesBlocked, REMOTE_MACHINE_FILES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { createMachineFileSeal, machineFileKeyProof, machineFileKeySchema } from '../node-self/file-seal.js';
import { NODE_SESSION_MOVE_WORKTREE_CAPABILITY } from '../node-self/status.js';
import type { RelayIdentity } from '../relay/identity.js';
import type { PrepareMachineFileSeal } from '../nodes/file-sealing.js';
import { nodeKeyOf } from '../nodes/paths.js';
import type { JsonValue } from '../shared/json-values.js';
import { IntakeError, type MoveDestination, type prepareSchema } from './intake.js';
import { MOVE_PEER_ROUTE, movePlanSourceSchema, moveProjectsSchema, moveSnapshotSchema, moveTargetProjectsSchema, type MovePeerRequest } from './move-participant.js';
import { newSessionId, rewriteExport } from './move-session.js';
import { MoveJournalWriteError, type MoveJob, type MovedSessions } from './moved-sessions.js';
import { answerCode, answerError, callNodeJson, type RequestNode } from './node-call.js';
import { digestMoveData, MOVE_TRANSCRIPT_BYTES, MOVE_WIRE_BYTES, movePurpose, moveReceiptSchema, sealedMoveSchema, signMoveEnvelope, verifyMoveEnvelope } from './move-security.js';

export type MoveMachine = { id: string | null; name: string };
const okSchema = z.object({ ok: z.literal(true) });
const directorySchema = z.object({ directory: z.string() });
const timeoutMs = 10 * 60_000;

type PlannedCheckout = z.infer<typeof moveProjectsSchema>[number] | z.infer<typeof moveTargetProjectsSchema>[number];

const assertExistingCheckoutUsable = (checkout: PlannedCheckout, branch: string | null) => {
  if (!branch || !('holder' in checkout)) return;
  const { holder, branchDiverged, branchClash } = checkout;
  if (holder?.dirty && !holder.headMatchesCommit) {
    throw new IntakeError('checkout_dirty', `${branch} is checked out at ${holder.directory} with changes of its own; commit or stash them there first`);
  }
  if (holder?.diverged) throw new IntakeError('branch_diverged', `${branch} at ${holder.directory} went another way than this commit; it is left as it is`);
  if (branchDiverged) throw new IntakeError('branch_diverged', `${branch} there went another way than this commit; it is left as it is`);
  if (branchClash) throw new IntakeError('branch_name_conflict', `${branch} conflicts with another branch name there`);
};

export function createMoveCoordinator({ journal, requestNode, local, prepareMachineFileSeal, getRelayIdentity, openMachineFilePayload, nodeServerId, targetCapabilities = async () => [], rereadNodeProjects, logger = console }: {
  journal: MovedSessions;
  requestNode: RequestNode;
  local: (request: JsonValue) => Promise<JsonValue>;
  prepareMachineFileSeal: PrepareMachineFileSeal;
  getRelayIdentity: () => Promise<RelayIdentity>;
  openMachineFilePayload: (sealed: string, purpose: string) => Promise<JsonValue>;
  nodeServerId: (id: string) => Promise<string | null>;
  targetCapabilities?: ((id: string) => Promise<readonly string[] | null>) | undefined;
  rereadNodeProjects?: ((id: string) => void) | undefined;
  logger?: Pick<Console, 'warn'>;
}) {
  const running = new Set<string>();
  let recovery: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  async function call<T>(nodeId: string | null, input: MovePeerRequest, schema: z.ZodType<T>): Promise<T> {
    const identity = await getRelayIdentity();
    const remoteId = nodeId === null ? identity.serverId : await nodeServerId(nodeId);
    if (!remoteId) throw new IntakeError('node_not_found', 'There is no such machine', 404);
    const wire = signMoveEnvelope(identity, remoteId, 'request', input);
    let response: JsonValue;
    if (nodeId === null) response = await local(wire);
    else {
      const answer = await callNodeJson(requestNode, nodeId, 'POST', MOVE_PEER_ROUTE, wire, {
        timeoutMs, answerLimit: input.action === 'capture' ? MOVE_WIRE_BYTES : undefined,
      });
      if (answer.status < 200 || answer.status >= 300) {
        const code = answerCode(answer);
        if (answer.status === 404 && code === 'machine_refused') throw new IntakeError('insecure_route', 'Update OpenChamber on both computers before moving a session', 409);
        throw new IntakeError(code, answerError(answer), answer.status);
      }
      response = answer.body;
    }
    const raw = verifyMoveEnvelope(response, remoteId, identity.serverId, digestMoveData(input));
    const parsed = schema.safeParse(raw);
    if (!parsed.success) throw new IntakeError('machine_refused', 'The machine did not confirm the move step', 502);
    return parsed.data;
  }

  const supportsWorktree = async (target: MoveMachine) => {
    if (target.id === null) return true;
    const capabilities = await targetCapabilities(target.id);
    if (capabilities === null) throw new IntakeError('machine_unreachable', `Could not reach ${target.name}`, 502);
    return capabilities.includes(NODE_SESSION_MOVE_WORKTREE_CAPABILITY);
  };

  const plan = async (source: MoveMachine, target: MoveMachine, sessionId: string) => {
    const [details, worktreeSupported] = await Promise.all([
      call(source.id, { action: 'plan', sessionId }, movePlanSourceSchema),
      supportsWorktree(target),
    ]);
    const checkouts = worktreeSupported
      ? await call(target.id, { action: 'plan-target', identity: details.identity, branch: details.branch, commit: details.commit }, moveTargetProjectsSchema)
      : await call(target.id, { action: 'projects', identity: details.identity }, moveProjectsSchema);
    return {
      ...details,
      needsPush: !details.onRemote,
      canPush: !details.onRemote && details.branch !== null,
      worktreeSupported,
      checkouts,
    };
  };

  const prepare = async (target: MoveMachine, snapshot: z.infer<typeof moveSnapshotSchema>, projectDirectory: string, destination: MoveDestination, operation: string, copyId: string, seal: Awaited<ReturnType<PrepareMachineFileSeal>>) => {
    const { state, identity } = snapshot;
    const checkout: z.infer<typeof prepareSchema> = {
      directory: projectDirectory, branch: state.branch, commit: state.commit,
      patch: state.patch || null,
      untracked: state.untracked,
    };
    if (destination === 'worktree') checkout.destination = destination;
    const payload = await seal({ identity, checkout }, movePurpose('prepare', operation));
    return call(target.id, { action: 'prepare', operation, sessionId: copyId, ...payload }, directorySchema);
  };

  const settle = async (operation: string, job: MoveJob) => {
    const source = { operation, sessionId: job.sessionId };
    const target = { operation, sessionId: job.copyId };
    if (job.phase === 'commit') {
      if (!job.durable) throw new IntakeError('move_proof_invalid', 'The previous build did not confirm that the destination copy was durable', 409);
      journal.confirmDurable();
      const destination = job.source === null ? job.destination : { ...job.destination, nodeId: null, key: null };
      await call(job.source, { action: 'delete-source', ...source, destination }, okSchema);
      await call(job.target, { action: 'publish-target', ...target }, okSchema);
      journal.finishJob(operation, job.destination);
      return { ...job.destination, pushed: job.pushed };
    }
    await call(job.source, { action: 'release-source', ...source }, okSchema);
    if (job.phase === 'staging') await call(job.target, { action: 'discard-target', ...target }, okSchema);
    journal.finishJob(operation);
    return null;
  };

  const recover = async () => {
    if (areRemoteMachinesBlocked() || !journal.isWritable()) return;
    await Promise.all(journal.jobs().map(async ([operation, job]) => {
      if (running.has(operation)) return;
      running.add(operation);
      try {
        await settle(operation, job);
        if (job.phase === 'commit' && job.target !== null) rereadNodeProjects?.(job.target);
      } catch (error) {
        logger.warn(`[machine-work] Could not recover session move ${operation}: ${error instanceof IntakeError ? error.code : 'unavailable'}`);
      } finally {
        running.delete(operation);
      }
    }));
  };
  const scheduleRecovery = () => {
    if (closed || recovery || journal.jobs().length === 0) return;
    recovery = setTimeout(() => {
      void recover().finally(() => {
        recovery = null;
        scheduleRecovery();
      });
    }, 15_000).unref();
  };
  scheduleRecovery();

  return {
    plan,
    recover,
    close: () => {
      closed = true;
      if (recovery) clearTimeout(recovery);
    },
    async move(source: MoveMachine, target: MoveMachine, sessionId: string, projectDirectory: string, push: boolean, destination: MoveDestination = 'existing') {
      const busy = () => journal.jobs().some(([, job]) => job.source === source.id && job.sessionId === sessionId);
      if (busy()) {
        throw new IntakeError('session_moving', 'A move of this session is still being recovered');
      }
      const reviewed = await plan(source, target, sessionId);
      const selected = [...reviewed.checkouts].find((entry) => entry.directory === projectDirectory);
      if (!selected) throw new IntakeError('not_a_project', 'Choose a registered checkout of this repository', 404);
      if (destination === 'worktree' && !reviewed.worktreeSupported) {
        throw new IntakeError('needs_update', `Update OpenChamber on ${target.name} to move a session into a new worktree`, 409);
      }
      if (destination === 'existing') assertExistingCheckoutUsable(selected, reviewed.branch);
      const hubIdentity = await getRelayIdentity();
      const seal = target.id ? await prepareMachineFileSeal(target.id, 'session-move') : await createMachineFileSeal(hubIdentity.serverId, machineFileKeySchema.parse(hubIdentity.hostEncPubJwk));
      if (busy()) throw new IntakeError('session_moving', 'This session is already part of a move');
      const operation = crypto.randomUUID();
      const copyId = newSessionId();
      const base = { source: source.id, target: target.id, sessionId, copyId };
      let job: MoveJob = { ...base, phase: 'locking' };
      running.add(operation);
      try {
        journal.saveJob(operation, job);
        const capture = await call(source.id, { action: 'capture', operation, sessionId, push, hubProof: JSON.stringify(machineFileKeyProof(hubIdentity)) }, sealedMoveSchema);
        const snapshot = moveSnapshotSchema.parse(await openMachineFilePayload(capture.sealed, movePurpose('capture', operation)));
        if (snapshot.state.untracked.length > 0 && areRemoteMachineFilesBlocked()) throw new IntakeError('enterprise_mode', REMOTE_MACHINE_FILES_BLOCKED_ERROR, 403);
        const staging: MoveJob = { ...base, phase: 'staging' };
        journal.saveJob(operation, staging);
        job = staging;
        const checkout = await prepare(target, snapshot, projectDirectory, destination, operation, copyId, seal);
        const directory = path.posix.join(checkout.directory, snapshot.relative);
        const moves: [string, string][] = [[snapshot.state.checkout, checkout.directory]];
        if (snapshot.state.projectRoot !== snapshot.state.checkout) moves.push([snapshot.state.projectRoot, projectDirectory]);
        const at = Date.now();
        const rewritten = rewriteExport(snapshot.exported, moves, copyId, {
          operation, serverId: snapshot.origin.serverId, label: snapshot.origin.label, sessionId, directory: snapshot.exported.info.location?.directory ?? snapshot.state.checkout, at,
        });
        const payload = { ...rewritten, location: { directory } };
        if (Buffer.byteLength(JSON.stringify(payload)) > MOVE_TRANSCRIPT_BYTES) throw new IntakeError('move_transcript_too_large', 'The session history exceeds the 32 MiB move limit', 413);
        const sealed = await seal(payload, movePurpose('stage', operation));
        const receipt = await call(target.id, { action: 'stage', operation, sessionId: copyId, ...sealed }, moveReceiptSchema);
        if (receipt.operation !== operation || receipt.sessionId !== copyId || receipt.digest !== digestMoveData(payload)) {
          throw new IntakeError('move_proof_invalid', 'The session move could not verify the imported history', 409);
        }
        await call(source.id, { action: 'validate', operation, sessionId, digest: snapshot.digest }, okSchema);
        const commit: MoveJob = {
          ...base, phase: 'commit', durable: true, pushed: !snapshot.state.onRemote,
          destination: { nodeId: target.id, machine: target.name, sessionId: copyId, directory, key: target.id ? nodeKeyOf(target.id, directory) : directory, at },
        };
        journal.saveJob(operation, commit);
        job = commit;
        const result = await settle(operation, commit);
        if (target.id !== null && path.posix.normalize(checkout.directory) !== path.posix.normalize(projectDirectory.replace(/\\/g, '/'))) {
          rereadNodeProjects?.(target.id);
        }
        return result;
      } catch (error) {
        if (error instanceof MoveJournalWriteError) throw new IntakeError('move_journal_unavailable', 'Restart this computer to recover the session move', 503);
        if (job.phase === 'commit') throw new IntakeError('session_moving', 'The destination is confirmed. The move will finish when both computers are available.', 503);
        try {
          await settle(operation, job);
        } catch {
          throw new IntakeError('session_moving', 'The move could not finish. It will be rolled back when both computers are available.', 503);
        }
        throw error;
      } finally {
        running.delete(operation);
        scheduleRecovery();
      }
    },
  };
}
