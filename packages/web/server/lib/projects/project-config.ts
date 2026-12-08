import { MAX_BRANCH_LENGTH, clampLength, hasStateFields, keepServerOwnedState, normalizeState } from './scheduled-task-state.js';
import { whileReachable } from '../directory-reachability/while-reachable.js';
import { DateTime, IANAZone } from '../shared/luxon.js';
import { CronExpressionParser } from 'cron-parser';
import { z } from 'zod';
import { readProcessInstance } from '../scheduled-tasks/process-instance.js';
import { asNonEmptyString, isBoolean, isRecord, isString } from '../shared/object-guards.js';
import type { promises as fsPromises } from 'node:fs';
import type { PlatformPath } from 'node:path';
import type { JsonObject, JsonValue } from '../magic-prompts/runtime.js';
import type { StorageSwitch } from '../project-context/contracts.js';
import { isLoopCheckApproved, type DiscoveredLoop, type LoopDefinition } from '../scheduled-tasks/loops.js';
import type { ScheduledTask, ScheduledTaskInput, ScheduledTaskSchedule, ScheduledTaskState, ScheduledTaskStatePatch, ScheduledTaskWriteOptions, ScheduledWorktreeCleanup, SharedProjectDocument, SharedProjectRead } from './contracts.js';

import { resolvePlansDirectory } from './plans-directory.js';
import { createProjectFileLocks } from './file-lock.js';
import { createPersonalSetupStorage } from './personal-setup-storage.js';
import { projectConfigFileStemOf, projectPathFromId } from './project-id.js';
import { MAX_TASK_NAME_LENGTH, assertTaskTextWithinLimits } from './task-text-limits.js';
import { normalizeExecution } from './scheduled-task-execution.js';
import { createScheduledTaskSync } from './scheduled-task-sync.js';
import {
  EMPTY_SHARED_PROJECT_CONFIG,
  NOTES_TODOS_RELATIVE_PATH,
  SHARED_CONFIG_RELATIVE_PATH,
  SHARED_SETUP_KEYS,
  applySharedProjectSetupPatch,
  defineOwnEntry,
  isSharedProjectConfigEmpty,
  mergeProjectSetup,
  parseSharedProjectConfig,
  projectSetupPatchToStored,
  projectSetupViewOf,
  serializeSharedProjectConfig,
  sharedPlansDirOf,
  sharedTrustHashOf,
} from './project-setup.js';

const PROJECT_CONFIG_VERSION = 1;
const MAX_CRON_LENGTH = 200;
const worktreeCleanupSchema = z.object({
  projectID: z.string().regex(/^[a-zA-Z0-9._:-]+$/),
  projectDirectory: z.string().min(1),
  worktreeDirectory: z.string().min(1),
  directoryIdentity: z.string().min(1),
  sessionID: z.string().min(1),
  branch: z.string().nullable(),
  startedAt: z.number().finite(),
  ownerPID: z.number().int().nonnegative(),
  ownerInstance: z.string().min(1).optional(),
  phase: z.enum(['waiting', 'removing']),
});

export interface ProjectConfigDependencies {
  fsPromises: Pick<typeof fsPromises, 'lstat' | 'mkdir' | 'open' | 'readFile' | 'readdir' | 'realpath' | 'rename' | 'rm' | 'rmdir' | 'stat' | 'unlink' | 'writeFile'>;
  path: PlatformPath;
  projectsDirPath: string;
  createTaskID?: () => string;
  switchNotesTodosStorage?: (projectID: string, change: StorageSwitch) => Promise<void>;
  storageIdOf?: (projectID: string) => string;
}

interface NormalizeTaskOptions {
  now: number;
  createId: () => string;
  existingTask: ScheduledTask | null | undefined;
  allowCreate: boolean;
  refreshUpdatedAt?: boolean;
}

interface StoredProjectTasks {
  rawTasksByID: Map<string, JsonValue>;
}

interface StoredTaskSelection {
  replacedIDs?: Set<string>;
  stateUpdatedID?: string | null;
}

type TaskScheduleSource = { times?: unknown; time?: unknown; timezone?: unknown };
type CleanupDecision = ScheduledWorktreeCleanup | null | undefined;
type ResolvedLoop = DiscoveredLoop & { definition: LoopDefinition };
type StoredTasks = { version: number; scheduledTasks: (ScheduledTask | JsonValue | { state: ScheduledTaskState })[] };
type CleanupInput = Omit<ScheduledWorktreeCleanup, 'projectID'>;
type SharedEntryMutation = (stored: JsonValue | undefined) => JsonValue | undefined;

const hasScheduleFields = (value: unknown): value is TaskScheduleSource & { kind?: unknown; weekdays?: unknown; date?: unknown; cron?: unknown } =>
  Boolean(value) && typeof value === 'object';
const hasTaskFields = (value: unknown): value is ScheduledTaskInput => Boolean(value) && typeof value === 'object';
const hasObjectErrorFields = (value: unknown): value is { code?: unknown } => Boolean(value) && typeof value === 'object';
const hasReadableErrorFields = (value: unknown): value is { code?: unknown; message?: unknown } => value !== null && value !== undefined;
const isInteger = (value: unknown): value is number => Number.isInteger(value);
const isInputArray = (value: unknown): value is unknown[] => Array.isArray(value);
const isJsonArray = (value: JsonValue | undefined): value is JsonValue[] => Array.isArray(value);
const isJsonObject = (value: JsonValue | undefined): value is JsonObject => isRecord(value);
const isTaskFactory = (value: ProjectConfigDependencies['createTaskID']): value is () => string => typeof value === 'function';
const isTaskPredicate = (value: ((task: ScheduledTask) => boolean) | undefined): value is (task: ScheduledTask) => boolean => typeof value === 'function';
const hasRandomUUID = (value: Crypto | undefined): value is Crypto =>
  typeof value !== 'undefined' && typeof value.randomUUID === 'function';
