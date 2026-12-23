import { sameSchedule } from './next-run.js';
import path from 'node:path';
import { z } from 'zod';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { asNonEmptyString } from '../shared/guards.js';
import { isString } from '../shared/object-guards.js';
import { sessionParentId } from '../session-lineage.js';
import { expandSnippets } from '../snippets/snippets.js';
import type { OpenCode } from '@opencode/client';
import type { ScheduledTask, ScheduledTaskConfig, ScheduledTaskInput, ScheduledTaskStatePatch, ScheduledTaskStatus, SessionProject } from '../projects/contracts.js';
import type { createMessageQueueRuntime } from '../message-queue/runtime.js';
import type { createChatsScope } from './chats-scope.js';
import type { resolvePrimaryWorktreeRoot } from '../git/service.js';
import type { createOpenCodeLifecycleRuntime } from '../opencode/lifecycle.js';
import { retryNote, type AdmissionClaim } from './once-delivery.js';
import { checkDigestOf, forgetCheckDigest, isCommandPrompt, runTaskCheck, skipUnchanged, withCheckContext, type RunCheckCommand } from './run-check.js';
import { assertAgentAvailable } from './session-defaults.js';
import type { MayStart } from './start-guard.js';

export interface ExistingSessionDependencies {
  projectConfigRuntime: ScheduledTaskConfig;
  messageQueueRuntime: Pick<ReturnType<typeof createMessageQueueRuntime>, 'enqueue' | 'cancelScheduledTask'>;
  createClient: (directory: string) => Pick<ReturnType<typeof OpenCode.make>, 'session' | 'agent' | 'plugin'>;
  listProjects: () => Promise<SessionProject[]>;
  chatsScope?: ReturnType<typeof createChatsScope> | null;
  resolvePrimaryWorktreeRoot?: typeof resolvePrimaryWorktreeRoot | null;
  sessionArchive?: {
    isArchived: (sessionID: string) => boolean | Promise<boolean>;
    archiveState: (sessionID: string) => Promise<'archived' | 'active' | 'unknown'>;
    unarchiveIf: (sessionID: string, mayRestore: () => Promise<boolean>) => Promise<'restored' | 'refused' | 'failed'>;
  };
  isTrustedDirectory?: ((directory: string) => Promise<boolean>) | undefined;
  waitForOpenCodeReady?: ReturnType<typeof createOpenCodeLifecycleRuntime>['waitForOpenCodeReady'] | null;
  emitTaskRunEvent?: (event: ExistingSessionTaskRunEvent) => void;
  runCheckCommand?: RunCheckCommand | null;
  assertCheckAllowed?: (projectId: string, task: ScheduledTask) => Promise<void>;
}

export interface ExistingSessionTaskRunEvent {
  projectID: string;
  taskID: string;
  status: ScheduledTaskStatus;
  ranAt: number;
  sessionID?: string | undefined;
}

export interface ScheduledTaskProvenance {
  projectId: string;
  taskId: string;
  taskName?: string;
  scheduled?: true;
}

export interface EligibleScheduledTarget {
  sessionId: string;
  directory: string;
}

const hasReadableError = (value: unknown): value is {
  name?: unknown;
  status?: unknown;
  statusCode?: unknown;
  message?: unknown;
} => value !== null && value !== undefined;

const withOrigin = (name: string, prompt: string, checkContext: string | null) => {
  const origin = `Scheduled task "${name}":`;
  return isCommandPrompt(prompt)
    ? { text: prompt, context: [{ kind: 'instruction', text: `${origin} it sent the next message, the user did not type it.` }] }
    : { text: `${origin}\n\n${withCheckContext(prompt, checkContext)}` };
};

const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value);
const isTargetCandidate = (value: unknown): value is { sessionId?: unknown; directory?: unknown } => value !== null && value !== undefined;

