import crypto from 'node:crypto';
import path from 'node:path';

import { z } from 'zod';

import { areRemoteMachinesBlocked } from '../enterprise-mode.js';
import { failureCode } from '../nodes/errors.js';
import type { PrepareMachineFileSeal } from '../nodes/file-sealing.js';
import { nodeKeyOf } from '../nodes/paths.js';
import type { JsonValue } from '../shared/json-values.js';
import { IntakeError } from './intake.js';
import { MOVE_FILES_PURPOSE, MOVE_PEER_ROUTE, movePlanSourceSchema, moveProjectsSchema, moveSnapshotSchema, type MovePeerRequest } from './move-participant.js';
import { newSessionId, rewriteExport } from './move-session.js';
import type { MoveJob, MovedSessions } from './moved-sessions.js';
import { answerCode, answerError, callNodeJson, type RequestNode } from './node-call.js';

export type MoveMachine = { id: string | null; name: string; secure: boolean };
const okSchema = z.object({ ok: z.literal(true) });
const directorySchema = z.object({ directory: z.string() });
const timeoutMs = 10 * 60_000;

export function createMoveCoordinator({ journal, requestNode, local, prepareMachineFileSeal, logger = console }: {
  journal: MovedSessions;
  requestNode: RequestNode;
  local: (request: MovePeerRequest) => Promise<JsonValue>;
  prepareMachineFileSeal: PrepareMachineFileSeal;
  logger?: Pick<Console, 'warn'>;
}) {
  const running = new Set<string>();
  let recovery: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  async function call<T>(nodeId: string | null, input: MovePeerRequest, schema: z.ZodType<T>, requireSecureRoute = false): Promise<T> {
    let raw: JsonValue;
    if (nodeId === null) raw = await local(input);
    else {
      const answer = await callNodeJson(requestNode, nodeId, 'POST', MOVE_PEER_ROUTE, input, { timeoutMs, requireSecureRoute });
      if (answer.status < 200 || answer.status >= 300) throw new IntakeError(answerCode(answer), answerError(answer), answer.status);
      raw = answer.body;
    }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) throw new IntakeError('machine_refused', 'The machine did not confirm the move step', 502);
    return parsed.data;
  }

  const plan = async (source: MoveMachine, target: MoveMachine, sessionId: string) => {
    const details = await call(source.id, { action: 'plan', sessionId }, movePlanSourceSchema);
    const checkouts = await call(target.id, { action: 'projects', identity: details.identity }, moveProjectsSchema);
    const canSendFiles = !target.id || details.newFiles.length === 0 || await prepareMachineFileSeal(target.id).then(() => true, (error) => {
      if (failureCode(error) === 'insecure_route') return false;
      throw error;
    });
    return {
      ...details,
      needsPush: !details.onRemote,
      canPush: !details.onRemote && details.branch !== null,
      routeIsSecure: source.secure && canSendFiles,
      sourceRouteIsSecure: source.secure,
      checkouts,
    };
  };

  const prepare = async (target: MoveMachine, snapshot: z.infer<typeof moveSnapshotSchema>, projectDirectory: string) => {
    const { state, identity } = snapshot;
    const seal = target.id && state.untracked.length > 0 ? await prepareMachineFileSeal(target.id) : null;
    const payload = seal ? await seal(state.untracked, MOVE_FILES_PURPOSE) : {};
    return call(target.id, {
      action: 'prepare', identity, checkout: {
        directory: projectDirectory, branch: state.branch, commit: state.commit,
        patch: state.patch ? Buffer.from(state.patch).toString('base64') : null,
        untracked: seal ? [] : state.untracked,
      },
      ...payload,
    }, directorySchema);
  };

  const settle = async (operation: string, job: MoveJob) => {
    const source = { operation, sessionId: job.sessionId };
    const target = { operation, sessionId: job.copyId };
    if (job.phase === 'commit') {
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
    if (areRemoteMachinesBlocked()) return;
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
      if (reviewed.newFiles.length > 0 && !source.secure) throw new IntakeError('insecure_route', 'New files need a private route from the source. Connect over HTTPS, SSH or the relay.');
      if (reviewed.newFiles.length > 0 && !reviewed.routeIsSecure && target.id) await prepareMachineFileSeal(target.id);
      if (busy()) throw new IntakeError('session_moving', 'This session is already part of a move');
      const operation = crypto.randomUUID();
      const copyId = newSessionId();
      const base = { source: source.id, target: target.id, sessionId, copyId };
      let job: MoveJob = { ...base, phase: 'locking' };
      journal.saveJob(operation, job);
      running.add(operation);
      try {
        const filesAllowed = reviewed.newFiles.length > 0;
        const snapshot = await call(source.id, { action: 'capture', operation, sessionId, push, filesAllowed }, moveSnapshotSchema, filesAllowed);
        const checkout = await prepare(target, snapshot, projectDirectory);
        const directory = path.posix.join(checkout.directory, snapshot.relative);
        const moves: [string, string][] = [[snapshot.state.checkout, checkout.directory]];
        if (snapshot.state.projectRoot !== snapshot.state.checkout) moves.push([snapshot.state.projectRoot, projectDirectory]);
        const at = Date.now();
        const payload = rewriteExport(snapshot.exported, moves, copyId, {
          operation, serverId: snapshot.origin.serverId, label: snapshot.origin.label, sessionId, directory: snapshot.exported.info.location?.directory ?? snapshot.state.checkout, at,
        });
        const staging: MoveJob = { ...base, phase: 'staging' };
        journal.saveJob(operation, staging);
        job = staging;
        await call(target.id, { action: 'stage', operation, sessionId: copyId, payload: { ...payload, location: { directory } } }, okSchema);
        await call(source.id, { action: 'validate', operation, sessionId, digest: snapshot.digest }, okSchema);
        const commit: MoveJob = {
          ...base, phase: 'commit', pushed: !snapshot.state.onRemote,
          destination: { nodeId: target.id, machine: target.name, sessionId: copyId, directory, key: target.id ? nodeKeyOf(target.id, directory) : directory, at },
        };
        journal.saveJob(operation, commit);
        job = commit;
        return await settle(operation, commit);
      } catch (error) {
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