const hasLoopDefinition = (loop: DiscoveredLoop): loop is ResolvedLoop =>
  Boolean(loop.definition) && typeof loop.definition === 'object';
const cleanupSessionIDOf = (value: JsonValue) => isJsonObject(value) ? value.sessionID : undefined;
const loopGroup = (loop: ResolvedLoop) => loop.accountImportId ?? `name:${loop.definition.name}`;

const normalizeTimeValue = (time: string | null) => {
  if (!time) {
    return null;
  }
  if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(time)) {
    return null;
  }
  return time;
};

const normalizeDateValue = (date: string | null) => {
  if (!date) {
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return null;
  }
  const parsed = DateTime.fromISO(date, { zone: 'UTC' });
  if (!parsed.isValid || parsed.toFormat('yyyy-LL-dd') !== date) {
    return null;
  }
  return date;
};

const normalizeWeekdays = (value: unknown[]) => {
  const unique = new Set<number>();
  for (const entry of value) {
    if (!isInteger(entry)) {
      return null;
    }
    if (entry < 0 || entry > 6) {
      return null;
    }
    unique.add(entry);
  }

  if (unique.size === 0) {
    return null;
  }

  return Array.from(unique).sort((a, b) => a - b);
};

const resolveScheduleTimes = (value: TaskScheduleSource, existingSchedule: TaskScheduleSource | undefined) => {
  const times = [];

  if (isInputArray(value?.times)) {
    for (const item of value.times) {
      const normalized = normalizeTimeValue(asNonEmptyString(item));
      if (!normalized) {
        throw new Error('schedule.times is invalid: every entry must be HH:mm');
      }
      times.push(normalized);
    }
  }

  const legacySingleTime = normalizeTimeValue(asNonEmptyString(value?.time));
  if (legacySingleTime) {
    times.push(legacySingleTime);
  }

  if (times.length === 0 && isInputArray(existingSchedule?.times)) {
    for (const item of existingSchedule.times) {
      const normalized = normalizeTimeValue(asNonEmptyString(item));
      if (normalized) {
        times.push(normalized);
      }
    }
  }

  const uniqueSorted = Array.from(new Set(times)).sort((a, b) => a.localeCompare(b));
  if (uniqueSorted.length === 0) {
    return null;
  }
  return uniqueSorted;
};

const resolveDefaultTimezone = () => {
  const resolved = DateTime.local().zoneName;
  if (resolved && IANAZone.isValidZone(resolved)) {
    return resolved;
  }
  return 'UTC';
};

const normalizeTimezone = (timezone: string | null, fallback: string) => {
  if (!timezone) {
    return fallback;
  }
  return IANAZone.isValidZone(timezone) ? timezone : null;
};

const validateCronExpression = (expression: string, timezone: string) => {
  try {
    const iterator = CronExpressionParser.parse(expression, {
      tz: timezone,
      currentDate: new Date(),
    });
    iterator.next();
    return true;
  } catch {
    return false;
  }
};

const normalizeSchedule = (value: ScheduledTaskInput['schedule'], existingSchedule: ScheduledTaskSchedule | undefined): ScheduledTaskSchedule => {
  if (!hasScheduleFields(value)) {
    throw new Error('schedule is required');
  }

  const kind = asNonEmptyString(value.kind);
  if (kind !== 'daily' && kind !== 'weekly' && kind !== 'once' && kind !== 'cron') {
    throw new Error('schedule.kind is invalid: use daily, weekly, once, or cron');
  }

  const fallbackTimezone = existingSchedule?.timezone || resolveDefaultTimezone();
  const timezone = normalizeTimezone(asNonEmptyString(value.timezone), fallbackTimezone);
  if (!timezone) {
    throw new Error('schedule.timezone is invalid: use an IANA timezone name');
  }

  if (kind === 'daily') {
    const times = resolveScheduleTimes(value, existingSchedule);
    if (!times) {
      throw new Error('schedule.times is invalid: a daily schedule needs at least one HH:mm value');
    }
    return { kind, times, timezone };
  }

  if (kind === 'weekly') {
    const times = resolveScheduleTimes(value, existingSchedule);
    if (!times) {
      throw new Error('schedule.times is invalid: a weekly schedule needs at least one HH:mm value');
    }
    const weekdays = isInputArray(value.weekdays) ? normalizeWeekdays(value.weekdays) : null;
    if (!weekdays) {
      throw new Error('schedule.weekdays is invalid: a weekly schedule needs values from 0 to 6');
    }
    return { kind, times, weekdays, timezone };
  }

  if (kind === 'once') {
    const date = normalizeDateValue(asNonEmptyString(value.date));
    if (!date) {
      throw new Error('schedule.date is invalid: a once schedule needs YYYY-MM-DD');
    }

    const time = normalizeTimeValue(asNonEmptyString(value.time));
    if (!time) {
      throw new Error('schedule.time is invalid: a once schedule needs HH:mm');
    }

    return { kind, date, time, timezone };
  }

  const cron = clampLength(asNonEmptyString(value.cron) || '', MAX_CRON_LENGTH);
  if (!cron) {
    throw new Error('schedule.cron is required for cron schedule');
  }

  if (!validateCronExpression(cron, timezone)) {
    throw new Error('schedule.cron is invalid');
  }

  return { kind, cron, timezone };
};

