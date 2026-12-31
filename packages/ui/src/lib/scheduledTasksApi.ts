import { z } from 'zod';
import { runtimeFetch } from './runtime-fetch';

export type ScheduledTaskStatus = 'idle' | 'running' | 'success' | 'error' | 'queued' | 'sent' | 'skipped' | 'failed' | 'cancelled';

export type ScheduledTask = {
  id: string;
  name: string;
  enabled: boolean;
  runsOn?: string;
  syncEnabled?: boolean;
  targetSessionId?: string;
  loopFile?: string;
  loopApproval?: 'required' | 'outdated';
  schedule: {
    kind: 'daily' | 'weekly' | 'once' | 'cron';
    times?: string[];
    time?: string;
    date?: string;
    weekdays?: number[];
    cron?: string;
    timezone?: string;
  };
  execution: {
    prompt: string;
    check?: string;
    checkOnChange?: boolean;
    providerID?: string;
    modelID?: string;
    useDefaults?: boolean;
    variant?: string;
    agent?: string;
    goalEnabled?: boolean;
    goalTokenBudget?: number;
    permissionAutoAccept?: boolean;
  };
  runInWorktree?: boolean;
  cleanupWorktree?: boolean;
  baseBranch?: string;
  state: {
    createdAt: number;
    updatedAt: number;
    lastRunAt?: number;
    lastStatus?: ScheduledTaskStatus;
    lastError?: string;
    lastDurationMs?: number;
    lastSessionId?: string;
    lastRunIsolated?: boolean;
    lastRunBranch?: string;
    nextRunAt?: number;
  };
};

const parseErrorMessage = async (response: Response, fallback: string) => {
  try {
    const parsed = await response.json();
    if (parsed && typeof parsed.error === 'string' && parsed.error.trim().length > 0) {
      return parsed.error;
    }
  } catch {
    return fallback;
  }
  return fallback;
};

const ensureProjectID = (projectID: string): string => {
  const trimmed = typeof projectID === 'string' ? projectID.trim() : '';
  if (!trimmed) {
    throw new Error('projectId is required');
  }
  return trimmed;
};

export const fetchScheduledTasks = async (projectID: string): Promise<ScheduledTask[]> => {
  const safeProjectID = ensureProjectID(projectID);
  const response = await runtimeFetch(`/api/projects/${encodeURIComponent(safeProjectID)}/scheduled-tasks`);
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to load scheduled tasks'));
  }
  const parsed = await response.json().catch(() => null);
  if (!parsed || !Array.isArray(parsed.tasks)) {
    return [];
  }
  return parsed.tasks as ScheduledTask[];
};

export type TaskCounts = Readonly<Record<string, number>>;

const taskCountsResponseSchema = z.object({ counts: z.record(z.string(), z.number()) });

export const fetchScheduledTaskCounts = async (): Promise<TaskCounts> => {
  const response = await runtimeFetch('/api/openchamber/scheduled-tasks/counts');
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to count scheduled tasks'));
  }
  return taskCountsResponseSchema.parse(await response.json()).counts;
};

export const upsertScheduledTask = async (projectID: string, task: Partial<ScheduledTask>): Promise<ScheduledTask[]> => {
  const safeProjectID = ensureProjectID(projectID);
  const response = await runtimeFetch(`/api/projects/${encodeURIComponent(safeProjectID)}/scheduled-tasks`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({ task }),
  });
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to save scheduled task'));
  }
  const parsed = await response.json().catch(() => null);
  if (!parsed || !Array.isArray(parsed.tasks)) {
    return [];
  }
  return parsed.tasks as ScheduledTask[];
};

const ELIGIBLE_TARGETS_BATCH = 500;
const eligibleTargetsResponseSchema = z.object({
  eligible: z.array(z.object({ sessionId: z.string().min(1) })),
});

export const fetchEligibleScheduledTaskTargets = async (
  projectID: string,
  candidates: Array<{ sessionId: string; directory: string }>,
  signal?: AbortSignal,
): Promise<Set<string>> => {
  const safeProjectID = ensureProjectID(projectID);
  const eligible = new Set<string>();
  for (let start = 0; start < candidates.length; start += ELIGIBLE_TARGETS_BATCH) {
    const response = await runtimeFetch(`/api/projects/${encodeURIComponent(safeProjectID)}/scheduled-tasks/targets/eligible`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ candidates: candidates.slice(start, start + ELIGIBLE_TARGETS_BATCH) }),
      signal,
    });
    if (!response.ok) {
      throw new Error(await parseErrorMessage(response, 'Failed to resolve eligible targets'));
    }
    const parsed = eligibleTargetsResponseSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new Error('Unexpected eligible targets response');
    for (const entry of parsed.data.eligible) eligible.add(entry.sessionId);
  }
  return eligible;
};

