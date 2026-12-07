import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { I18nKey, I18nParams } from '@/lib/i18n';
import { getSafeSessionStorage } from '@/stores/utils/safeStorage';

export type GitQuickPushStage =
  | 'checking'
  | 'committing'
  | 'syncing'
  | 'pushing'
  | 'reconciling'
  | 'success'
  | 'noop'
  | 'conflict'
  | 'blocked'
  | 'failed'
  | 'ready-to-continue';

export type GitQuickPushStepStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped';

export interface GitQuickPushStep {
  key: 'check' | 'commit' | 'sync' | 'push';
  status: GitQuickPushStepStatus;
}

export interface GitQuickPushTask {
  id: string;
  sessionId: string;
  directory: string;
  repoUrl: string;
  branch: string;
  stage: GitQuickPushStage;
  statusKey: I18nKey;
  statusParams?: I18nParams;
  steps: GitQuickPushStep[];
  conflictCount: number;
  error: string | null;
  errorKey?: I18nKey;
  errorParams?: I18nParams;
  updatedAt: number;
}

export type GitQuickPushRecordStage = 'success' | 'noop' | 'failed' | 'cancelled';

export interface GitQuickPushRecord {
  id: string;
  stage: GitQuickPushRecordStage;
  directory: string;
  repoUrl: string;
  branch: string;
  statusKey: I18nKey;
  statusParams?: I18nParams;
  steps?: GitQuickPushStep[];
  error: string | null;
  errorKey?: I18nKey;
  errorParams?: I18nParams;
  createdAt: number;
  contextSharedAt?: number;
}

interface GitQuickPushStore {
  tasks: Record<string, GitQuickPushTask | undefined>;
  records: Record<string, GitQuickPushRecord[] | undefined>;
  upsertTask: (sessionId: string, task: GitQuickPushTask) => void;
  updateTask: (sessionId: string, patch: Partial<GitQuickPushTask>) => void;
  clearTask: (sessionId: string) => void;
  markRecordsContextShared: (sessionId: string, recordIds: string[]) => void;
}

const RUNNING_STAGES: GitQuickPushStage[] = ['checking', 'committing', 'syncing', 'pushing'];
const RECONCILING_STAGE: GitQuickPushStage = 'reconciling';

const STAGE_VALUES: GitQuickPushStage[] = [
  'checking',
  'committing',
  'syncing',
  'pushing',
  'reconciling',
  'success',
  'noop',
  'conflict',
  'blocked',
  'failed',
  'ready-to-continue',
];

const STAGE_SET = new Set<GitQuickPushStage>(STAGE_VALUES);

const MAX_PERSISTED_TASKS = 30;
const MAX_RECORDS_PER_SESSION = 20;

export const QUICK_PUSH_SUCCESS_AUTO_DISMISS_MS = 3000;

const QUICK_PUSH_ACTIVE_STAGES: GitQuickPushStage[] = [
  'checking', 'committing', 'syncing', 'pushing', 'reconciling',
];

export const isQuickPushActiveStage = (stage: GitQuickPushStage): boolean => (
  QUICK_PUSH_ACTIVE_STAGES.includes(stage)
);

export const isQuickPushCardPinned = (stage: GitQuickPushStage): boolean => (
  stage !== 'noop' && stage !== 'success'
);

export const shouldShowQuickPushCard = (stage: GitQuickPushStage, autoDismissed: boolean): boolean => (
  stage !== 'noop' && !(stage === 'success' && autoDismissed)
);

export const normalizePersistedGitQuickPushTasks = <Value>(
  value: Value,
): Record<string, GitQuickPushTask | undefined> => normalizePersistedTasks(value);

const isRecordStage = (value: unknown): value is GitQuickPushRecordStage => (
  value === 'success' || value === 'noop' || value === 'failed' || value === 'cancelled'
);

const normalizeI18nParams = (value: unknown): I18nParams | undefined => (
  value && typeof value === 'object' && !Array.isArray(value) ? value as I18nParams : undefined
);

const normalizeSteps = (value: unknown): GitQuickPushStep[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const steps: GitQuickPushStep[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const candidate = raw as Partial<GitQuickPushStep>;
    if (candidate.key !== 'check' && candidate.key !== 'commit' && candidate.key !== 'sync' && candidate.key !== 'push') continue;
    if (candidate.status !== 'pending'
      && candidate.status !== 'running'
      && candidate.status !== 'done'
      && candidate.status !== 'failed'
      && candidate.status !== 'skipped') continue;
    steps.push({ key: candidate.key, status: candidate.status });
  }
  return steps.length > 0 ? steps : undefined;
};

