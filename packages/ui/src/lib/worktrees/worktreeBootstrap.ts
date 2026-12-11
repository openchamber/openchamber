import * as gitHttp from '@/lib/gitApiHttp';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { normalizePath as normalizePathImpl } from '@/lib/pathNormalization';
import type { GitWorktreeBootstrapStatus } from '@/lib/api/types';
import { getRegisteredRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import { toast } from '@/components/ui';
import { formatMessage, useI18nStore, type I18nKey, type I18nParams } from '@/lib/i18n';

type WorktreeBootstrapState = GitWorktreeBootstrapStatus;
type WorktreeBootstrapFailureHandler = (status: GitWorktreeBootstrapStatus) => void;
type WorktreeBootstrapReadyHandler = (status: GitWorktreeBootstrapStatus) => void;

const CHECKOUT_TIMEOUT_MS = 5 * 60 * 1000;
const POLL_INTERVAL_MS = 250;

const normalizePath = (value: string | null | undefined): string => normalizePathImpl(value) ?? '';

const state = new Map<string, WorktreeBootstrapState>();
type WorktreeBootstrapTarget = 'git-ready' | 'setup-ready';

const waiters = new Map<string, { promise: Promise<void>; isCurrentVisit: () => boolean }>();
const lifecycleVersions = new Map<string, number>();
let nextLifecycleVersion = 0;
type WorktreeBootstrapWatcher = { cancelled: boolean; lifecycleVersion: number; runtimeKey: string };
const watchers = new Map<string, WorktreeBootstrapWatcher>();

const getKey = (directory: string): string => {
  const path = normalizePath(directory);
  return path && `${getRuntimeKey()}\n${path}`;
};
const getWaiterKey = (key: string, target: WorktreeBootstrapTarget): string => `${key}\n${target}`;

const bootstrapListeners = new Set<() => void>();

const notifyBootstrapListeners = (): void => {
  for (const listener of bootstrapListeners) {
    listener();
  }
};

export const subscribeWorktreeBootstrapState = (listener: () => void): (() => void) => {
  bootstrapListeners.add(listener);
  return () => {
    bootstrapListeners.delete(listener);
  };
};

const startLifecycle = (key: string): void => {
  const watcher = watchers.get(key);
  if (watcher) {
    watcher.cancelled = true;
    watchers.delete(key);
  }

  waiters.delete(getWaiterKey(key, 'git-ready'));
  waiters.delete(getWaiterKey(key, 'setup-ready'));

  const version = ++nextLifecycleVersion;
  lifecycleVersions.set(key, version);
};

const isCurrentLifecycle = (key: string, version: number): boolean => lifecycleVersions.get(key) === version;

const phaseRank = (phase: GitWorktreeBootstrapStatus['phase']): number => {
  switch (phase) {
    case 'setup-ready':
      return 2;
    case 'git-ready':
      return 1;
    case 'directory-created':
    default:
      return 0;
  }
};

const isWithinCheckoutDeadline = (key: string, startedAt: number, checkoutTimeoutMs: number): boolean =>
  phaseRank(state.get(key)?.phase) >= phaseRank('git-ready') || Date.now() - startedAt < checkoutTimeoutMs;

const storePolledState = (
  key: string,
  next: WorktreeBootstrapState,
  lifecycleVersion: number,
): WorktreeBootstrapState | null => {
  if (!isCurrentLifecycle(key, lifecycleVersion)) {
    return null;
  }

  const current = state.get(key);
  const wouldRegressReadyState = current?.status === 'ready' && next.status === 'pending';
  const wouldRegressPendingPhase = current?.status === 'pending'
    && next.status === 'pending'
    && phaseRank(next.phase) < phaseRank(current.phase);

  if (current?.status === 'failed' || wouldRegressReadyState || wouldRegressPendingPhase) {
    return current;
  }

  state.set(key, next);
  notifyBootstrapListeners();
  return next;
};

const getGitWorktreeBootstrapStatus = async (directory: string): Promise<GitWorktreeBootstrapStatus> => {
  const runtimeGit = getRegisteredRuntimeAPIs()?.git;
  if (runtimeGit?.worktree?.bootstrapStatus) {
    return runtimeGit.worktree.bootstrapStatus(directory);
  }
  if (runtimeGit?.getGitWorktreeBootstrapStatus) {
    return runtimeGit.getGitWorktreeBootstrapStatus(directory);
  }
  return gitHttp.getGitWorktreeBootstrapStatus(directory);
};

export const markWorktreeBootstrapPending = (directory: string): void => {
  const key = getKey(directory);
  if (!key) {
    return;
  }
  startLifecycle(key);
  state.set(key, {
    status: 'pending',
    phase: 'directory-created',
    error: null,
    updatedAt: Date.now(),
  });
  notifyBootstrapListeners();
};

export const clearWorktreeBootstrapState = (directory: string): void => {
  const key = getKey(directory);
  if (!key) {
    return;
  }
  startLifecycle(key);
  state.delete(key);
  lifecycleVersions.delete(key);
  notifyBootstrapListeners();
};

export const setWorktreeBootstrapState = (directory: string, next: WorktreeBootstrapState): void => {
  const key = getKey(directory);
  if (!key) {
    return;
  }
  startLifecycle(key);
  state.set(key, next);
  notifyBootstrapListeners();
};

export const getWorktreeBootstrapState = (directory: string): WorktreeBootstrapState | null => {
  const key = getKey(directory);
  if (!key) {
    return null;
  }
  return state.get(key) ?? null;
};

const t = (key: I18nKey, params?: I18nParams): string => {
  const dictionary = useI18nStore.getState().dictionary;
  return formatMessage(dictionary, key, params);
};

const createFailedStatus = (error: string): GitWorktreeBootstrapStatus => ({
  status: 'failed',
  error,
  updatedAt: Date.now(),
});

const bootstrapFailureDescription = (status: GitWorktreeBootstrapStatus): string => {
  switch (status.errorCode) {
    case 'AUTHENTICATION_REQUIRED':
      return t('worktree.bootstrap.toast.authorizationRequired');
    case 'GIT_LFS_CLIENT_MISSING':
      return t('worktree.bootstrap.toast.lfsClientMissing');
    case 'INVALID_REQUEST':
      return t('worktree.bootstrap.toast.invalidConfiguration');
    case 'CHECKOUT_TOO_LARGE':
      return t('worktree.bootstrap.toast.repositoryTooManyFiles');
    case 'BRANCH_NAME_CONFLICT':
      return t('worktree.bootstrap.toast.branchNameConflict');
    case 'SUBMODULE_SOURCE_LOCAL':
      return t('worktree.bootstrap.toast.submoduleSourceLocal');
    case 'LFS_SOURCE_LOCAL':
      return t('worktree.bootstrap.toast.lfsSourceLocal');
    case 'CANCELLED':
      return t('worktree.bootstrap.toast.cancelled');
    case 'TIMEOUT':
      return t('worktree.bootstrap.toast.timeoutDescription');
    case 'TRANSPORT_FAILED':
      return t('worktree.bootstrap.toast.transportFailed');
    default:
      return status.error || t('worktree.bootstrap.toast.failedDescription');
  }
};

const markBootstrapFailed = (
  directory: string,
  error: string,
  onFailed?: WorktreeBootstrapFailureHandler,
): GitWorktreeBootstrapStatus => {
  const failed = createFailedStatus(error);
  setWorktreeBootstrapState(directory, failed);
  onFailed?.(failed);
  return failed;
};

const hasReachedTarget = (status: GitWorktreeBootstrapStatus, target: WorktreeBootstrapTarget): boolean => {
  if (status.status === 'ready') return true;
  if (target === 'git-ready' && (status.phase === 'git-ready' || status.phase === 'setup-ready')) return true;
  return false;
};

const pollWorktreeBootstrapUntilSettled = async (
  directory: string,
  key: string,
  lifecycleVersion: number,
  target: WorktreeBootstrapTarget,
  isCurrentVisit: () => boolean,
): Promise<void> => {
  const startedAt = Date.now();
  const reachedWhileAsleep = (): boolean => {
    if (!isCurrentVisit() || !isCurrentLifecycle(key, lifecycleVersion)) throw new Error('Worktree bootstrap wait was cancelled');
    const known = state.get(key);
    if (known && hasReachedTarget(known, target)) return true;
    if (known?.status === 'failed') throw new Error(known.error || 'Worktree bootstrap failed');
    return false;
  };

  while (isWithinCheckoutDeadline(key, startedAt, CHECKOUT_TIMEOUT_MS)) {
    const result = await getGitWorktreeBootstrapStatus(directory);
    const current = isCurrentVisit() ? storePolledState(key, result, lifecycleVersion) : null;
    if (!current) {
      throw new Error('Worktree bootstrap wait was cancelled');
    }

    if (hasReachedTarget(current, target)) {
      return;
    }

    if (current.status === 'failed') {
      throw new Error(current.error || 'Worktree bootstrap failed');
    }

    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    if (reachedWhileAsleep()) return;
  }

  const failed = markBootstrapFailed(directory, t('worktree.bootstrap.toast.timeoutDescription'));
  throw new Error(failed.error || 'Timed out waiting for worktree bootstrap');
};

const pollWorktreeBootstrapInBackground = async (
  directory: string,
  key: string,
  watcher: WorktreeBootstrapWatcher,
  checkoutTimeoutMs: number,
  pollIntervalMs: number,
  onFailed?: WorktreeBootstrapFailureHandler,
  onReady?: WorktreeBootstrapReadyHandler,
): Promise<void> => {
  let startedAt = Date.now();
  let visit = captureRuntimeInstance();
  const onItsServer = () => getRuntimeKey() === watcher.runtimeKey;
  const withinDeadline = () => {
    if (!onItsServer() || !visit()) {
      startedAt = Date.now();
      visit = captureRuntimeInstance();
    }
    return isWithinCheckoutDeadline(key, startedAt, checkoutTimeoutMs);
  };
  const fail = (error: string) => {
    const failed = markBootstrapFailed(directory, error, onFailed);
    toast.error(t('worktree.bootstrap.toast.failed'), { description: failed.error || t('worktree.bootstrap.toast.failedDescription') });
  };

  while (!watcher.cancelled && withinDeadline()) {
    const answer = onItsServer() ? await getGitWorktreeBootstrapStatus(directory).then(
      (status) => ({ status }),
      (error) => ({ failure: error instanceof Error ? error.message : String(error) }),
    ) : null;
    if (watcher.cancelled) {
      return;
    }
    if (answer && onItsServer()) {
      if ('failure' in answer) {
        fail(answer.failure);
        return;
      }
      const current = storePolledState(key, answer.status, watcher.lifecycleVersion);
      if (!current) {
        return;
      }

      if (current.status === 'ready') {
        onReady?.(current);
        return;
      }

      if (current.status === 'failed') {
        onFailed?.(current);
        toast.error(t('worktree.bootstrap.toast.failed'), {
          description: bootstrapFailureDescription(current),
        });
        return;
      }
    }

    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }

  if (!watcher.cancelled) fail(t('worktree.bootstrap.toast.timeoutDescription'));
};

export const startWorktreeBootstrapWatcher = (
  directory: string,
  options?: {
    checkoutTimeoutMs?: number;
    pollIntervalMs?: number;
    onFailed?: WorktreeBootstrapFailureHandler;
    onReady?: WorktreeBootstrapReadyHandler;
  },
): void => {
  const key = getKey(directory);
  if (!key) {
    return;
  }

  const current = state.get(key);
  if (current?.status !== 'pending') {
    return;
  }

  if (watchers.has(key)) {
    return;
  }

  const watcher = {
    cancelled: false,
    lifecycleVersion: lifecycleVersions.get(key) ?? 0,
    runtimeKey: getRuntimeKey(),
  };
  void pollWorktreeBootstrapInBackground(
    directory,
    key,
    watcher,
    options?.checkoutTimeoutMs ?? CHECKOUT_TIMEOUT_MS,
    options?.pollIntervalMs ?? POLL_INTERVAL_MS,
    options?.onFailed,
    options?.onReady,
  ).catch((error) => {
    if (watcher.cancelled || getRuntimeKey() !== watcher.runtimeKey) {
      return;
    }
    const failed = markBootstrapFailed(
      directory,
      error instanceof Error ? error.message : String(error),
      options?.onFailed,
    );
    toast.error(t('worktree.bootstrap.toast.failed'), {
      description: failed.error || t('worktree.bootstrap.toast.failedDescription'),
    });
  }).finally(() => {
    if (watchers.get(key) === watcher) {
      watchers.delete(key);
    }
  });
  watchers.set(key, watcher);
};

export const adoptFailedWorktreeBootstrap = async (directory: string, isCurrent: () => boolean): Promise<boolean> => {
  const key = getKey(directory);
  if (!key || !isCurrent()) {
    return false;
  }
  const known = state.get(key);
  if (known) {
    return known.status === 'failed';
  }

  const result = await getGitWorktreeBootstrapStatus(directory).catch(() => null);
  if (!isCurrent()) {
    return false;
  }
  const current = state.get(key);
  if (current) {
    return current.status === 'failed';
  }
  if (result?.status !== 'failed') {
    return false;
  }

  state.set(key, result);
  notifyBootstrapListeners();
  toast.error(t('worktree.bootstrap.toast.failed'), {
    description: bootstrapFailureDescription(result),
  });
  return true;
};

const waitForWorktreePhase = async (
  directory: string,
  target: WorktreeBootstrapTarget,
): Promise<void> => {
  const key = getKey(directory);
  if (!key) {
    return;
  }

  const current = state.get(key);
  if (!current) {
    return;
  }

  if (hasReachedTarget(current, target)) {
    return;
  }
  if (current?.status === 'failed') {
    throw new Error(current.error || 'Worktree bootstrap failed');
  }

  const waiterKey = getWaiterKey(key, target);
  const existing = waiters.get(waiterKey);
  if (existing?.isCurrentVisit()) {
    return existing.promise;
  }

  const isCurrentVisit = captureRuntimeInstance();
  const lifecycleVersion = lifecycleVersions.get(key) ?? 0;
  const pending = pollWorktreeBootstrapUntilSettled(directory, key, lifecycleVersion, target, isCurrentVisit).finally(() => {
    if (waiters.get(waiterKey)?.promise === pending) {
      waiters.delete(waiterKey);
    }
  });
  waiters.set(waiterKey, { promise: pending, isCurrentVisit });
  return pending;
};

export const waitForWorktreeGitReady = (directory: string): Promise<void> =>
  waitForWorktreePhase(directory, 'git-ready');

export const waitForWorktreeBootstrap = (directory: string): Promise<void> =>
  waitForWorktreePhase(directory, 'setup-ready');