const normalizeTaskForStorage = (value: JsonValue | ScheduledTaskInput, options: NormalizeTaskOptions): ScheduledTask => {
  const {
    now,
    createId,
    existingTask,
    allowCreate,
    refreshUpdatedAt = true,
  } = options;

  if (!hasTaskFields(value)) {
    throw new Error('task is required');
  }

  const incomingId = asNonEmptyString(value.id);
  const existingId = asNonEmptyString(existingTask?.id);

  if (existingTask) {
    if (incomingId && incomingId !== existingId) {
      throw new Error('task.id is immutable');
    }
  }

  if (!existingTask && incomingId && !allowCreate) {
    throw new Error('task.id does not exist');
  }

  const id = existingId || incomingId || createId();
  const name = clampLength(asNonEmptyString(value.name) || '', MAX_TASK_NAME_LENGTH);
  if (!name) {
    throw new Error('task.name is required');
  }

  const enabled = isBoolean(value.enabled)
    ? value.enabled
    : (existingTask?.enabled ?? true);

  const schedule = normalizeSchedule(value.schedule, existingTask?.schedule);
  const targetSessionId = asNonEmptyString(value.targetSessionId);
  if (value.targetSessionId != null && value.targetSessionId !== '' && !targetSessionId) throw new Error('targetSessionId is invalid');
  if (targetSessionId && !/^[A-Za-z0-9_-]{4,128}$/.test(targetSessionId)) throw new Error('targetSessionId is invalid');
  const execution = normalizeExecution(value.execution, targetSessionId);

  const runInWorktree = value.runInWorktree === true || value.runInWorktree === false
    ? value.runInWorktree
    : existingTask?.runInWorktree === true;
  const branchValue = value.baseBranch;
  const branchCleared = branchValue === null || branchValue === '';
  const branchSource = branchCleared
    ? null
    : (asNonEmptyString(branchValue) ?? asNonEmptyString(existingTask?.baseBranch));
  const baseBranchRaw = branchSource || '';
  if (baseBranchRaw.length > MAX_BRANCH_LENGTH) {
    throw new Error(`baseBranch is invalid: at most ${MAX_BRANCH_LENGTH} characters, got ${baseBranchRaw.length}`);
  }
  if (baseBranchRaw && (/\s/.test(baseBranchRaw) || Array.from(baseBranchRaw).some((char) => char.charCodeAt(0) < 32))) {
    throw new Error('baseBranch is invalid: a branch name cannot contain spaces or control characters');
  }
  const cleanupWorktree = value.cleanupWorktree === true || value.cleanupWorktree === false
    ? value.cleanupWorktree
    : existingTask?.cleanupWorktree !== false;

  const loopFile = asNonEmptyString(value.loopFile) ?? asNonEmptyString(existingTask?.loopFile);

  const nowMs = Math.max(0, Math.round(now));
  const baseState = normalizeState(value.state, existingTask?.state);
  const state = {
    ...baseState,
    createdAt: existingTask?.state?.createdAt ?? baseState.createdAt ?? nowMs,
    updatedAt: refreshUpdatedAt ? nowMs : baseState.updatedAt ?? nowMs,
  };

  const storedTask: ScheduledTask = {
    id,
    name,
    enabled,
    schedule,
    execution,
    state,
  };
  if (loopFile) storedTask.loopFile = loopFile;
  if (runInWorktree) storedTask.runInWorktree = true;
  if (baseBranchRaw) storedTask.baseBranch = baseBranchRaw;
  if (cleanupWorktree === false) storedTask.cleanupWorktree = false;
  if (targetSessionId) storedTask.targetSessionId = targetSessionId;
  if ('runsOn' in value && isString(value.runsOn)) storedTask.runsOn = value.runsOn;
  if ('syncEnabled' in value && isBoolean(value.syncEnabled)) storedTask.syncEnabled = value.syncEnabled;
  return storedTask;
};

const readLoopApprovals = (raw: JsonObject) => (
  isJsonObject(raw.loopApprovals)
    ? raw.loopApprovals
    : {}
);