const normalizePersistedRecords = (value: unknown): Record<string, GitQuickPushRecord[]> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};

  const normalized: Record<string, GitQuickPushRecord[]> = {};
  for (const [sessionId, rawRecords] of Object.entries(value as Record<string, unknown>)) {
    if (sessionId === 'draft') continue;
    if (!Array.isArray(rawRecords)) continue;
    const records: GitQuickPushRecord[] = [];
    for (const rawRecord of rawRecords) {
      if (!rawRecord || typeof rawRecord !== 'object' || Array.isArray(rawRecord)) continue;
      const candidate = rawRecord as Partial<GitQuickPushRecord>;
      if (!isRecordStage(candidate.stage)) continue;
      if (typeof candidate.statusKey !== 'string' || typeof candidate.createdAt !== 'number') continue;
      records.push({
        id: typeof candidate.id === 'string' ? candidate.id : `${sessionId}:${candidate.createdAt}`,
        stage: candidate.stage,
        directory: typeof candidate.directory === 'string' ? candidate.directory : '',
        repoUrl: typeof candidate.repoUrl === 'string' ? candidate.repoUrl : '',
        branch: typeof candidate.branch === 'string' ? candidate.branch : '',
        statusKey: candidate.statusKey as I18nKey,
        statusParams: normalizeI18nParams(candidate.statusParams),
        steps: normalizeSteps(candidate.steps),
        error: typeof candidate.error === 'string' ? candidate.error : null,
        errorKey: typeof candidate.errorKey === 'string' ? candidate.errorKey as I18nKey : undefined,
        errorParams: normalizeI18nParams(candidate.errorParams),
        createdAt: candidate.createdAt,
        contextSharedAt: typeof candidate.contextSharedAt === 'number' ? candidate.contextSharedAt : undefined,
      });
    }
    if (records.length > 0) normalized[sessionId] = records.slice(-MAX_RECORDS_PER_SESSION);
  }
  return normalized;
};

export const normalizePersistedGitQuickPushRecords = <Value>(
  value: Value,
): Record<string, GitQuickPushRecord[]> => normalizePersistedRecords(value);

const normalizePersistedTasks = (value: unknown): Record<string, GitQuickPushTask | undefined> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  const normalized: Record<string, GitQuickPushTask> = {};
  for (const [sessionId, rawTask] of Object.entries(value as Record<string, unknown>)) {
    if (sessionId === 'draft') continue;
    if (!rawTask || typeof rawTask !== 'object' || Array.isArray(rawTask)) continue;

    const task = rawTask as Partial<GitQuickPushTask>;
    const stage = task.stage;
    if (typeof stage !== 'string' || !STAGE_SET.has(stage as GitQuickPushStage)) continue;
    if (typeof task.sessionId !== 'string' || typeof task.directory !== 'string') continue;

    const wasRunning = RUNNING_STAGES.includes(stage as GitQuickPushStage);
    const wasReconciling = stage === RECONCILING_STAGE;
    const statusKey = typeof task.statusKey === 'string' ? task.statusKey as I18nKey : null;
    if (!statusKey) continue;

    const steps = Array.isArray(task.steps)
      ? task.steps.map((step) => (
        wasRunning && step.status === 'running' ? { ...step, status: 'failed' as const } : step
      ))
      : [];
    const statusParams = task.statusParams && typeof task.statusParams === 'object' && !Array.isArray(task.statusParams)
      ? task.statusParams as I18nParams
      : undefined;
    const errorKey = typeof task.errorKey === 'string' ? task.errorKey as I18nKey : undefined;
    const errorParams = task.errorParams && typeof task.errorParams === 'object' && !Array.isArray(task.errorParams)
      ? task.errorParams as I18nParams
      : undefined;

    const nextStage: GitQuickPushStage = wasRunning
      ? 'failed'
      : wasReconciling
        ? 'blocked'
        : stage as GitQuickPushStage;
    const nextStatusKey: I18nKey = wasRunning
      ? 'gitView.quickPush.status.interrupted'
      : wasReconciling
        ? 'gitView.quickPush.status.reconciliationRequired'
        : statusKey;

    normalized[sessionId] = {
      id: typeof task.id === 'string' ? task.id : `${sessionId}:${Date.now()}`,
      sessionId: task.sessionId,
      directory: task.directory,
      repoUrl: typeof task.repoUrl === 'string' ? task.repoUrl : '',
      branch: typeof task.branch === 'string' ? task.branch : '',
      stage: nextStage,
      statusKey: nextStatusKey,
      statusParams: wasRunning || wasReconciling ? undefined : statusParams,
      steps,
      conflictCount: typeof task.conflictCount === 'number' ? task.conflictCount : 0,
      error: wasRunning ? null : typeof task.error === 'string' ? task.error : null,
      errorKey: wasRunning ? 'gitView.quickPush.error.interruptedByReload' : errorKey,
      errorParams: wasRunning || wasReconciling ? undefined : errorParams,
      updatedAt: typeof task.updatedAt === 'number' ? task.updatedAt : Date.now(),
    };
  }

  return Object.fromEntries(
    Object.entries(normalized)
      .sort(([, left], [, right]) => right.updatedAt - left.updatedAt)
      .slice(0, MAX_PERSISTED_TASKS),
  );
};

