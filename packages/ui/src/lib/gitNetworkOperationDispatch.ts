import type { GitAPI, GitNetworkOperation, GitNetworkOperationPlan, GitNetworkOperationRequest } from '@/lib/api/types';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { gitOperationRecoveryOwner, isCompleteSyncSuccess } from '@/lib/source-control/git-operation-recovery';

export class BoundGitNetworkOperationError extends Error {
  readonly code:
    | 'binding-required'
    | 'anonymous-read-only'
    | 'binding-needs-attention'
    | 'branch-required'
    | 'publish-target-required'
    | 'publish-cancelled'
    | 'publish-selection-stale'
    | 'tracking-required'
    | 'tracking-remote-mismatch'
    | 'binding-remote-missing'
    | 'stale-runtime'
    | 'contributor-publish-cancelled'
    | 'contributor-publish-cancelled-after-update'
    | 'review-option-invalid'
    | 'operation-unavailable'
    | 'operation-result'
    | 'operation-storage'
    | 'invalid-terminal-state';

  constructor(code: BoundGitNetworkOperationError['code']) {
    super(code);
    this.name = 'BoundGitNetworkOperationError';
    this.code = code;
  }
}

export type GitOperationRead = {
  runtimeKey: string;
  operation: GitNetworkOperation;
  availability: 'available' | 'unavailable';
};

export class GitOperationResultError extends BoundGitNetworkOperationError {
  constructor(readonly read: GitOperationRead, code: BoundGitNetworkOperationError['code'] = read.availability === 'unavailable' ? 'operation-unavailable' : 'operation-result') {
    super(code);
    this.name = 'GitOperationResultError';
    if (read.availability === 'available' && 'error' in read.operation) this.message = read.operation.error.message;
  }
}

export const isGitOperationUnresolved = (read: GitOperationRead): boolean => read.availability === 'unavailable'
  || read.operation.state === 'planned' || read.operation.state === 'running' || read.operation.state === 'outcome-unknown';

const acceptOperation = (read: GitOperationRead, operation: GitNetworkOperation, runtimeKey: () => string): GitOperationRead => {
  if (runtimeKey() !== read.runtimeKey || operation.runtimeIdentity.id !== read.operation.runtimeIdentity.id
    || operation.runtimeIdentity.platform !== read.operation.runtimeIdentity.platform) {
    throw new GitOperationResultError({ ...read, availability: 'unavailable' }, 'stale-runtime');
  }
  if (operation.operationId !== read.operation.operationId || JSON.stringify(operation.target) !== JSON.stringify(read.operation.target)) {
    throw new GitOperationResultError({ ...read, availability: 'unavailable' }, 'invalid-terminal-state');
  }
  if (read.operation.state !== 'planned' && read.operation.state !== 'running' && operation.state !== read.operation.state) {
    throw new GitOperationResultError({ ...read, availability: 'unavailable' }, 'invalid-terminal-state');
  }
  if (read.operation.completedSteps.some((step) => !operation.completedSteps.includes(step))
    || read.operation.stepResults?.some((step) => step.status === 'succeeded'
      && !operation.stepResults?.some((next) => next.step === step.step && next.status === 'succeeded'))) {
    throw new GitOperationResultError({ ...read, availability: 'unavailable' }, 'invalid-terminal-state');
  }
  if (operation.state === 'succeeded' && operation.target.operation === 'sync') {
    if (!isCompleteSyncSuccess(operation.stepResults)) {
      throw new GitOperationResultError({ ...read, availability: 'unavailable' }, 'invalid-terminal-state');
    }
  }
  return { ...read, operation, availability: 'available' };
};

export const refreshGitOperation = async (
  git: Pick<GitAPI, 'getNetworkOperation' | 'cancelNetworkOperation'>,
  read: GitOperationRead,
  action: 'refresh' | 'cancel' = 'refresh',
  runtimeKey = getRuntimeKey,
  isCurrent: () => boolean = () => true,
): Promise<GitOperationRead> => {
  if (runtimeKey() !== read.runtimeKey || !isCurrent()) return { ...read, availability: 'unavailable' };
  if (action === 'cancel' && read.operation.state !== 'planned' && read.operation.state !== 'running') return read;
  let latest = read;
  try {
    if (action === 'cancel') {
      latest = acceptOperation(read, await git.getNetworkOperation(read.operation.operationId), runtimeKey);
      if (!isCurrent()) return { ...latest, availability: 'unavailable' };
      if (latest.operation.state !== 'planned' && latest.operation.state !== 'running') return latest;
      return acceptOperation(latest, await git.cancelNetworkOperation(read.operation.operationId), runtimeKey);
    }
    const operation = await git.getNetworkOperation(read.operation.operationId);
    if (!isCurrent()) return { ...read, availability: 'unavailable' };
    return acceptOperation(read, operation, runtimeKey);
  } catch {
    return { ...latest, availability: 'unavailable' };
  }
};

export const executePlan = async (
  git: Pick<GitAPI, 'executeNetworkOperation' | 'getNetworkOperation'>,
  plan: GitNetworkOperationPlan,
  runtimeKey: () => string,
  capturedRuntime: string,
  onOperation?: (read: GitOperationRead) => void,
  isCurrentVisit?: () => boolean,
): Promise<Extract<GitNetworkOperation, { state: 'succeeded' }>> => {
  let read: GitOperationRead = { runtimeKey: capturedRuntime, operation: plan, availability: 'available' };
  onOperation?.(read);
  try { await gitOperationRecoveryOwner.remember(capturedRuntime, plan); } catch {
    throw new GitOperationResultError(read, 'operation-storage');
  }
  if (runtimeKey() !== capturedRuntime || isCurrentVisit?.() === false) throw new GitOperationResultError({ ...read, availability: 'unavailable' }, 'stale-runtime');
  try {
    read = acceptOperation(read, await git.executeNetworkOperation(plan.operationId), runtimeKey);
  } catch (error) {
    if (error instanceof GitOperationResultError) {
      if (isCurrentVisit?.() !== false) onOperation?.(error.read);
      throw error;
    }
    read = { ...read, availability: 'unavailable' };
    if (runtimeKey() === capturedRuntime && isCurrentVisit?.() !== false) {
      try { read = acceptOperation(read, await git.getNetworkOperation(plan.operationId), runtimeKey); } catch { /* Keep the operation reference as unavailable. */ }
    }
  }
  if (isCurrentVisit?.() !== false) onOperation?.(read);
  try { await gitOperationRecoveryOwner.complete(read, () => runtimeKey() === capturedRuntime); } catch {
    throw new GitOperationResultError(read, 'operation-storage');
  }
  if (read.availability === 'unavailable' || read.operation.state !== 'succeeded') throw new GitOperationResultError(read);
  return read.operation;
};

export const planOperation = async (
  git: Pick<GitAPI, 'planNetworkOperation'>,
  request: GitNetworkOperationRequest,
  runtimeKey: () => string,
  capturedRuntime: string,
  onOperation?: (read: GitOperationRead) => void,
  isCurrentVisit?: () => boolean,
): Promise<GitNetworkOperationPlan> => {
  const plan = await gitOperationRecoveryOwner.plan(git, request, capturedRuntime, () => runtimeKey() === capturedRuntime && isCurrentVisit?.() !== false);
  if (isCurrentVisit?.() !== false) onOperation?.({ runtimeKey: capturedRuntime, operation: plan, availability: 'available' });
  return plan;
};