export const createProjectConfigRuntime = (deps: ProjectConfigDependencies) => {
  const {
    fsPromises, path, projectsDirPath, createTaskID, switchNotesTodosStorage,
    storageIdOf = (projectID: string) => projectID,
  } = deps;

  const { withFileWriteLock } = createProjectFileLocks({ fsPromises, path });

  const taskIDFactory = isTaskFactory(createTaskID)
    ? createTaskID
    : (() => {
      if (hasRandomUUID(globalThis.crypto)) {
        return crypto.randomUUID();
      }
      return `task_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    });


  const sanitizeProjectID = (projectID: string | undefined) => {
    const value = asNonEmptyString(projectID);
    if (!value) {
      throw new Error('projectId is required');
    }
    if (!/^[a-zA-Z0-9._:-]+$/.test(value)) {
      throw new Error('projectId contains unsupported characters');
    }
    return value;
  };

  const resolveProjectConfigPath = (projectID: string | undefined) => {
    const safeProjectID = sanitizeProjectID(projectID);
    return path.join(projectsDirPath, `${projectConfigFileStemOf(safeProjectID)}.json`);
  };

  const parseWorktreeCleanup = (value: JsonValue | (CleanupInput & { projectID: string })) => {
    const record = worktreeCleanupSchema.parse(value);
    if (!path.isAbsolute(record.projectDirectory) || !path.isAbsolute(record.worktreeDirectory)) {
      throw new Error('Worktree cleanup directories must be absolute');
    }
    return record;
  };

  const resolveLegacyProjectConfigPath = (projectID: string | undefined) => {
    const safeProjectID = sanitizeProjectID(projectID);
    if (projectConfigFileStemOf(safeProjectID) === safeProjectID) return null;
    return path.join(projectsDirPath, `${safeProjectID}.json`);
  };

  const readJsonDocumentIfPresent = async (filePath: string, missingCodes: string[], strict = false) => {
    let raw;
    try {
      raw = await fsPromises.readFile(filePath, 'utf8');
    } catch (error) {
      const code = hasObjectErrorFields(error) ? error.code : null;
      if (isString(code) && missingCodes.includes(code)) return null;
      throw error;
    }
    const parsed: JsonValue = JSON.parse(raw);
    if (isJsonObject(parsed)) return parsed;
    if (strict) throw new Error('Stored project configuration is malformed');
    return {};
  };

  const readRawProjectConfigFromDisk = async (projectID: string | undefined, strict = false) => {
    const current = await readJsonDocumentIfPresent(resolveProjectConfigPath(projectID), ['ENOENT'], strict);
    if (current) return current;
    const legacyPath = resolveLegacyProjectConfigPath(projectID);
    const legacy = legacyPath ? await readJsonDocumentIfPresent(legacyPath, ['ENOENT', 'ENAMETOOLONG'], strict) : null;
    return legacy ?? {};
  };

  const readProjectConfigFromDisk = async (projectID: string, strict = false) => {
    const parsed = await readRawProjectConfigFromDisk(projectID, strict);
    if (strict && parsed.scheduledTasks !== undefined && !isJsonArray(parsed.scheduledTasks)) throw new Error('Stored scheduled tasks are malformed');
    const tasksRaw = isJsonArray(parsed.scheduledTasks) ? parsed.scheduledTasks : [];
    const now = Date.now();
    const scheduledTasks: ScheduledTask[] = [];
    const rawTasksByID = new Map<string, JsonValue>();
    for (const task of tasksRaw) {
      try {
        if (strict && (!hasTaskFields(task) || !asNonEmptyString(task.id))) throw new Error('Stored scheduled task has no id');
        const normalized = normalizeTaskForStorage(task, {
          now,
          createId: taskIDFactory,
          existingTask: null,
          allowCreate: true,
          refreshUpdatedAt: false,
        });
        scheduledTasks.push(normalized);
        rawTasksByID.set(normalized.id, task);
      } catch (error) {
        if (strict) throw error;
      }
    }
    return {
      version: PROJECT_CONFIG_VERSION,
      scheduledTasks,
      rawTasksByID,
    };
  };

  const toStoredTasks = (config: StoredProjectTasks, tasks: ScheduledTask[], { replacedIDs = new Set(), stateUpdatedID = null }: StoredTaskSelection = {}) => (
    tasks.map((task) => {
      if (replacedIDs.has(task.id)) return task;
      const stored = config.rawTasksByID.get(task.id);
      if (!isJsonObject(stored) && !isJsonArray(stored)) return task;
      return task.id === stateUpdatedID ? { ...stored, state: task.state } : stored;
    })
  );

  const writeJsonDocumentAtomic = async (filePath: string, document: SharedProjectDocument) => {
    const temporaryPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    await fsPromises.mkdir(path.dirname(filePath), { recursive: true });
    try {
      await fsPromises.writeFile(temporaryPath, JSON.stringify(document, null, 2), 'utf8');
      await fsPromises.rename(temporaryPath, filePath);
    } catch (error) {
      await fsPromises.rm(temporaryPath, { force: true }).catch(() => {});
      throw error;
    }
  };

  const writeRawProjectConfigToDisk = async (projectID: string | undefined, document: SharedProjectDocument) => {
    await writeJsonDocumentAtomic(resolveProjectConfigPath(projectID), document);
    const legacyPath = resolveLegacyProjectConfigPath(projectID);
    if (legacyPath) {
      await fsPromises.rm(legacyPath, { force: true }).catch(() => {});
    }
  };

  const writeProjectConfigToDisk = async (projectID: string, config: StoredTasks) => {
    const existing = await readRawProjectConfigFromDisk(projectID);
    await writeRawProjectConfigToDisk(projectID, {
      ...existing,
      version: PROJECT_CONFIG_VERSION,
      scheduledTasks: Array.isArray(config?.scheduledTasks) ? config.scheduledTasks : [],
    });
  };

  const withProjectWriteLock = async <Result>(projectID: string | undefined, mutate: () => Promise<Result>) => (
    withFileWriteLock(sanitizeProjectID(projectID), resolveProjectConfigPath(projectID), mutate)
  );

  const {
    resolveSetupPath, withSetupWriteLock, readSetup, readSetupOfStorage, writeSetupOfStorage, removeSetupFromCheckoutUnlocked, adoptPersonalSetup,
  } = createPersonalSetupStorage({
    path, projectsDirPath, storageIdOf, sanitizeProjectID, withFileWriteLock, withProjectWriteLock,
    readJsonDocumentIfPresent, writeJsonDocumentAtomic,
    readCheckoutDocument: readRawProjectConfigFromDisk,
    writeCheckoutDocument: writeRawProjectConfigToDisk,
  });
  const readRawSetup = async (projectID: string | undefined) => {
    const setup: SharedProjectDocument = (await readSetup(projectID)).document;
    if ((await readRawProjectConfigFromDisk(projectID)).notesTodosInRepository === true) setup.notesTodosInRepository = true;
    return setup;
  };

  const listScheduledTasks = async (projectID: string) => {
    const config = await readProjectConfigFromDisk(projectID);
    return config.scheduledTasks;
  };

  const taskSync = createScheduledTaskSync({
    withLock: withProjectWriteLock, read: (project) => readProjectConfigFromDisk(project, true),
    normalize: (input, existingTask) => normalizeTaskForStorage(assertTaskTextWithinLimits(input),
      { now: Date.now(), createId: taskIDFactory, existingTask, allowCreate: true, refreshUpdatedAt: false }),
    write: (project, current, tasks, id) => writeProjectConfigToDisk(project,
      { version: PROJECT_CONFIG_VERSION, scheduledTasks: toStoredTasks(current, tasks, { replacedIDs: new Set([id]) }) }),
  });

  const upsertScheduledTask = async (projectID: string, taskInput: ScheduledTaskInput, options?: ScheduledTaskWriteOptions) => {
    return withProjectWriteLock(projectID, async () => {
      const now = Date.now();
      const current = await readProjectConfigFromDisk(projectID);
      const incomingID = asNonEmptyString(taskInput?.id);
      const existingIndex = incomingID
        ? current.scheduledTasks.findIndex((task) => task.id === incomingID)
        : -1;
      const existingTask = existingIndex >= 0 ? current.scheduledTasks[existingIndex] : null;

      const normalizedTask = normalizeTaskForStorage(assertTaskTextWithinLimits(taskInput), {
        now,
        createId: taskIDFactory,
        existingTask,
        allowCreate: true,
      });
      keepServerOwnedState(normalizedTask.state, existingTask?.state);
      taskSync.assignOwnership(normalizedTask, existingTask, options?.localRunState);

      const nextTasks = current.scheduledTasks.slice();
      const created = !existingTask;
      if (existingIndex >= 0) {
        nextTasks[existingIndex] = normalizedTask;
      } else {
        nextTasks.push(normalizedTask);
      }

      const nextConfig = {
        version: PROJECT_CONFIG_VERSION,
        scheduledTasks: toStoredTasks(current, nextTasks, { replacedIDs: new Set([normalizedTask.id]) }),
      };
      await writeProjectConfigToDisk(projectID, nextConfig);
      if (!normalizedTask.loopFile && !options?.localRunState) taskSync.notifyTasks(options?.origin ? { origin: options.origin } : undefined);

      return {
        task: normalizedTask,
        tasks: nextTasks,
        created,
      };
    });
  };

  const deleteScheduledTask = async (projectID: string, taskID: string, hint?: { origin: 'user' }) => {
    return withProjectWriteLock(projectID, async () => {
      const normalizedTaskID = asNonEmptyString(taskID);
      if (!normalizedTaskID) {
        throw new Error('taskId is required');
      }

      const current = await readProjectConfigFromDisk(projectID);
      const nextTasks = current.scheduledTasks.filter((task) => task.id !== normalizedTaskID);
      const deleted = nextTasks.length !== current.scheduledTasks.length;

      if (deleted) {
        await writeProjectConfigToDisk(projectID, {
          version: PROJECT_CONFIG_VERSION,
          scheduledTasks: toStoredTasks(current, nextTasks),
        });
        if (current.scheduledTasks.some((task) => task.id === normalizedTaskID && !task.loopFile)) taskSync.notifyTasks(hint);
      }

      return {
        deleted,
        tasks: nextTasks,
      };
    });
  };

  const updateScheduledTaskState = async (projectID: string, taskID: string, statePatch: ScheduledTaskStatePatch) => {
    return withProjectWriteLock(projectID, async () => {
      const normalizedTaskID = asNonEmptyString(taskID);
      if (!normalizedTaskID) {
        throw new Error('taskId is required');
      }

      const current = await readProjectConfigFromDisk(projectID);
      const taskIndex = current.scheduledTasks.findIndex((task) => task.id === normalizedTaskID);
      const currentTask = current.scheduledTasks[taskIndex];
      if (!currentTask) {
        return { task: null, tasks: current.scheduledTasks, updated: false };
      }

      const patchObject = hasStateFields(statePatch) ? statePatch : {};
      const nextTask: ScheduledTask = {
        ...currentTask,
        state: normalizeState(
          {
            ...currentTask.state,
            ...patchObject,
            updatedAt: Date.now(),
          },
          currentTask.state,
        ),
      };

      const nextTasks = current.scheduledTasks.slice();
      nextTasks[taskIndex] = nextTask;

      await writeProjectConfigToDisk(projectID, {
        version: PROJECT_CONFIG_VERSION,
        scheduledTasks: toStoredTasks(current, nextTasks, { stateUpdatedID: nextTask.id }),
      });

      return {
        task: nextTask,
        tasks: nextTasks,
        updated: true,
      };
    });
  };

  const updateScheduledTaskStateIf = async (projectID: string, taskID: string, predicate: (task: ScheduledTask) => boolean, statePatch: ScheduledTaskStatePatch) => {
    return withProjectWriteLock(projectID, async () => {
      const normalizedTaskID = asNonEmptyString(taskID);
      if (!normalizedTaskID) {
        throw new Error('taskId is required');
      }
      if (!isTaskPredicate(predicate)) {
        throw new Error('predicate is required');
      }

      const current = await readProjectConfigFromDisk(projectID);
      const taskIndex = current.scheduledTasks.findIndex((task) => task.id === normalizedTaskID);
      const currentTask = current.scheduledTasks[taskIndex];
      if (!currentTask) {
        return { task: null, tasks: current.scheduledTasks, updated: false };
      }

      if (!predicate(currentTask)) {
        return {
          task: currentTask,
          tasks: current.scheduledTasks,
          updated: false,
        };
      }

      const patchObject = hasStateFields(statePatch) ? statePatch : {};
      const nextTask: ScheduledTask = {
        ...currentTask,
        state: normalizeState(
          {
            ...currentTask.state,
            ...patchObject,
            updatedAt: Date.now(),
          },
          currentTask.state,
        ),
      };

      const nextTasks = current.scheduledTasks.slice();
      nextTasks[taskIndex] = nextTask;

      await writeProjectConfigToDisk(projectID, {
        version: PROJECT_CONFIG_VERSION,
        scheduledTasks: toStoredTasks(current, nextTasks, { stateUpdatedID: nextTask.id }),
      });

      return {
        task: nextTask,
        tasks: nextTasks,
        updated: true,
      };
    });
  };

  const reconcileLoopTasks = async (projectID: string, loops: DiscoveredLoop[]) => {
    return withProjectWriteLock(projectID, async () => {
      const now = Date.now();
      const current = await readProjectConfigFromDisk(projectID);
      const tasks = current.scheduledTasks;
      const approvals = readLoopApprovals(await readRawProjectConfigFromDisk(projectID));
      const heldBack = new Map<string, NonNullable<ScheduledTask['loopApproval']>>();
      loops = loops.map((loop) => {
        if (loop?.scope !== 'project' || loop.definition?.enabled !== true || approvals[loop.filePath] === loop.fingerprint) {
          return loop;
        }
        heldBack.set(loop.filePath, approvals[loop.filePath] ? 'outdated' : 'required');
        return { ...loop, definition: { ...loop.definition, enabled: false } };
      });

      const activeLoopFilePaths = new Set();
      const pendingLoops = new Map<string, ResolvedLoop>();
      const loopsByPath = new Map<string, ResolvedLoop>();
      const heldLoopPaths = new Set<string>();
      for (const loop of loops) {
        if (!loop || !isString(loop.filePath) || !loop.filePath) continue;
        activeLoopFilePaths.add(loop.filePath);
        if (loop.held) heldLoopPaths.add(loop.filePath);
        if (hasLoopDefinition(loop)) {
          pendingLoops.set(loopGroup(loop), loop);
          loopsByPath.set(loop.filePath, loop);
        }
      }

      const consumedLoopPaths = new Set();
      const nextTasks = [];
      const replacedIDs = new Set<string>();
      for (const task of tasks) {
        if (task.loopFile && !activeLoopFilePaths.has(task.loopFile)) {
          continue;
        }

        const loop = task.loopFile
          ? loopsByPath.get(task.loopFile) || null
          : pendingLoops.get(`name:${task.name}`);
        if (loop) {
          try {
            const adopted = normalizeTaskForStorage(
              {
                ...task,
                ...loop.definition,
                execution: { ...task.execution, ...loop.definition.execution, check: loop.definition.execution.check },
                loopFile: loop.filePath,
              },
              {
                now,
                createId: taskIDFactory,
                existingTask: task,
                allowCreate: false,
                refreshUpdatedAt: false,
              },
            );
            nextTasks.push(adopted);
            replacedIDs.add(adopted.id);
            pendingLoops.delete(loopGroup(loop));
            if (task.loopFile) {
              consumedLoopPaths.add(task.loopFile);
              loopsByPath.delete(task.loopFile);
            }
          } catch (error) {
            console.warn(`[scheduled-tasks] skipped loop ${loop.filePath} for task "${task.name}":`, (hasReadableErrorFields(error) ? error.message : undefined) ?? error);
            nextTasks.push(task);
          }
          continue;
        }

        if (task.loopFile && consumedLoopPaths.has(task.loopFile)) continue;
        const held = Boolean(task.enabled && task.loopFile && heldLoopPaths.has(task.loopFile));
        if (held) replacedIDs.add(task.id);
        nextTasks.push(held ? { ...task, enabled: false } : task);
      }

      for (const loop of pendingLoops.values()) {
        try {
          const id = loop.accountImportId ?? `loop:${loop.scope}:${loop.definition.name}`;
          const created = normalizeTaskForStorage(
            { id, ...loop.definition, loopFile: loop.filePath },
            {
              now,
              createId: taskIDFactory,
              existingTask: null,
              allowCreate: true,
              refreshUpdatedAt: false,
            },
          );
          nextTasks.push(created);
          replacedIDs.add(created.id);
        } catch (error) {
          console.warn(`[scheduled-tasks] skipped loop ${loop.filePath}:`, (hasReadableErrorFields(error) ? error.message : undefined) ?? error);
        }
      }

      await writeProjectConfigToDisk(projectID, {
        version: PROJECT_CONFIG_VERSION,
        scheduledTasks: toStoredTasks(current, nextTasks, { replacedIDs }),
      });

      return nextTasks.map((task) => {
        const loopApproval = task.loopFile ? heldBack.get(task.loopFile) : undefined;
        return loopApproval ? { ...task, loopApproval } : task;
      });
    });
  };

  const setLoopApproval = async (projectID: string, filePath: string, fingerprint: string | null) => withProjectWriteLock(projectID, async () => {
    const existing = await readRawProjectConfigFromDisk(projectID);
    const loopApprovals = { ...readLoopApprovals(existing) };
    if (fingerprint) {
      loopApprovals[filePath] = fingerprint;
    } else {
      delete loopApprovals[filePath];
    }
    await writeRawProjectConfigToDisk(projectID, { ...existing, version: PROJECT_CONFIG_VERSION, loopApprovals });
  });

  const projectPathOf = (projectID: string | undefined, personalRaw: SharedProjectDocument) => (
    projectPathFromId(projectID ?? '') || (isString(personalRaw.projectPath) ? personalRaw.projectPath.trim() : '')
  );
  const sharedConfigPathOf = (projectPath: string) => path.join(projectPath, ...SHARED_CONFIG_RELATIVE_PATH.split('/'));

  const readSharedProjectFile = async (projectPath: string): Promise<SharedProjectRead<JsonObject>> => {
    let raw;
    try {
      raw = await whileReachable(projectPath, () => fsPromises.readFile(sharedConfigPathOf(projectPath), 'utf8'));
    } catch (error) {
      if (hasObjectErrorFields(error) && error.code === 'ENOENT') return { status: 'missing' };
      return { status: 'invalid', unread: true, reason: error instanceof Error ? error.message : String(error) };
    }
    return parseSharedProjectConfig(raw);
  };

  const readSharedProjectConfig = async (projectID: string | undefined, personalRaw: SharedProjectDocument): Promise<SharedProjectRead<JsonObject>> => {
    const projectPath = projectPathOf(projectID, personalRaw);
    return projectPath ? readSharedProjectFile(projectPath) : { status: 'missing' };
  };

  const assertProjectCheckout = async (projectPath: string) => {
    try {
      if (!projectPath || !(await whileReachable(projectPath, () => fsPromises.stat(projectPath))).isDirectory()) throw new Error('project checkout not found');
    } catch {
      throw new Error('project checkout not found');
    }
  };

  const writeSharedProjectFile = async (projectPath: string, text: string | null) => {
    const filePath = sharedConfigPathOf(projectPath);
    if (text === null) {
      await fsPromises.rm(filePath, { force: true });
      await fsPromises.rmdir(path.dirname(filePath)).catch(() => {});
      return;
    }
    await fsPromises.mkdir(path.dirname(filePath), { recursive: true });
    const temporaryPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    try {
      await fsPromises.writeFile(temporaryPath, text, 'utf8');
      await fsPromises.rename(temporaryPath, filePath);
    } catch (error) {
      await fsPromises.rm(temporaryPath, { force: true }).catch(() => {});
      throw error;
    }
  };

  const mergedProjectSetupOf = async (projectID: string | undefined, personalRaw: SharedProjectDocument) => (
    mergeProjectSetup(projectSetupViewOf(personalRaw), await readSharedProjectConfig(projectID, personalRaw))
  );

  const listScheduledWorktreeCleanups = async () => {
    let entries;
    try {
      entries = await fsPromises.readdir(projectsDirPath, { withFileTypes: true });
    } catch (error) {
      if (hasReadableErrorFields(error) && error.code === 'ENOENT') return [];
      throw error;
    }
    const records: ScheduledWorktreeCleanup[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      try {
        const document = await readJsonDocumentIfPresent(path.join(projectsDirPath, entry.name), ['ENOENT']);
        const stored = document?.scheduledWorktreeCleanups ?? [];
        if (!isJsonArray(stored) && !isString(stored)) throw new TypeError('object is not iterable (cannot read property Symbol(Symbol.iterator))');
        for (const value of stored) {
          try {
            const record = parseWorktreeCleanup(value);
            if (path.basename(resolveProjectConfigPath(record.projectID)) !== entry.name) {
              throw new Error('Cleanup record belongs to another project config');
            }
            records.push(record);
          } catch (error) {
            console.warn('[ScheduledTasks] invalid worktree cleanup record', entry.name, (hasReadableErrorFields(error) ? error.message : undefined) ?? error);
          }
        }
      } catch (error) {
        console.warn('[ScheduledTasks] failed to read worktree cleanup records', entry.name, (hasReadableErrorFields(error) ? error.message : undefined) ?? error);
      }
    }
    return records;
  };

  const saveScheduledWorktreeCleanup = async (projectID: string, value: CleanupInput) => withProjectWriteLock(projectID, async () => {
    const record = parseWorktreeCleanup({ ...value, projectID });
    const raw = await readRawProjectConfigFromDisk(projectID);
    const records = raw.scheduledWorktreeCleanups ?? [];
    const document: SharedProjectDocument = raw;
    if (!isJsonArray(records)) throw new TypeError('records.filter is not a function');
    const remaining: (JsonValue | ScheduledWorktreeCleanup)[] = records.filter((entry) => cleanupSessionIDOf(entry) !== record.sessionID);
    remaining.push(record);
    document.scheduledWorktreeCleanups = remaining;
    await writeRawProjectConfigToDisk(projectID, document);
    return record;
  });

  const changeScheduledWorktreeCleanup = <Decision extends CleanupDecision>(
    projectID: string, sessionID: string, decide: (record: ScheduledWorktreeCleanup) => Decision | Promise<Decision>, signal?: AbortSignal,
  ) => withProjectWriteLock(projectID, async () => {
    signal?.throwIfAborted();
    const raw = await readRawProjectConfigFromDisk(projectID);
    signal?.throwIfAborted();
    const records = raw.scheduledWorktreeCleanups ?? [];
    const document: SharedProjectDocument = raw;
    if (!isJsonArray(records)) throw new TypeError('records.find is not a function');
    const value = records.find((entry) => cleanupSessionIDOf(entry) === sessionID);
    if (!value) return;
    const record = parseWorktreeCleanup(value);
    const next = await decide(record);
    signal?.throwIfAborted();
    if (next === undefined) return;
    const remaining: (JsonValue | ScheduledWorktreeCleanup)[] = records.filter((entry) => cleanupSessionIDOf(entry) !== sessionID);
    if (next) remaining.push(next);
    document.scheduledWorktreeCleanups = remaining;
    if (remaining.length === 0) delete document.scheduledWorktreeCleanups;
    await writeRawProjectConfigToDisk(projectID, document);
    return next ?? true;
  });

  const finishScheduledWorktreeCleanup = async (
    projectID: string, sessionID: string, remove: ((record: ScheduledWorktreeCleanup, resumingRemoval: boolean) => Promise<void>) | null,
    { signal }: { signal?: AbortSignal } = {},
  ) => {
    signal?.throwIfAborted();
    if (!remove) {
      return Boolean(await changeScheduledWorktreeCleanup(projectID, sessionID,
        (record) => record.phase === 'removing' ? undefined : null, signal));
    }
    const ownerInstance = await readProcessInstance(process.pid);
    if (!ownerInstance) throw new Error('Cannot identify the worktree cleanup owner');
    let resumingRemoval = false;
    const claimed = await changeScheduledWorktreeCleanup(projectID, sessionID, async (record): Promise<ScheduledWorktreeCleanup | undefined> => {
      if (record.phase === 'removing' && record.ownerInstance
        && await readProcessInstance(record.ownerPID) === record.ownerInstance) return;
      resumingRemoval = record.phase === 'removing';
      return { ...record, phase: 'removing', ownerPID: process.pid, ownerInstance };
    }, signal);
    if (!claimed) return false;
    try {
      signal?.throwIfAborted();
      await remove(claimed, resumingRemoval);
      await changeScheduledWorktreeCleanup(projectID, sessionID, () => null, signal);
    } catch (error) {
      await changeScheduledWorktreeCleanup(projectID, sessionID, (record) => ({ ...record, ownerPID: 0 }));
      throw error;
    }
    return true;
  };

  const readProjectSetup = async (projectID: string | undefined) => mergedProjectSetupOf(projectID, await readRawSetup(projectID));

  const updateProjectSetup = async (projectID: string | undefined, patch: SharedProjectDocument) => {
    const stored = projectSetupPatchToStored(patch);
    const safeProjectID = sanitizeProjectID(projectID);
    return withSetupWriteLock(safeProjectID, (storageID) => withProjectWriteLock(safeProjectID, async () => {
      const existing = await readSetupOfStorage(storageID, safeProjectID);
      const checkout = await readRawProjectConfigFromDisk(safeProjectID);
      const merged: SharedProjectDocument = { ...existing.document, ...stored };
      for (const [key, value] of Object.entries(stored)) {
        if (value === undefined) delete merged[key];
      }
      const wasEnabled = checkout.notesTodosInRepository === true;
      const enabled = Object.hasOwn(stored, 'notesTodosInRepository') ? stored.notesTodosInRepository === true : wasEnabled;
      if (enabled) merged.notesTodosInRepository = true;
      else delete merged.notesTodosInRepository;
      const commit = async () => {
        await writeSetupOfStorage(storageID, merged);
        if (existing.inCheckout || enabled !== wasEnabled) {
          const { notesTodosInRepository: _previous, ...rest } = checkout;
          await writeRawProjectConfigToDisk(safeProjectID, enabled ? { ...rest, notesTodosInRepository: true } : rest);
          if (existing.inCheckout) await removeSetupFromCheckoutUnlocked(safeProjectID);
        }
      };
      if (wasEnabled !== enabled && switchNotesTodosStorage) {
        await switchNotesTodosStorage(safeProjectID, { enabled, file: notesTodosFileOf(safeProjectID, merged), commit });
      } else {
        await commit();
      }
      return mergedProjectSetupOf(safeProjectID, merged);
    }));
  };

  const updateSharedProjectSetup = async (projectID: string | undefined, patch: SharedProjectDocument) => (
    withSetupWriteLock(projectID, (storageID) => withProjectWriteLock(projectID, async () => {
      const personal = await readSetupOfStorage(storageID, sanitizeProjectID(projectID));
      const personalRaw = personal.document;
      const projectPath = projectPathOf(projectID, personalRaw);
      await assertProjectCheckout(projectPath);
      const currentRead = await readSharedProjectConfig(projectID, personalRaw);
      if (currentRead.status === 'invalid' && currentRead.unread) throw new Error(currentRead.reason);
      const current = currentRead.status === 'ok' ? currentRead.config : EMPTY_SHARED_PROJECT_CONFIG;
      const document = currentRead.document ?? {};
      const next = applySharedProjectSetupPatch(current, patch);

      await writeSharedProjectFile(
        projectPath,
        isSharedProjectConfigEmpty(next, document) ? null : serializeSharedProjectConfig(next, document),
      );

      const hash = sharedTrustHashOf(next);
      const personalNext = { ...personalRaw };
      if (hash) personalNext.sharedTrust = { hash, trustedAt: Date.now() };
      else delete personalNext.sharedTrust;
      await writeSetupOfStorage(storageID, personalNext);
      if (personal.inCheckout) await removeSetupFromCheckoutUnlocked(sanitizeProjectID(projectID));
      if ((await readRawProjectConfigFromDisk(projectID)).notesTodosInRepository === true) personalNext.notesTodosInRepository = true;
      return mergedProjectSetupOf(projectID, personalNext);
    }))
  );

  const updateSharedProjectEntry = async (projectID: string, projectPath: string, key: string, mutate: SharedEntryMutation) => {
    if (SHARED_SETUP_KEYS.includes(key)) throw new Error(`${key} belongs to the shared setup writer`);
    return withProjectWriteLock(projectID, async () => {
      await assertProjectCheckout(projectPath);
      const currentRead = await readSharedProjectFile(projectPath);
      if (currentRead.status === 'invalid') {
        throw Object.assign(new Error(`${SHARED_CONFIG_RELATIVE_PATH} is invalid: ${currentRead.reason}`), { code: 'shared_config_invalid' });
      }
      const document = currentRead.status === 'ok' ? currentRead.document : { version: 1 };
      const current = Object.prototype.hasOwnProperty.call(document, key) ? document[key] : undefined;
      const next = mutate(current);
      if (next === current) return current;

      const nextDocument = {};
      for (const [entryKey, value] of Object.entries(document)) {
        if (entryKey !== key) defineOwnEntry(nextDocument, entryKey, value);
      }
      if (next !== undefined) defineOwnEntry(nextDocument, key, next);
      const onlyVersion = Object.keys(nextDocument).every((entryKey) => entryKey === 'version');
      await writeSharedProjectFile(projectPath, onlyVersion ? null : `${JSON.stringify(nextDocument, null, 2)}\n`);
      return next;
    });
  };

  const resolveSharedPlansDir = async (projectID: string) => {
    const personalRaw = await readRawSetup(projectID);
    const projectPath = projectPathOf(projectID, personalRaw);
    if (!projectPath) return null;
    return resolvePlansDirectory(fsPromises, path, projectPath, sharedPlansDirOf(await readSharedProjectConfig(projectID, personalRaw)));
  };

  const notesTodosFileOf = (projectID: string | undefined, personalRaw: SharedProjectDocument) => {
    const projectPath = projectPathOf(projectID, personalRaw);
    return projectPath ? path.join(projectPath, ...NOTES_TODOS_RELATIVE_PATH.split('/')) : null;
  };

  const resolveNotesTodosFile = async (projectID: string) => {
    const personalRaw = await readRawSetup(projectID);
    if (personalRaw.notesTodosInRepository !== true) return null;
    const file = notesTodosFileOf(projectID, personalRaw);
    if (!file) throw new Error('project checkout not found');
    return file;
  };

  return {
    ...taskSync.methods, readProjectSetup, updateProjectSetup, updateSharedProjectSetup, readSharedProjectFile, updateSharedProjectEntry,
    resolveSharedPlansDir, resolveNotesTodosFile,
    listScheduledTasks, upsertScheduledTask, deleteScheduledTask, updateScheduledTaskState, updateScheduledTaskStateIf,
    listScheduledWorktreeCleanups, saveScheduledWorktreeCleanup, finishScheduledWorktreeCleanup,
    reconcileLoopTasks, setLoopApproval, isLoopCheckApproved: async (projectID: string, loopFile: string, check: string) => (
      isLoopCheckApproved(loopFile, check, readLoopApprovals(await readRawProjectConfigFromDisk(projectID)))
    ),
    resolveProjectConfigPath, resolveSetupPath, adoptPersonalSetup,
  };
};
