import crypto from 'node:crypto';
import path from 'node:path';

import { z } from 'zod';

import { areRemoteMachineFilesBlocked, areRemoteMachinesBlocked, REMOTE_MACHINE_FILES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { createMachineFileSeal, machineFileKeyProof, machineFileKeySchema } from '../node-self/file-seal.js';
import type { RelayIdentity } from '../relay/identity.js';
import type { PrepareMachineFileSeal } from '../nodes/file-sealing.js';
import { nodeKeyOf } from '../nodes/paths.js';
import type { JsonValue } from '../shared/json-values.js';
import { IntakeError } from './intake.js';
import { MOVE_PEER_ROUTE, movePlanSourceSchema, moveProjectsSchema, moveSnapshotSchema, type MovePeerRequest } from './move-participant.js';
import { newSessionId, rewriteExport } from './move-session.js';
import { MoveJournalWriteError, type MoveJob, type MovedSessions } from './moved-sessions.js';
import { answerCode, answerError, callNodeJson, type RequestNode } from './node-call.js';
import { digestMoveData, MOVE_TRANSCRIPT_BYTES, MOVE_WIRE_BYTES, movePurpose, moveReceiptSchema, sealedMoveSchema, signMoveEnvelope, verifyMoveEnvelope } from './move-security.js';

export type MoveMachine = { id: string | null; name: string };
const okSchema = z.object({ ok: z.literal(true) });
const directorySchema = z.object({ directory: z.string() });
const timeoutMs = 10 * 60_000;

export function createMoveCoordinator({ journal, requestNode, local, prepareMachineFileSeal, getRelayIdentity, openMachineFilePayload, nodeServerId, logger = console }: {
  journal: MovedSessions;
  requestNode: RequestNode;
  local: (request: JsonValue) => Promise<JsonValue>;
  prepareMachineFileSeal: PrepareMachineFileSeal;
  getRelayIdentity: () => Promise<RelayIdentity>;
  openMachineFilePayload: (sealed: string, purpose: string) => Promise<JsonValue>;
  nodeServerId: (id: string) => Promise<string | null>;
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

  const plan = async (source: MoveMachine, target: MoveMachine, sessionId: string) => {
    const details = await call(source.id, { action: 'plan', sessionId }, movePlanSourceSchema);
    const checkouts = await call(target.id, { action: 'projects', identity: details.identity }, moveProjectsSchema);
    return {
      ...details,
      needsPush: !details.onRemote,
      canPush: !details.onRemote && details.branch !== null,
      checkouts,
    };
  };

  const prepare = async (target: MoveMachine, snapshot: z.infer<typeof moveSnapshotSchema>, projectDirectory: string, operation: string, copyId: string, seal: Awaited<ReturnType<PrepareMachineFileSeal>>) => {
    const { state, identity } = snapshot;
    const payload = await seal({
      identity, checkout: {
        directory: projectDirectory, branch: state.branch, commit: state.commit,
        patch: state.patch || null,
        untracked: state.untracked,
      },
    }, movePurpose('prepare', operation));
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
    async move(source: MoveMachine, target: MoveMachine, sessionId: string, projectDirectory: string, push: boolean) {
      const busy = () => journal.jobs().some(([, job]) => job.source === source.id && job.sessionId === sessionId);
      if (busy()) {
        throw new IntakeError('session_moving', 'A move of this session is still being recovered');
      }
      const reviewed = await plan(source, target, sessionId);
      if (!reviewed.checkouts.some((entry) => entry.directory === projectDirectory)) throw new IntakeError('not_a_project', 'Choose a registered checkout of this repository', 404);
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
        const checkout = await prepare(target, snapshot, projectDirectory, operation, copyId, seal);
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
        return await settle(operation, commit);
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
