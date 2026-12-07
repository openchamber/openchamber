import type { I18nKey } from '@/lib/i18n';
import type { QuickPushAPI, QuickPushPreflightResult, QuickPushPreflightSnapshot } from '@maduoduo/shared/quick-push';
import type { GitAPI } from '@/lib/api/types';
import { getRegisteredRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import { useConfigStore } from '@/stores/useConfigStore';
import { useGitConflictStore } from '@maduoduo/ui/stores/useGitConflictStore';
import {
  useGitQuickPushStore,
  type GitQuickPushStep,
  type GitQuickPushStepStatus,
  type GitQuickPushTask,
} from '@maduoduo/ui/stores/useGitQuickPushStore';
import { useSelectionStore } from '@/sync/selection-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { getQuickPushAPI, QuickPushUnavailableError } from './api';

type StepKey = GitQuickPushStep['key'];

interface QuickPushModel {
  providerId: string;
  modelId: string;
}

interface QuickPushControllerDeps {
  api: QuickPushAPI;
  git: Pick<GitAPI, 'continueMerge'> & Partial<Pick<GitAPI, 'getRemotes'>>;
  resolveModel: (sessionId: string) => QuickPushModel | null;
}

interface CodedError {
  code?: string;
}

const isCodedError = (value: unknown): value is CodedError => value !== null && value !== undefined;

const createSteps = (): GitQuickPushStep[] => ([
  { key: 'check', status: 'pending' },
  { key: 'commit', status: 'pending' },
  { key: 'sync', status: 'pending' },
  { key: 'push', status: 'pending' },
]);

const updateSteps = (
  steps: GitQuickPushStep[],
  key: StepKey,
  status: GitQuickPushStepStatus,
): GitQuickPushStep[] => steps.map((step) => (step.key === key ? { ...step, status } : step));

const failRunningSteps = (steps: GitQuickPushStep[]): GitQuickPushStep[] => (
  steps.map((step) => (step.status === 'running' ? { ...step, status: 'failed' } : step))
);

const parseTrackingRef = (tracking: string | null): { remote: string; branch: string } | null => {
  const value = String(tracking || '').trim();
  const slashIndex = value.indexOf('/');
  if (slashIndex <= 0 || slashIndex === value.length - 1) return null;
  return { remote: value.slice(0, slashIndex), branch: value.slice(slashIndex + 1) };
};

const OPERATION_STATUS_KEYS: Record<string, I18nKey> = {
  rebase: 'gitView.quickPush.status.operationInProgressRebase',
  'cherry-pick': 'gitView.quickPush.status.operationInProgressCherryPick',
  revert: 'gitView.quickPush.status.operationInProgressRevert',
};

const conflictStatus = (count: number): Pick<GitQuickPushTask, 'statusKey' | 'statusParams'> => (
  count === 1
    ? { statusKey: 'gitView.quickPush.status.conflictFilesOne' }
    : { statusKey: 'gitView.quickPush.status.conflictFilesOther', statusParams: { count } }
);

const errorCodeOf = (error: unknown): string => (
  isCodedError(error) && typeof error.code === 'string' ? error.code : ''
);

const errorMessageOf = (error: unknown): string => (
  error instanceof Error ? error.message : String(error)
);

const errorKeyForCode = (code: string): I18nKey | undefined => {
  if (code === 'AI_COMMIT_PLAN_FAILED') return 'gitView.quickPush.error.aiCommitFailed';
  if (code === 'AI_PUSH_TARGET_FAILED') return 'gitView.quickPush.error.aiPushTargetFailed';
  if (code === 'INVALID_PUSH_TARGET' || code === 'UNKNOWN_REMOTE' || code === 'UNSAFE_TRUNK_TARGET') {
    return 'gitView.quickPush.error.aiPushTargetUnsafe';
  }
  if (code === 'STALE_HEAD') return 'gitView.quickPush.error.staleHead';
  if (code === 'UNRESOLVED_CONFLICTS') return 'gitView.quickPush.error.unresolvedConflicts';
  if (code === 'MERGE_COMMIT_FAILED') return 'gitView.quickPush.error.mergeCommitFailed';
  if (code === 'QUICK_PUSH_TIMEOUT') return 'gitView.quickPush.error.timeout';
  if (code.startsWith('QUICK_PUSH_BINDING') || code === 'RUNTIME_UNSUPPORTED') {
    return 'gitView.quickPush.error.bindingUnavailable';
  }
  return undefined;
};

const failWithCode = (code: string): Error => Object.assign(new Error(code), { code });

const STEP_TIMEOUT_MS = 120_000;

const withStepTimeout = <T>(work: Promise<T>, timeoutMs: number = STEP_TIMEOUT_MS): Promise<T> => (
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(Object.assign(new Error('Quick push step timed out'), { code: 'QUICK_PUSH_TIMEOUT' }));
    }, timeoutMs);
    work.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  })
);

