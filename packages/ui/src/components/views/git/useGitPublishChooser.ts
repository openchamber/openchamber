import React from 'react';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useI18n } from '@/lib/i18n';
import {
  BoundGitNetworkOperationError, prepareGitPublish, readGitPublishContext,
  runContributorAwarePush, runContributorAwareSync, runPreparedGitPublish,
  validateGitPublishSelection,
  type GitPublishContext, type GitPublishSelection, type GitPublishTargets,
} from '@/lib/boundGitNetworkOperation';
import { getRuntimeKey, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import type { ContributorDestinationCandidate } from './contributorDestination';
import { effectiveRepositoryBinding } from '@/lib/source-control/types';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';

export const obviousPublishTargets = (context: GitPublishContext): GitPublishTargets | null => {
  const remotes = effectiveRepositoryBinding(context.bindingRead).remotes
    .filter((remote) => remote.readiness === 'ready' && remote.mode !== 'anonymous');
  const branch = context.status.current;
  const tracking = context.status.tracking ?? '';
  const tracked = remotes.find((remote) => tracking.startsWith(`${remote.name}/`));
  if (tracked) {
    const ref = `refs/heads/${tracking.slice(tracked.name.length + 1)}`;
    return context.action === 'sync'
      ? { push: { remoteName: tracked.name, ref }, fetch: { remoteName: tracked.name, ref } }
      : { push: { remoteName: tracked.name, ref } };
  }
  if (context.action !== 'push' || tracking) return null;
  const binding = effectiveRepositoryBinding(context.bindingRead);
  const own = remotes.filter((remote) => !remote.inherited);
  const home = remotes.find((remote) => remote.name === binding.providers[0]?.primaryRemote)
    ?? (own.length === 1 ? own[0] : null)
    ?? (remotes.length === 1 ? remotes[0] : null);
  return home ? { push: { remoteName: home.name, ref: `refs/heads/${branch}` } } : null;
};

export function useGitPublishChooser({ directory, branch, chooseContributor }: {
  directory: string | null | undefined;
  branch: string | undefined;
  chooseContributor: (candidates: ContributorDestinationCandidate[]) => Promise<string | null>;
}) {
  const { git, sourceControl, runtime } = useRuntimeAPIs();
  const { t } = useI18n();
  const confirmation = useConfirmDialog();
  const [context, setContext] = React.useState<GitPublishContext | null>(null);
  const pending = React.useRef<((targets: GitPublishTargets | null) => void) | null>(null);
  const confirmed = React.useRef<GitPublishSelection | null>(null);
  const branchChanges = React.useRef(new Map<string, number>());
  const runtimeChanges = React.useRef(0);
  const detached = React.useRef(false);
  const branches = React.useRef(new Map<string, string | undefined>());
  if (directory && (!branches.current.has(directory) || branches.current.get(directory) !== branch)) {
    if (branches.current.has(directory)) branchChanges.current.set(directory, (branchChanges.current.get(directory) ?? 0) + 1);
    branches.current.set(directory, branch);
  }

  const settle = (targets: GitPublishTargets | null) => {
    const resolve = pending.current;
    pending.current = null;
    setContext(null);
    resolve?.(targets);
  };

  React.useEffect(() => {
    detached.current = false;
    const dismiss = () => {
      confirmed.current = null;
      const resolve = pending.current;
      pending.current = null;
      setContext(null);
      resolve?.(null);
    };
    const unsubscribe = subscribeRuntimeEndpointWillChange(({ runtimeKey, previousRuntimeKey }) => {
      if (runtimeKey === previousRuntimeKey) return;
      runtimeChanges.current += 1;
      dismiss();
    });
    return () => {
      unsubscribe();
      detached.current = true;
      dismiss();
    };
  }, [directory, branch]);

  const prepare = async (action: 'push' | 'sync', options: { beforeCommit?: boolean; forceChoose?: boolean; onOperation?: Parameters<typeof runPreparedGitPublish>[0]['onOperation']; isCurrentVisit?: () => boolean } = {}) => {
    if (!directory) throw new BoundGitNetworkOperationError('binding-required');
    const capturedRuntime = getRuntimeKey();
    const capturedRuntimeChanges = runtimeChanges.current;
    const capturedBranchChanges = branchChanges.current.get(directory) ?? 0;
    const assertCurrent = () => {
      if (getRuntimeKey() !== capturedRuntime || options.isCurrentVisit?.() === false) throw new BoundGitNetworkOperationError('stale-runtime');
      if (detached.current || runtimeChanges.current !== capturedRuntimeChanges || (branchChanges.current.get(directory) ?? 0) !== capturedBranchChanges) {
        throw new BoundGitNetworkOperationError('publish-selection-stale');
      }
    };
    assertCurrent();
    const provenance = runtime.isVSCode ? { kind: 'ordinary' as const } : await git.listContributorDestinations(directory);
    assertCurrent();
    if (provenance.kind === 'contributor') {
      const status = await git.getGitStatus(directory);
      assertCurrent();
      if (!status.current || status.current === 'HEAD') throw new BoundGitNetworkOperationError('branch-required');
      if (options.beforeCommit && !await confirmation.confirm({
        title: t('gitView.publish.contributorCommitFirstTitle'),
        message: t('gitView.publish.contributorCommitFirst'),
        action: t('gitView.publish.contributorCommitFirstAction'),
      })) {
        throw new BoundGitNetworkOperationError('publish-cancelled');
      }
      return async () => {
        assertCurrent();
        const current = await git.getGitStatus(directory);
        assertCurrent();
        if (current.current !== status.current) throw new BoundGitNetworkOperationError('publish-selection-stale');
        if (action === 'sync') {
          const binding = await sourceControl.repositoryBinding(directory);
          assertCurrent();
          const remote = effectiveRepositoryBinding(binding).remotes.find((entry) => current.tracking?.startsWith(`${entry.name}/`));
          return runContributorAwareSync({
            directory, remoteName: remote?.name ?? '', status: current, git, sourceControl,
            choose: chooseContributor, onOperation: options.onOperation,
          });
        } else {
          await runContributorAwarePush({
            directory, branch: current.current, remoteName: '', git, sourceControl,
            choose: chooseContributor, onOperation: options.onOperation, isCurrentVisit: options.isCurrentVisit,
          });
          assertCurrent();
          return null;
        }
      };
    }

    let selection: GitPublishSelection;
    const previous = confirmed.current?.directory === directory ? confirmed.current : null;
    if (!options.forceChoose && previous && (action === 'push' || previous.targets.fetch)) {
      confirmed.current = null;
      const current = await validateGitPublishSelection({ selection: previous, git, sourceControl, allowNewCommit: true });
      selection = { ...current, action, targets: previous.targets };
    } else {
      selection = await prepareGitPublish({
        action, directory, git, sourceControl,
        assertCurrent,
        choose: (next) => {
          const obvious = options.forceChoose ? null : obviousPublishTargets(next);
          if (obvious) return Promise.resolve(obvious);
          return new Promise<GitPublishTargets | null>((resolve) => {
            pending.current?.(null);
            pending.current = resolve;
            setContext(next);
          });
        },
      });
    }
    assertCurrent();
    confirmed.current = selection;
    return async () => {
      assertCurrent();
      confirmed.current = null;
      const operation = await runPreparedGitPublish({ selection, git, sourceControl, allowNewCommit: options.beforeCommit, assertCurrent, onOperation: options.onOperation, isCurrentVisit: options.isCurrentVisit });
      assertCurrent();
      const current = await readGitPublishContext({ action, directory, git, sourceControl }).catch(() => null);
      assertCurrent();
      const previousBinding = effectiveRepositoryBinding(selection.bindingRead);
      const currentBinding = current ? effectiveRepositoryBinding(current.bindingRead) : null;
      if (current && currentBinding && current.status.current === selection.status.current
        && currentBinding.repositoryId === previousBinding.repositoryId
        && currentBinding.revision === previousBinding.revision
        && currentBinding.configRevision === previousBinding.configRevision
        && JSON.stringify(currentBinding.remotes) === JSON.stringify(previousBinding.remotes)
        && (current.status.tracking === selection.status.tracking
          || (!selection.status.tracking && current.status.tracking === `${selection.targets.push.remoteName}/${selection.targets.push.ref.slice(11)}`))) {
        confirmed.current = { ...current, targets: selection.targets };
      }
      return operation;
    };
  };

  const errorMessage = (error: BoundGitNetworkOperationError) => {
    if (error.code === 'binding-required') return t('gitView.publish.noGrants');
    if (error.code === 'binding-needs-attention') return t('gitView.publish.needsAttention');
    if (error.code === 'binding-remote-missing') return t('gitView.publish.remoteNotGranted');
    if (error.code === 'tracking-required') return t('gitView.publish.trackingRequired');
    if (error.code === 'tracking-remote-mismatch') return t('gitView.publish.trackingRemoteMismatch');
    if (error.code === 'anonymous-read-only') return t('settings.sourceControl.transport.anonymous');
    if (error.code === 'branch-required') return t('gitView.publish.detached');
    if (error.code === 'publish-selection-stale') return t('gitView.publish.stale');
    if (error.code === 'publish-cancelled') return t('gitView.publish.cancelled');
    return null;
  };

  return { context, settle, prepare, errorMessage, confirmDialog: confirmation.dialog };
}