export const createExistingSessionTasks = ({ projectConfigRuntime, messageQueueRuntime, createClient, listProjects, chatsScope, resolvePrimaryWorktreeRoot, sessionArchive, waitForOpenCodeReady = null, emitTaskRunEvent, runCheckCommand = null, assertCheckAllowed, isTrustedDirectory }: ExistingSessionDependencies) => {
  const admissions = new Map<string, { cancelled: boolean }>();
  const readTask = async (projectId: string, taskId: string) =>
    (await projectConfigRuntime.listScheduledTasks(projectId)).find((task) => task.id === taskId);

  const ownsDirectory = async (project: SessionProject | undefined, directory: string) => {
    if (!project || !directory) return false;
    if (path.resolve(directory) === path.resolve(project.path)) return true;
    if (!resolvePrimaryWorktreeRoot) return false;
    const owner = await resolvePrimaryWorktreeRoot(directory);
    return Boolean(owner?.root) && path.resolve(owner.root) === path.resolve(project.path);
  };

  const inspectTarget = async (projectId: string, targetSessionId: ScheduledTaskInput['targetSessionId'], allowArchived: boolean) => {
    const parsed = z.string().regex(/^[A-Za-z0-9_-]{4,128}$/).safeParse(targetSessionId);
    if (!parsed.success) {
      throw new OpenChamberControlError('targetSessionId is invalid', 400);
    }
    const assertActive = (archived: boolean) => {
      if (archived && !allowArchived) throw new OpenChamberControlError('Scheduled target is archived', 409);
      return archived;
    };
    const heldInArchive = assertActive(await sessionArchive?.isArchived(parsed.data) === true);
    let session;
    try {
      session = await createClient('').session.get({ sessionID: parsed.data });
    } catch (error) {
      if (hasReadableError(error) && (error.name === 'NotFoundError' || error.status === 404 || error.statusCode === 404)) throw new OpenChamberControlError('Scheduled target not found', 404);
      throw error;
    }
    if (!session?.id) throw new OpenChamberControlError('Scheduled target not found', 404);
    if (session.id !== targetSessionId) throw new OpenChamberControlError('Scheduled target identity mismatch', 409);
    const archived = assertActive(heldInArchive || Boolean(session.time?.archived));
    const projects = await listProjects();
    const project = projects.find((entry) => entry.id === projectId);
    const directory = session.location?.directory;
    if (!directory) throw new OpenChamberControlError('Scheduled target has no directory', 409);
    if (projects.some((entry) => entry.id !== projectId && path.resolve(entry.path) === path.resolve(directory))) {
      throw new OpenChamberControlError('Scheduled target belongs to another project', 409);
    }
    let belongs = false;
    if (chatsScope && projectId === chatsScope.id) belongs = chatsScope.contains(directory);
    else if (project && directory) belongs = await ownsDirectory(project, directory);
    if (!belongs) throw new OpenChamberControlError('Scheduled target is outside the task project', 409);
    if (isTrustedDirectory && !await isTrustedDirectory(directory)) throw new OpenChamberControlError('Trust the scheduled session folder on this machine', 403);
    return { session, directory, archived };
  };

  const validateTarget = (projectId: string, targetSessionId: ScheduledTaskInput['targetSessionId']) => inspectTarget(projectId, targetSessionId, false);

  const assertParentActive = async (session: Awaited<ReturnType<typeof inspectTarget>>['session'], archive: NonNullable<ExistingSessionDependencies['sessionArchive']>) => {
    const parentId = sessionParentId(session);
    if (!parentId) return;
    const parent = await createClient('').session.get({ sessionID: parentId }).catch(() => null);
    const state = parent?.id === parentId ? await archive.archiveState(parentId) : 'unknown';
    if (state === 'archived') throw new OpenChamberControlError('Parent session is archived; child session remains archived', 409);
    if (state !== 'active') throw new OpenChamberControlError('Parent session is missing or could not be read; child session remains archived', 409);
  };

  const restoreTarget = async (projectId: string, sessionId: string, directory: string, mayRestore: () => Promise<boolean>) => {
    const assertSameDirectory = (target: { directory: string }) => {
      if (target.directory !== directory) throw new OpenChamberControlError('Scheduled target moved', 409);
    };
    const archive = sessionArchive;
    const outcome = archive ? await archive.unarchiveIf(sessionId, async () => {
      const target = await inspectTarget(projectId, sessionId, true);
      assertSameDirectory(target);
      if (target.archived) await assertParentActive(target.session, archive);
      return mayRestore();
    }) : 'failed';
    if (outcome === 'refused') return false;
    if (outcome === 'failed') throw new OpenChamberControlError('Scheduled target could not be restored from the archive', 409);
    assertSameDirectory(await validateTarget(projectId, sessionId));
    return mayRestore();
  };

  const listEligibleTargets = async (projectId: string, candidates: unknown[]) => {
    const projects = await listProjects();
    const scopeId = chatsScope ? chatsScope.toStorageID(projectId) : projectId;
    const project = projects.find((entry) => entry.id === scopeId);
    const membership = new Map<string, Promise<boolean>>();
    const belongsToTask = (directory: string) => {
      const key = path.resolve(directory);
      if (!membership.has(key)) {
        membership.set(key, (async () => {
          if (projects.some((entry) => entry.id !== scopeId && path.resolve(entry.path) === key)) return false;
          if (chatsScope && scopeId === chatsScope.id) return chatsScope.contains(directory);
          return project ? ownsDirectory(project, directory) : false;
        })());
      }
      return membership.get(key);
    };
    const eligible: EligibleScheduledTarget[] = [];
    for (const candidate of Array.isArray(candidates) ? candidates : []) {
      const sessionId = asNonEmptyString(isTargetCandidate(candidate) ? candidate.sessionId : undefined);
      const directory = asNonEmptyString(isTargetCandidate(candidate) ? candidate.directory : undefined);
      if (!sessionId || !directory) continue;
      if (await sessionArchive?.isArchived(sessionId)) continue;
      if (await belongsToTask(directory)) eligible.push({ sessionId, directory });
    }
    return eligible;
  };

  const record = async (projectId: string, taskId: string, status: ScheduledTaskStatus, cause?: unknown, lastRunAt?: number, extra: ScheduledTaskStatePatch = {}) => {
    const patch: ScheduledTaskStatePatch = {
      lastStatus: status, lastError: cause || undefined, updatedAt: Date.now(), ...extra,
    };
    if (lastRunAt !== undefined) patch.lastRunAt = lastRunAt;
    const result = await projectConfigRuntime.updateScheduledTaskState(projectId, taskId, patch);
    emitTaskRunEvent?.({ projectID: projectId, taskID: taskId, status, ranAt: Date.now(), sessionID: result.task?.state?.lastSessionId });
    return result.task;
  };

  const run = async (projectId: string, task: ScheduledTask, reason: 'manual' | 'scheduled', scheduledFor?: number, claimed: AdmissionClaim = {}, mayStart?: MayStart, restoreArchived = false) => {
    const triggeredAt = Date.now();
    const key = `${projectId}:${task.id}`;
    if (admissions.has(key)) {
      try {
        await record(projectId, task.id, 'skipped', 'task is already queued');
      } catch (persistError) {
        console.warn('[scheduled-tasks] admission failure state write failed:', hasReadableError(persistError) ? persistError.message : undefined);
      }
      return { ok: false, queued: true, error: 'task is already queued' };
    }
    const admission = { cancelled: false };
    admissions.set(key, admission);
    const scheduled = reason === 'scheduled';
    const canAdmit = (candidate: ScheduledTask) => !admission.cancelled
      && candidate.targetSessionId === task.targetSessionId && (!scheduled || candidate.enabled);
    const readCurrent = async () => {
      if (mayStart && !await mayStart()) return null;
      const current = await readTask(projectId, task.id);
      return current !== undefined && canAdmit(current) ? current : null;
    };
    let admitted = false;
    try {
      if (scheduled) {
        const canClaim = (candidate: ScheduledTask) => {
          if (!canAdmit(candidate) || !sameSchedule(candidate, task)) return false;
          const { lastScheduledFor, sendRetry } = candidate.state;
          if (isFiniteNumber(lastScheduledFor) && (!isFiniteNumber(scheduledFor) || Math.abs(lastScheduledFor - scheduledFor) <= 5_000)) return false;
          if (!claimed.sendRetry) return true;
          const attempts = sendRetry?.due === claimed.sendRetry.due ? sendRetry.attempts : 0;
          return claimed.sendRetry.attempts === attempts + 1;
        };
        const claim = await projectConfigRuntime.updateScheduledTaskStateIf(projectId, task.id, canClaim,
          { lastScheduledFor: scheduledFor, waitingForFolder: undefined, nextRunAt: undefined, ...claimed });
        if (!claim.updated) return { ok: false, skipped: true, task: claim.task };
        if (claim.task) task = claim.task;
      }
      if (waitForOpenCodeReady) {
        await waitForOpenCodeReady(10_000, 250);
      }
      if (admission.cancelled) return { ok: false, skipped: true };
      const { session, directory, archived } = await inspectTarget(projectId, task.targetSessionId, restoreArchived);
      if (!await readCurrent()) return { ok: false, skipped: true };
      let checkContext: string | null = null;
      let lastCheckDigest: string | undefined;
      if (task.execution.check) {
        if (!runCheckCommand) throw new OpenChamberControlError('Scheduled task checks are unavailable on this server', 503);
        await assertCheckAllowed?.(projectId, task);
        if (admission.cancelled) return { ok: false, skipped: true };
        const found = await runTaskCheck(runCheckCommand, task.execution.check, directory);
        const current = await readCurrent();
        if (!current) return { ok: false, skipped: true };
        const check = skipUnchanged(found, task, current.state.lastCheckDigest);
        if (check.kind === 'skip') {
          const updated = await record(projectId, task.id, 'skipped', check.reason, triggeredAt, forgetCheckDigest(check));
          return { ok: false, status: 'skipped' as const, error: check.reason, task: updated };
        }
        if (check.kind === 'error') throw new OpenChamberControlError(check.reason, 422);
        checkContext = check.context;
        lastCheckDigest = checkDigestOf(task, check.output);
      }
      if (archived && !await restoreTarget(projectId, session.id, directory, async () => await readCurrent() !== null)) {
        return { ok: false, skipped: true };
      }
      const sendConfig = task.execution.useDefaults ? {} : {
        providerID: task.execution.providerID, modelID: task.execution.modelID,
        agent: task.execution.agent, variant: task.execution.variant,
      };
      const scheduledTask: ScheduledTaskProvenance = { projectId, taskId: task.id, taskName: task.name };
      if (scheduled) scheduledTask.scheduled = true;
      const expanded = expandSnippets(task.execution.prompt, directory);
      await messageQueueRuntime.enqueue(task.targetSessionId, directory, {
        content: task.execution.prompt,
        ...withOrigin(task.name, expanded, checkContext),
        sendConfig, scheduledTask,
      });
      admitted = true;
      const admittedState: ScheduledTaskStatePatch = {
        lastRunAt: triggeredAt, lastStatus: 'queued', lastError: undefined, sendRetry: undefined, lastCheckDigest,
        lastSessionId: task.targetSessionId, updatedAt: Date.now(),
      };
      if (claimed.sendRetry) {
        admittedState.lastScheduledFor = scheduledFor;
        admittedState.nextRunAt = undefined;
      }
      const result = await projectConfigRuntime.updateScheduledTaskStateIf(projectId, task.id, canAdmit, admittedState, {
        resolvePatch: (stored) => {
          if (sameSchedule(stored, task)) return admittedState;
          const outcome = { ...admittedState };
          delete outcome.lastScheduledFor;
          delete outcome.nextRunAt;
          delete outcome.sendRetry;
          return outcome;
        },
      });
      if (!result.updated || admission.cancelled) {
        await messageQueueRuntime.cancelScheduledTask(projectId, task.id);
        return { ok: false, skipped: true };
      }
      emitTaskRunEvent?.({ projectID: projectId, taskID: task.id, status: 'queued', ranAt: Date.now(), sessionID: task.targetSessionId });
      return { ok: true, task: result.task, sessionID: task.targetSessionId, directory };
    } catch (error) {
      if (admitted) await messageQueueRuntime.cancelScheduledTask(projectId, task.id);
      if (admission.cancelled) return { ok: false, skipped: true };
      const queued = hasReadableError(error) && error.status === 409 && error.message === 'task is already queued';
      let updated: ScheduledTask | null = task;
      try {
        if (!hasReadableError(error)) throw new TypeError(`Cannot read properties of ${error} (reading 'message')`);
        updated = await record(projectId, task.id, queued ? 'skipped' : 'failed', error.message, triggeredAt);
      } catch (persistError) {
        console.warn('[scheduled-tasks] admission failure state write failed:', hasReadableError(persistError) ? persistError.message : undefined);
      }
      if (!hasReadableError(error)) throw new TypeError(`Cannot read properties of ${error} (reading 'message')`);
      return { ok: false, queued, error: error.message, statusCode: error.statusCode ?? error.status, task: updated };
    } finally {
      admissions.delete(key);
    }
  };

  const beforeSend = async (sessionId: string, directory: string, item: { scheduledTask: ScheduledTaskProvenance; sendConfig: { agent?: string | undefined } }) => {
    const { projectId, taskId, scheduled } = item.scheduledTask;
    const assertCurrent = async () => {
      const task = await readTask(projectId, taskId);
      if (!task || task.targetSessionId !== sessionId) throw new OpenChamberControlError('Scheduled task target changed or was removed', 409);
      if (scheduled && !task.enabled) throw new OpenChamberControlError('Scheduled task is paused', 409);
    };
    const assertTarget = async () => {
      const target = await validateTarget(projectId, sessionId);
      if (target.directory !== directory) throw new OpenChamberControlError('Scheduled target moved', 409);
    };
    await assertCurrent();
    await assertTarget();
    if (item.sendConfig.agent) {
      try {
        await assertAgentAvailable(createClient(directory), item.sendConfig.agent);
      } finally {
        await assertTarget();
      }
    }
    await assertCurrent();
  };

  return {
    validateTarget, listEligibleTargets, run, beforeSend,
    pendingAdmissions: () => admissions.size,
    result: ({ projectId, taskId }: ScheduledTaskProvenance, status: ScheduledTaskStatus, cause?: unknown) => record(projectId, taskId, status, status === 'queued' && cause ? retryNote(String(cause)) : cause, undefined,
      status === 'failed' || status === 'cancelled' ? { lastCheckDigest: undefined } : {}),
    cancel: (projectId: string, taskId: ScheduledTaskInput['id']) => {
      const admission = isString(taskId) ? admissions.get(`${projectId}:${taskId}`) : undefined;
      if (admission) admission.cancelled = true;
      return messageQueueRuntime.cancelScheduledTask(projectId, taskId);
    },
  };
};