const defaultResolveModel = (sessionId: string): QuickPushModel | null => {
  const choice = useSessionUIStore.getState().getLastUserChoice(sessionId)
    ?? useSelectionStore.getState().lastUsedProvider;
  if (choice?.providerID && choice.modelID) {
    return { providerId: choice.providerID, modelId: choice.modelID };
  }
  const config = useConfigStore.getState();
  if (config.currentProviderId && config.currentModelId) {
    return { providerId: config.currentProviderId, modelId: config.currentModelId };
  }
  return null;
};

const resolveDefaultDeps = (): QuickPushControllerDeps | null => {
  const api = getQuickPushAPI();
  if (!api) return null;
  const git = getRegisteredRuntimeAPIs()?.git;
  if (!git) return null;
  return {
    api,
    git,
    resolveModel: defaultResolveModel,
  };
};

const openConflictManager = (directory: string, sessionId: string): void => {
  useGitConflictStore.getState().openManager({ directory, sessionId });
};

const blockedTaskPatch = (
  operation: QuickPushPreflightSnapshot['operation'],
): Pick<GitQuickPushTask, 'statusKey' | 'statusParams'> => {
  if (operation && OPERATION_STATUS_KEYS[operation]) {
    return { statusKey: OPERATION_STATUS_KEYS[operation] };
  }
  return {
    statusKey: 'gitView.quickPush.status.operationInProgressOther',
    statusParams: { operation: operation ?? 'unknown' },
  };
};