export const useGitQuickPushStore = create<GitQuickPushStore>()(
  persist(
    (set) => ({
      tasks: {},
      records: {},
      upsertTask: (sessionId, task) => set((state) => ({
        tasks: { ...state.tasks, [sessionId]: task },
      })),
      updateTask: (sessionId, patch) => set((state) => {
        const current = state.tasks[sessionId];
        if (!current) return state;
        const next: GitQuickPushTask = { ...current, ...patch, updatedAt: Date.now() };
        if (!isRecordStage(next.stage) || current.stage === next.stage) {
          return {
            tasks: {
              ...state.tasks,
              [sessionId]: next,
            },
          };
        }
        const record: GitQuickPushRecord = {
          id: `${sessionId}:${next.updatedAt}`,
          stage: next.stage,
          directory: next.directory,
          repoUrl: next.repoUrl,
          branch: next.branch,
          statusKey: next.statusKey,
          statusParams: next.statusParams,
          steps: next.steps,
          error: next.error,
          errorKey: next.errorKey,
          errorParams: next.errorParams,
          createdAt: next.updatedAt,
        };
        const existing = state.records[sessionId] ?? [];
        return {
          tasks: {
            ...state.tasks,
            [sessionId]: next,
          },
          records: {
            ...state.records,
            [sessionId]: [...existing, record].slice(-MAX_RECORDS_PER_SESSION),
          },
        };
      }),
      clearTask: (sessionId) => set((state) => {
        const task = state.tasks[sessionId];
        if (!task) return state;
        const nextTasks = { ...state.tasks };
        delete nextTasks[sessionId];
        const shouldRecordCancelled = task.stage === 'conflict'
          || task.stage === 'blocked'
          || task.stage === 'ready-to-continue'
          || task.stage === 'reconciling';
        if (!shouldRecordCancelled) {
          return { tasks: nextTasks };
        }
        const createdAt = Date.now();
        const record: GitQuickPushRecord = {
          id: `${sessionId}:${createdAt}:cancelled`,
          stage: 'cancelled',
          directory: task.directory,
          repoUrl: task.repoUrl,
          branch: task.branch,
          statusKey: task.statusKey,
          statusParams: task.statusParams,
          steps: task.steps,
          error: null,
          createdAt,
        };
        const existing = state.records[sessionId] ?? [];
        return {
          tasks: nextTasks,
          records: {
            ...state.records,
            [sessionId]: [...existing, record].slice(-MAX_RECORDS_PER_SESSION),
          },
        };
      }),
      markRecordsContextShared: (sessionId, recordIds) => set((state) => {
        const records = state.records[sessionId];
        if (!records || recordIds.length === 0) return state;
        const ids = new Set(recordIds);
        const now = Date.now();
        let changed = false;
        const next = records.map((record) => {
          if (!ids.has(record.id) || record.contextSharedAt) return record;
          changed = true;
          return { ...record, contextSharedAt: now };
        });
        if (!changed) return state;
        return { records: { ...state.records, [sessionId]: next } };
      }),
    }),
    {
      name: 'git-quick-push-store',
      storage: createJSONStorage(() => getSafeSessionStorage()),
      partialize: (state) => ({ tasks: state.tasks, records: state.records }),
      merge: (persistedState, currentState) => {
        if (!persistedState || typeof persistedState !== 'object') return currentState;
        return {
          ...currentState,
          tasks: normalizePersistedTasks((persistedState as { tasks?: unknown }).tasks),
          records: normalizePersistedRecords((persistedState as { records?: unknown }).records),
        };
      },
    },
  ),
);