export const deleteScheduledTask = async (projectID: string, taskID: string): Promise<ScheduledTask[]> => {
  const safeProjectID = ensureProjectID(projectID);
  const safeTaskID = ensureProjectID(taskID);
  const response = await runtimeFetch(`/api/projects/${encodeURIComponent(safeProjectID)}/scheduled-tasks/${encodeURIComponent(safeTaskID)}`, {
    method: 'DELETE',
    headers: {
      accept: 'application/json',
    },
  });
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to delete scheduled task'));
  }
  const parsed = await response.json().catch(() => null);
  if (!parsed || !Array.isArray(parsed.tasks)) {
    return [];
  }
  return parsed.tasks as ScheduledTask[];
};

const getLoopFileEndpoint = (projectID: string, taskID: string): string => {
  const safeProjectID = ensureProjectID(projectID);
  const safeTaskID = ensureProjectID(taskID);
  return `/api/projects/${encodeURIComponent(safeProjectID)}/scheduled-tasks/${encodeURIComponent(safeTaskID)}/loop-file`;
};

export const setLoopScheduledTaskEnabled = async (projectID: string, taskID: string, enabled: boolean): Promise<void> => {
  const response = await runtimeFetch(getLoopFileEndpoint(projectID, taskID), {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ enabled }),
  });
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to update loop task'));
  }
};

export const deleteScheduledTaskLoopFile = async (projectID: string, taskID: string): Promise<void> => {
  const response = await runtimeFetch(getLoopFileEndpoint(projectID, taskID), {
    method: 'DELETE',
    headers: { accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to delete loop file'));
  }
};

export const syncScheduledTaskLoops = async (projectID: string): Promise<void> => {
  await fetchScheduledTasks(projectID);
};

const RunNowResponseSchema = z.object({
  sessionId: z.string().min(1).optional().catch(undefined),
  directory: z.string().min(1).optional().catch(undefined),
  persistError: z.string().trim().min(1).optional().catch(undefined),
  skipped: z.string().trim().min(1).optional().catch(undefined),
  waitsForInbox: z.boolean().optional().catch(undefined),
});

const BusyResponseSchema = z.object({ busy: z.enum(['running', 'queued']), waitsForInbox: z.boolean().catch(false) });

export class ScheduledTaskBusyError extends Error {
  constructor(readonly busy: 'running' | 'queued', message: string, readonly waitsForInbox = false) {
    super(message);
    this.name = 'ScheduledTaskBusyError';
  }
}

const UncertainResponseSchema = z.object({ uncertain: z.object({ token: z.string().min(1) }) });
const SettledResponseSchema = z.object({ settled: z.literal(true) });
const WaitingResponseSchema = z.object({
  waiting: z.object({ sessionId: z.string().min(1), taskChanged: z.boolean().catch(false) }),
});

export class ScheduledTaskUncertainError extends Error {
  constructor(readonly token: string) {
    super('The last send of this scheduled task was interrupted');
    this.name = 'ScheduledTaskUncertainError';
  }
}

export class ScheduledTaskSettledError extends Error {
  constructor() {
    super('The earlier run is already settled');
    this.name = 'ScheduledTaskSettledError';
  }
}

export class ScheduledTaskWaitingError extends Error {
  constructor(readonly sessionId: string, readonly taskChanged: boolean) {
    super('The message of the last run still waits in its session');
    this.name = 'ScheduledTaskWaitingError';
  }
}

export type ScheduledTaskRun = z.infer<typeof RunNowResponseSchema>;

export const runScheduledTaskNow = async (
  projectID: string,
  taskID: string,
  confirmUncertain?: string,
): Promise<ScheduledTaskRun> => {
  const safeProjectID = ensureProjectID(projectID);
  const safeTaskID = ensureProjectID(taskID);
  const response = await runtimeFetch(`/api/projects/${encodeURIComponent(safeProjectID)}/scheduled-tasks/${encodeURIComponent(safeTaskID)}/run`, {
    method: 'POST',
    ...(confirmUncertain === undefined
      ? { headers: { accept: 'application/json' } }
      : {
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ confirmUncertain }),
        }),
  });
  if (response.status === 409) {
    const body = await response.json().catch(() => null);
    const busy = BusyResponseSchema.safeParse(body);
    if (busy.success) throw new ScheduledTaskBusyError(busy.data.busy, 'Scheduled task is already running', busy.data.waitsForInbox);
    const uncertain = UncertainResponseSchema.safeParse(body);
    if (uncertain.success) throw new ScheduledTaskUncertainError(uncertain.data.uncertain.token);
    if (SettledResponseSchema.safeParse(body).success) throw new ScheduledTaskSettledError();
    const waiting = WaitingResponseSchema.safeParse(body);
    if (waiting.success) throw new ScheduledTaskWaitingError(waiting.data.waiting.sessionId, waiting.data.waiting.taskChanged);
    const refusal = z.object({ error: z.string().min(1) }).safeParse(body);
    throw new Error(refusal.success ? refusal.data.error : 'Failed to run scheduled task');
  }
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to run scheduled task'));
  }
  const parsed = RunNowResponseSchema.safeParse(await response.json().catch(() => null));
  return parsed.success ? parsed.data : {};
};