export const runGitQuickPush = async (
  options: { directory: string; sessionId: string },
  overrides: Partial<QuickPushControllerDeps> = {},
): Promise<GitQuickPushTask | null> => {
  const { directory, sessionId } = options;
  const store = useGitQuickPushStore.getState();
  const existing = store.tasks[sessionId];
  if (existing && ['checking', 'committing', 'syncing', 'pushing', 'reconciling'].includes(existing.stage)) {
    return existing;
  }

  const defaultDeps = resolveDefaultDeps();
  const api = overrides.api ?? defaultDeps?.api;
  const git = overrides.git ?? defaultDeps?.git;
  const resolveModel = overrides.resolveModel ?? defaultDeps?.resolveModel;
  if (!api || !git || !resolveModel) throw new QuickPushUnavailableError();

  let steps = createSteps();
  let continuedMerge = false;
  const startedAt = Date.now();
  const patch = (next: Partial<GitQuickPushTask>) => {
    useGitQuickPushStore.getState().updateTask(sessionId, next);
  };
  const current = (): GitQuickPushTask | null => useGitQuickPushStore.getState().tasks[sessionId] ?? null;

  store.upsertTask(sessionId, {
    id: `${sessionId}:${startedAt}`,
    sessionId,
    directory,
    repoUrl: '',
    branch: '',
    stage: 'checking',
    statusKey: 'gitView.quickPush.status.checking',
    steps,
    conflictCount: 0,
    error: null,
    updatedAt: startedAt,
  });

  try {
    const model = resolveModel(sessionId);

    const preflight = await withStepTimeout(api.preflight(directory));
    const remotes = git.getRemotes ? await withStepTimeout(git.getRemotes(directory).catch(() => [])) : [];
    const trackingRemote = parseTrackingRef(preflight.snapshot.tracking)?.remote;
    const repoUrl = (remotes.find((remote) => remote.name === trackingRemote) ?? remotes[0])?.fetchUrl ?? '';
    patch({ repoUrl });
    if (preflight.kind === 'conflict') {
      steps = updateSteps(steps, 'check', 'done');
      patch({
        stage: 'conflict',
        ...conflictStatus(preflight.snapshot.conflictFiles.length),
        steps,
        conflictCount: preflight.snapshot.conflictFiles.length,
        branch: preflight.snapshot.branch,
      });
      openConflictManager(directory, sessionId);
      return current();
    }
    if (preflight.kind === 'blocked') {
      patch({ stage: 'blocked', ...blockedTaskPatch(preflight.snapshot.operation), steps, branch: preflight.snapshot.branch });
      return current();
    }
    let ready: QuickPushPreflightResult = preflight;
    if (preflight.kind === 'merge-pending') {
      if (!git.continueMerge) throw new Error('Continue merge is unavailable');
      patch({ stage: 'committing', statusKey: 'gitView.quickPush.status.completingMerge', steps: updateSteps(steps, 'commit', 'running') });
      const merged = await withStepTimeout(git.continueMerge(directory));
      if (!merged.success || merged.conflict) {
        const afterMerge = await api.preflight(directory);
        if (afterMerge.kind === 'conflict') {
          steps = updateSteps(steps, 'commit', 'pending');
          patch({
            stage: 'conflict',
            ...conflictStatus(afterMerge.snapshot.conflictFiles.length),
            steps,
            conflictCount: afterMerge.snapshot.conflictFiles.length,
          });
          openConflictManager(directory, sessionId);
          return current();
        }
        throw failWithCode(merged.conflict ? 'UNRESOLVED_CONFLICTS' : 'MERGE_COMMIT_FAILED');
      }
      steps = updateSteps(steps, 'commit', 'done');
      continuedMerge = true;
      ready = await withStepTimeout(api.preflight(directory));
    }

    if (ready.kind === 'conflict') {
      steps = updateSteps(steps, 'check', 'done');
      patch({
        stage: 'conflict',
        ...conflictStatus(ready.snapshot.conflictFiles.length),
        steps,
        conflictCount: ready.snapshot.conflictFiles.length,
        branch: ready.snapshot.branch,
      });
      openConflictManager(directory, sessionId);
      return current();
    }
    if (ready.kind === 'blocked') {
      patch({ stage: 'blocked', ...blockedTaskPatch(ready.snapshot.operation), steps, branch: ready.snapshot.branch });
      return current();
    }
    if (ready.kind === 'merge-pending') {
      patch({
        stage: 'blocked',
        statusKey: 'gitView.quickPush.status.operationInProgressOther',
        statusParams: { operation: 'merge' },
        steps,
        branch: ready.snapshot.branch,
      });
      return current();
    }

    const snapshot = ready.snapshot;
    patch({ branch: snapshot.branch });
    steps = updateSteps(steps, 'check', 'done');

    let committed = false;
    if (snapshot.files.length > 0) {
      patch({ stage: 'committing', statusKey: 'gitView.quickPush.status.committing', steps: updateSteps(steps, 'commit', 'running') });
      const planInput: Parameters<QuickPushAPI['planCommit']>[0] = {
        directory,
        changedFiles: snapshot.files.map((file) => file.path),
      };
      if (model?.providerId) planInput.preferredProviderID = model.providerId;
      if (model?.modelId) planInput.preferredModelID = model.modelId;
      const plan = await withStepTimeout(api.planCommit(planInput));
      if (plan.files.length === 0 || !plan.subject) {
        steps = updateSteps(steps, 'commit', 'skipped');
      } else {
        const commitInput: Parameters<QuickPushAPI['commit']>[0] = {
          directory,
          subject: plan.subject,
          files: plan.files,
        };
        if (snapshot.expectedHead !== undefined) commitInput.expectedHead = snapshot.expectedHead;
        await withStepTimeout(api.commit(commitInput));
        committed = true;
        steps = updateSteps(steps, 'commit', 'done');
      }
    } else {
      steps = updateSteps(steps, 'commit', 'skipped');
    }

    patch({ stage: 'syncing', statusKey: 'gitView.quickPush.status.syncing', steps: updateSteps(steps, 'sync', 'running') });
    const tracking = parseTrackingRef(snapshot.tracking);
    if (!tracking) {
      steps = updateSteps(steps, 'sync', 'skipped');
    } else {
      const sync = await withStepTimeout(api.sync({
        directory,
        localBranch: snapshot.branch,
        remoteBranch: tracking.branch,
        remoteName: tracking.remote,
      }));
      if (sync.kind === 'conflict') {
        steps = updateSteps(steps, 'sync', 'failed');
        patch({
          stage: 'conflict',
          ...conflictStatus(sync.conflictFiles.length),
          steps,
          conflictCount: sync.conflictFiles.length,
        });
        openConflictManager(directory, sessionId);
        return current();
      }
      if (sync.kind === 'reconcile') {
        patch({
          stage: 'reconciling',
          statusKey: 'gitView.quickPush.status.reconciling',
          steps,
          error: sync.error?.message ?? null,
        });
        return current();
      }
      if (sync.kind === 'failed') throw new Error(sync.message);
      steps = updateSteps(steps, 'sync', 'done');
    }

    const after = await withStepTimeout(api.preflight(directory));
    if (after.kind === 'conflict') {
      patch({
        stage: 'conflict',
        ...conflictStatus(after.snapshot.conflictFiles.length),
        steps,
        conflictCount: after.snapshot.conflictFiles.length,
      });
      openConflictManager(directory, sessionId);
      return current();
    }
    if (after.kind !== 'ready') {
      patch({ stage: 'blocked', ...blockedTaskPatch(after.snapshot.operation), steps });
      return current();
    }

    const afterReady = after.snapshot;
    patch({ branch: afterReady.branch });
    const hadSync = afterReady.ahead > 0 || snapshot.behind > 0;
    let pushed = false;

    if (afterReady.ahead > 0 || committed) {
      patch({ stage: 'pushing', statusKey: 'gitView.quickPush.status.pushing', steps: updateSteps(steps, 'push', 'running') });
      const targetInput: Parameters<QuickPushAPI['planPushTarget']>[0] = {
        directory,
        branch: afterReady.branch,
        tracking: afterReady.tracking ?? '',
        remotes: afterReady.remotes,
      };
      if (model?.providerId) targetInput.preferredProviderID = model.providerId;
      if (model?.modelId) targetInput.preferredModelID = model.modelId;
      const target = await withStepTimeout(api.planPushTarget(targetInput));
      if (!afterReady.expectedHead) throw new Error('Cannot publish without a HEAD commit');
      const outcome = await withStepTimeout(api.publish({
        directory,
        localBranch: afterReady.branch,
        expectedHead: afterReady.expectedHead,
        target,
      }));
      if (outcome.state === 'partial' || outcome.state === 'outcome-unknown') {
        patch({
          stage: 'reconciling',
          statusKey: 'gitView.quickPush.status.reconciling',
          steps,
          error: outcome.error?.message ?? null,
        });
        return current();
      }
      if (outcome.state !== 'succeeded') {
        throw new Error(outcome.error?.message || 'Push failed');
      }
      steps = updateSteps(steps, 'push', 'done');
      pushed = true;
    } else {
      steps = updateSteps(steps, 'push', 'skipped');
    }

    const hadCommit = committed || continuedMerge;
    if (!hadCommit && !hadSync) {
      patch({ stage: 'noop', statusKey: 'gitView.quickPush.status.noContent', steps, error: null });
      return current();
    }

    patch({
      stage: 'success',
      statusKey: hadCommit
        ? 'gitView.quickPush.status.committedAndPushed'
        : pushed
          ? 'gitView.quickPush.status.pushed'
          : 'gitView.quickPush.status.syncedOnly',
      steps,
      error: null,
      branch: afterReady.branch,
    });
    return current();
  } catch (error) {
    const code = errorCodeOf(error);
    const message = errorMessageOf(error);
    const knownStatus = code === 'CONFLICT_CHECK_FAILED'
      ? 'gitView.quickPush.status.conflictCheckFailed'
      : 'gitView.quickPush.status.failed';
    const errorKey = code === 'CONFLICT_CHECK_FAILED' ? undefined : errorKeyForCode(code);
    patch({
      stage: 'failed',
      statusKey: knownStatus,
      steps: failRunningSteps(steps),
      error: errorKey ? null : message,
      errorKey,
    });
    return current();
  }
};
