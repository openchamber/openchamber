import { asNonEmptyString, isBoolean, isString } from '../shared/guards.js';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { directoryReachability } from '../directory-reachability/index.js';
import { discoverLoopFiles, loopFingerprint, parseLoopDefinition, setLoopFileEnabled } from './loops.js';
import { personalLoopNeedsApproval, withLoopFileWriteLock } from './personal-loop-files.js';
import type { resolvePrimaryWorktreeRoot as resolveGitWorktreeRoot } from '../git/service.js';
import type { ScheduledTask, ScheduledTaskInput, ScheduledTaskStore, ScheduledTaskWriteOptions, SessionProject } from '../projects/contracts.js';
import type { createProjectConfigRuntime } from '../projects/project-config.js';
import { assertTaskTextWithinLimits } from '../projects/task-text-limits.js';
import type { createChatsScope } from './chats-scope.js';
import type { createScheduledTasksRuntime, ScheduledTaskRunResult } from './runtime.js';

interface ScheduledTaskSettings {
  projects?: unknown;
}

type Scheduler = ReturnType<typeof createScheduledTasksRuntime>;
type ProjectConfig = ReturnType<typeof createProjectConfigRuntime>;

export interface ScheduledTaskServiceDependencies {
  readSettingsFromDiskMigrated: () => Promise<ScheduledTaskSettings | null>;
  sanitizeProjects: (projects: ScheduledTaskSettings['projects']) => SessionProject[];
  projectConfigRuntime: Pick<ScheduledTaskStore, 'listScheduledTasks' | 'upsertScheduledTask'> & Pick<ProjectConfig, 'deleteScheduledTask' | 'setLoopApproval' | 'ownsScheduledTask'>;
  scheduledTasksRuntime: Pick<Scheduler, 'syncProject' | 'validateTarget' | 'cancelWaitingPrompt' | 'runNow'> & Partial<Pick<Scheduler, 'getStatus'>>;
  chatsScope?: ReturnType<typeof createChatsScope> | null;
  resolvePrimaryWorktreeRoot?: typeof resolveGitWorktreeRoot | null;
  readModelCatalog?: ((directory: string) => Promise<(ModelCatalogEntry | null | undefined)[]>) | null;
}

export type ScheduledTaskSaveHint = { origin?: 'user'; basedOn?: ScheduledTask; fromHub?: boolean; recheck?: () => Promise<void> };
export type ScheduledTaskRunHint = ScheduledTaskSaveHint & { restoreArchived?: boolean };

const savedSettings = (task: ScheduledTask) => ({ ...task, state: undefined, loopApproval: undefined });

interface ModelCatalogEntry {
  providerID?: unknown;
  id?: unknown;
  modelID?: unknown;
}

export interface ScheduledTaskRunResponse {
  task: ScheduledTaskRunResult['task'];
  sessionId: ScheduledTaskRunResult['sessionID'];
  persistError?: string;
  directory?: string;
  skipped?: string;
}

interface ProjectSelector {
  projectId?: SessionProject['id'] | undefined;
  directory?: SessionProject['path'] | undefined;
}

interface NamedExecution {
  providerID?: unknown;
  modelID?: unknown;
  useDefaults?: unknown;
}

const isTaskInput = (value: unknown): value is ScheduledTaskInput => Boolean(value) && typeof value === 'object';
const hasReadableExecution = (value: unknown): value is NamedExecution => value !== null && value !== undefined;
const readExecutionField = (value: ScheduledTaskInput['execution'], key: keyof NamedExecution) => (
  hasReadableExecution(value) ? value[key] : undefined
);
const hasStatusReader = (value: Scheduler['getStatus'] | undefined): value is Scheduler['getStatus'] => typeof value === 'function';
const hasLoopFile = (task: ScheduledTask): task is ScheduledTask & { loopFile: string } => Boolean(task.loopFile);

const samePath = (a: string, b: string) => a && b && path.resolve(a) === path.resolve(b);

const isRepositoryLoop = (projectPath: string, loopFile: string) => discoverLoopFiles(projectPath)
  .some((entry) => entry.scope === 'project' && entry.filePath === loopFile);

export const createScheduledTaskService = (dependencies: ScheduledTaskServiceDependencies) => {
  const {
    readSettingsFromDiskMigrated,
    sanitizeProjects,
    projectConfigRuntime,
    scheduledTasksRuntime,
    chatsScope = null,
    resolvePrimaryWorktreeRoot = null,
    readModelCatalog = null,
  } = dependencies;

  const listProjects = async () => {
    const settings = await readSettingsFromDiskMigrated();
    return sanitizeProjects(settings?.projects || []);
  };

  const findProjectByID = async (projectID: string | null) => {
    const requested = asNonEmptyString(projectID);
    if (!requested) throw new OpenChamberControlError('projectId is required', 400);
    const normalized = chatsScope ? chatsScope.toStorageID(requested) : requested;
    const projects = await listProjects();
    const project = projects.find((entry) => entry.id === normalized) || null;
    if (project) return project;
    if (chatsScope && normalized === chatsScope.id) return { id: chatsScope.id, path: chatsScope.root };
    throw new OpenChamberControlError('Project not found', 404);
  };

  const resolveProjectID = async ({ projectId, directory }: ProjectSelector = {}) => {
    const requestedProjectID = asNonEmptyString(projectId);
    const requestedDirectory = asNonEmptyString(directory);
    if (requestedProjectID && requestedDirectory) {
      throw new OpenChamberControlError('Provide only one of projectId or directory', 400);
    }
    if (requestedProjectID) {
      return (await findProjectByID(requestedProjectID)).id;
    }
    if (!requestedDirectory) throw new OpenChamberControlError('projectId or directory is required', 400);
    const resolvedDirectory = path.resolve(requestedDirectory);
    const projects = await listProjects();
    const project = projects.find((entry) => samePath(entry.path, resolvedDirectory));
    if (project) return project.id;
    if (chatsScope?.contains(resolvedDirectory)) return chatsScope.id;
    if (resolvePrimaryWorktreeRoot) {
      try {
        const primaryRoot = asNonEmptyString((await resolvePrimaryWorktreeRoot(resolvedDirectory))?.root);
        if (primaryRoot && !samePath(primaryRoot, resolvedDirectory)) {
          const owner = projects.find((entry) => samePath(entry.path, primaryRoot));
          if (owner) return owner.id;
        }
      } catch {
        void 0;
      }
    }
    throw new OpenChamberControlError(`Project not found for directory: ${resolvedDirectory}`, 404);
  };

  const resolveExecutionDirectory = async (projectID: string | null, targetSessionId: ScheduledTaskInput['targetSessionId'], { tolerateMissingTarget = false } = {}) => {
    const project = await findProjectByID(projectID);
    if (targetSessionId) {
      try {
        return (await scheduledTasksRuntime.validateTarget(project.id, targetSessionId)).directory;
      } catch (error) {
        if (!tolerateMissingTarget) throw error;
        return null;
      }
    }
    return project.path;
  };

  const assertPeerAccess = async (projectID: string, taskId: string | null, targetSessionId: ScheduledTaskInput['targetSessionId'], trusted?: ((directory: string) => Promise<boolean>) | null) => {
    const { path } = await findProjectByID(projectID);
    if (!await trusted?.(path)) throw new OpenChamberControlError('Trust this project on the selected machine before using its scheduler', 403);
    const task = taskId ? (await projectConfigRuntime.listScheduledTasks(projectID)).find((entry) => entry.id === taskId) : null;
    if (task && !projectConfigRuntime.ownsScheduledTask(task)) throw new OpenChamberControlError('This task belongs to another machine', 409);
    const session = targetSessionId === undefined ? task?.targetSessionId : targetSessionId;
    if (session) {
      const directory = await resolveExecutionDirectory(projectID, session);
      if (!directory || !await trusted?.(directory)) throw new OpenChamberControlError('Trust the scheduled session folder on the selected machine', 403);
    }
  };

  const assertNamedModelKnown = async (projectID: string, task: Pick<ScheduledTaskInput, 'execution' | 'targetSessionId'>, previous?: ScheduledTask | null, resolvedDirectory?: string) => {
    const providerID = asNonEmptyString(readExecutionField(task?.execution, 'providerID'));
    const modelID = asNonEmptyString(readExecutionField(task?.execution, 'modelID'));
    if (!providerID || !modelID) return;
    if (readExecutionField(task?.execution, 'useDefaults') === true) return;
    const stored = previous?.execution;
    const unchanged = stored?.providerID === providerID && stored?.modelID === modelID;
    if (unchanged && stored?.useDefaults !== true) return;
    if (!readModelCatalog) return;
    const directory = resolvedDirectory !== undefined
      ? resolvedDirectory
      : await resolveExecutionDirectory(projectID, task.targetSessionId, { tolerateMissingTarget: true });
    if (directory === null) return;
    const entries = await readModelCatalog(directory);
    if (!Array.isArray(entries) || entries.length === 0) return;
    const known = entries.some((model) => model?.providerID === providerID
      && (model.id === modelID || model.modelID === modelID));
    if (!known) {
      throw new OpenChamberControlError(`unknown model: ${providerID}/${modelID}`, 400);
    }
  };

  const list = async (projectID: string | null) => {
    const { id } = await findProjectByID(projectID);
    return scheduledTasksRuntime.syncProject(id);
  };

  const findLoopTask = async (projectID: string | null, taskID: string | null) => {
    const { id } = await findProjectByID(projectID);
    const normalizedTaskID = asNonEmptyString(taskID);
    if (!normalizedTaskID) throw new OpenChamberControlError('taskId is required', 400);
    const tasks = await scheduledTasksRuntime.syncProject(id);
    const task = tasks.find((entry) => entry?.id === normalizedTaskID) || null;
    if (!task) throw new OpenChamberControlError('Task not found', 404);
    if (!hasLoopFile(task)) throw new OpenChamberControlError('Task is not managed by a loop file', 400);
    await directoryReachability.assertReachable(path.dirname(task.loopFile));
    if (!fs.existsSync(task.loopFile)) throw new OpenChamberControlError('Loop file not found', 404);
    return { id, task };
  };

  const setLoopEnabled = async (projectID: string | null, taskID: string | null, enabled: ScheduledTaskInput['enabled'], assertMayWrite?: (loopFile: string) => Promise<void>) => {
    if (!isBoolean(enabled)) {
      throw new OpenChamberControlError('enabled must be a boolean', 400);
    }
    const { id, task } = await findLoopTask(projectID, taskID);
    const definition = enabled ? parseLoopDefinition(task.loopFile) : null;
    if (definition) await assertNamedModelKnown(id, { execution: definition.execution });
    const checked = definition && loopFingerprint(definition);
    await withLoopFileWriteLock(task.loopFile, async () => {
      await assertMayWrite?.(task.loopFile);
      const current = enabled ? parseLoopDefinition(task.loopFile) : null;
      if ((current && loopFingerprint(current)) !== checked) {
        throw new OpenChamberControlError(`"${task.name}" changed while it was being turned on. Try again.`, 409);
      }
      try {
        if (!setLoopFileEnabled(task.loopFile, enabled)) {
          throw new OpenChamberControlError('Loop file must be valid before changing its enabled state', 400);
        }
      } catch (error) {
        if (error instanceof OpenChamberControlError) throw error;
        const message = error instanceof Error ? error.message : 'Failed to update loop file';
        throw new OpenChamberControlError(message, 500);
      }
      await projectConfigRuntime.setLoopApproval(id, task.loopFile, checked);
    });
    const tasks = await scheduledTasksRuntime.syncProject(id);
    return tasks.find((entry) => entry.id === taskID) || null;
  };

  const removeLoopFile = async (projectID: string | null, taskID: string | null) => {
    const { id, task } = await findLoopTask(projectID, taskID);
    try {
      await withLoopFileWriteLock(task.loopFile, () => fs.promises.unlink(task.loopFile));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to delete loop file';
      throw new OpenChamberControlError(message, 500);
    }
    return scheduledTasksRuntime.syncProject(id);
  };

  const assertHubStillAllowed = async (hint: ScheduledTaskSaveHint, readTask: () => ScheduledTask | null | Promise<ScheduledTask | null>) => {
    await hint.recheck?.();
    const existing = await readTask();
    if (hint.fromHub && existing && !projectConfigRuntime.ownsScheduledTask(existing)) throw new OpenChamberControlError('This task belongs to another machine', 409);
  };

  const upsert = async (projectID: string | null, taskInput: ScheduledTaskInput | null | undefined, hint?: ScheduledTaskSaveHint) => {
    const { id } = await findProjectByID(projectID);
    if (!isTaskInput(taskInput)) {
      throw new OpenChamberControlError('task payload is required', 400);
    }
    try {
      assertTaskTextWithinLimits(taskInput);
    } catch (error) {
      throw new OpenChamberControlError(error instanceof Error ? error.message : 'Task text is too long', 400);
    }
    let upserted;
    const previous = taskInput.id ? (await projectConfigRuntime.listScheduledTasks(id)).find((task) => task.id === taskInput.id) : null;
    let targetDirectory;
    if (taskInput.targetSessionId && (taskInput.enabled !== false || previous?.targetSessionId !== taskInput.targetSessionId)) {
      targetDirectory = (await scheduledTasksRuntime.validateTarget(id, taskInput.targetSessionId)).directory;
    }
    await assertNamedModelKnown(id, taskInput, previous, targetDirectory);
    const guard = hint?.basedOn || hint?.recheck ? async (existing: ScheduledTask | null) => {
      await assertHubStillAllowed(hint, () => existing);
      const { basedOn } = hint;
      if (!basedOn) return;
      if (!existing) throw new OpenChamberControlError(`Scheduled task not found: ${basedOn.id}`, 404);
      if (!isDeepStrictEqual(savedSettings(existing), savedSettings(basedOn))) {
        throw new OpenChamberControlError(`"${basedOn.name}" changed while this save was checked. Read the task again and retry.`, 409);
      }
    } : undefined;
    const writeOptions: ScheduledTaskWriteOptions = {};
    if (hint?.origin) writeOptions.origin = hint.origin;
    if (guard) writeOptions.guard = guard;
    try {
      upserted = await projectConfigRuntime.upsertScheduledTask(id, taskInput, ...hint ? [writeOptions] : []);
    } catch (error) {
      if (error instanceof OpenChamberControlError) throw error;
      const message = error instanceof Error ? error.message : 'Failed to save scheduled task';
      const invalid = message.toLowerCase().includes('required') || message.toLowerCase().includes('invalid');
      throw new OpenChamberControlError(message, invalid ? 400 : 500);
    }
    if (previous?.targetSessionId && ((previous.enabled && upserted.task.enabled === false) || previous.targetSessionId !== upserted.task.targetSessionId)) {
      await scheduledTasksRuntime.cancelWaitingPrompt(id, taskInput.id);
    }
    await scheduledTasksRuntime.syncProject(id);
    const tasks = await projectConfigRuntime.listScheduledTasks(id);
    return {
      tasks,
      task: tasks.find((task) => task.id === upserted.task.id) || upserted.task,
      created: upserted.created,
    };
  };

  const assertNotLoopManaged = async (task: ScheduledTask | null) => {
    if (!task?.loopFile) return;
    await directoryReachability.assertReachable(path.dirname(task.loopFile));
    if (!fs.existsSync(task.loopFile)) return;
    throw new OpenChamberControlError(
      'Loop task is managed by its .agents/loops markdown file; delete the file to remove the task',
      400,
    );
  };

  const remove = async (projectID: string | null, taskID: string | null, hint?: ScheduledTaskSaveHint) => {
    const { id } = await findProjectByID(projectID);
    const normalizedTaskID = asNonEmptyString(taskID);
    if (!normalizedTaskID) throw new OpenChamberControlError('taskId is required', 400);
    const current = await projectConfigRuntime.listScheduledTasks(id);
    const existing = current.find((task) => task.id === normalizedTaskID) || null;
    await assertNotLoopManaged(existing);
    const options: ScheduledTaskWriteOptions = {
      guard: async (stored) => {
        if (hint?.recheck) await assertHubStillAllowed(hint, () => stored);
        await assertNotLoopManaged(stored);
      },
    };
    if (hint?.origin) options.origin = hint.origin;
    const result = await projectConfigRuntime.deleteScheduledTask(id, normalizedTaskID, options);
    if (!result.deleted) throw new OpenChamberControlError('Task not found', 404);
    await scheduledTasksRuntime.cancelWaitingPrompt?.(id, normalizedTaskID);
    await scheduledTasksRuntime.syncProject(id);
    return projectConfigRuntime.listScheduledTasks(id);
  };

  const run = async (projectID: string | null, taskID: string | null, hint?: ScheduledTaskRunHint) => {
    const { id } = await findProjectByID(projectID);
    const normalizedTaskID = asNonEmptyString(taskID);
    if (!normalizedTaskID) throw new OpenChamberControlError('taskId is required', 400);
    let refusal: { cause: unknown } | null = null;
    const mayStart = async () => {
      try {
        await assertHubStillAllowed(hint ?? {}, async () => {
          const stored = (await projectConfigRuntime.listScheduledTasks(id)).find((task) => task.id === normalizedTaskID);
          if (!stored) throw new OpenChamberControlError('Task not found or disabled', 404);
          return stored;
        });
        return true;
      } catch (cause) {
        refusal = { cause };
        return false;
      }
    };
    const assertNotRefused = () => {
      if (refusal) throw refusal.cause;
    };
    if (hint?.recheck) await mayStart();
    assertNotRefused();
    const result = await scheduledTasksRuntime.runNow(id, normalizedTaskID, hint?.recheck ? mayStart : undefined, hint?.restoreArchived === true);
    assertNotRefused();
    if (result.running || result.queued) {
      throw new OpenChamberControlError(result.error || 'Task already running', 409, { busy: result.queued ? 'queued' : 'running' });
    }
    if (result.skipped) throw new OpenChamberControlError('Task not found or disabled', 404);
    if (result.status === 'skipped') {
      return { task: result.task, sessionId: undefined, skipped: isString(result.error) ? result.error : 'The check found nothing to do' } satisfies ScheduledTaskRunResponse;
    }
    if (!result.ok) {
      throw new OpenChamberControlError(result.error || 'Task run failed', result.statusCode || 500, { task: result.task });
    }
    const response: ScheduledTaskRunResponse = {
      task: result.task,
      sessionId: result.sessionID,
    };
    if (isString(result.persistError) && result.persistError.trim()) response.persistError = result.persistError.trim();
    if (result.directory) response.directory = result.directory;
    return response;
  };

  const setEnabled = async (projectID: string | null, taskID: string | null, enabled: boolean, caller: { fromHub?: boolean; recheck?: () => Promise<void> } = {}) => {
    const project = await findProjectByID(projectID);
    const tasks = await scheduledTasksRuntime.syncProject(project.id);
    const task = tasks.find((entry) => entry?.id === taskID);
    if (!task) throw new OpenChamberControlError('Task not found', 404);
    if (!task.loopFile) {
      const result = await upsert(project.id, { ...task, state: undefined, enabled }, { basedOn: task, ...caller });
      return result.task;
    }
    if (enabled === task.enabled) return task;
    await directoryReachability.assertReachable(path.dirname(task.loopFile));
    if (enabled) await directoryReachability.assertReachable(project.path);
    const assertMayWrite = async (loopFile: string) => {
      await caller.recheck?.();
      if (!enabled) return;
      if (isRepositoryLoop(project.path, loopFile)) {
        throw new OpenChamberControlError(`"${task.name}" comes from this repository. Enable it in Scheduled tasks.`, 409);
      }
      if (caller.fromHub && personalLoopNeedsApproval(loopFile)) {
        throw new OpenChamberControlError(`"${task.name}" came from another device and needs this machine's approval. Enable it in Scheduled tasks on this machine.`, 409, { code: 'approve_on_machine' });
      }
    };
    await assertMayWrite(task.loopFile);
    return setLoopEnabled(project.id, task.id, enabled, assertMayWrite);
  };

  const status = async () => {
    if (hasStatusReader(scheduledTasksRuntime.getStatus)) {
      return scheduledTasksRuntime.getStatus();
    }
    const projects = await listProjects();
    let enabledCount = 0;
    let runningCount = 0;
    for (const project of projects) {
      try {
        const tasks = await projectConfigRuntime.listScheduledTasks(project.id);
        for (const task of tasks) {
          if (task?.enabled) enabledCount += 1;
          if (task?.state?.lastStatus === 'running') runningCount += 1;
        }
      } catch {
        void 0;
      }
    }
    return {
      hasEnabledScheduledTasks: enabledCount > 0,
      hasRunningScheduledTasks: runningCount > 0,
      enabledScheduledTasksCount: enabledCount,
      runningScheduledTasksCount: runningCount,
    };
  };

  const counts = async (): Promise<Record<string, number>> => {
    const ids = (await listProjects()).map((project) => project.id);
    if (chatsScope) ids.push(chatsScope.id);
    const entries = await Promise.all(ids.map(async (id): Promise<[string, number][]> => {
      try {
        const tasks = await projectConfigRuntime.listScheduledTasks(id);
        return [[chatsScope ? chatsScope.toPublicID(id) : id, tasks.length]];
      } catch (error) {
        console.warn('[ScheduledTasks] failed to count tasks of a project:', error);
        return [];
      }
    }));
    return Object.fromEntries(entries.flat());
  };

  return {
    assertPeerAccess,
    listProjects,
    resolveProjectID,
    resolveExecutionDirectory,
    list,
    upsert,
    remove,
    run,
    setEnabled,
    setLoopEnabled,
    removeLoopFile,
    status,
    counts,
  };
};
