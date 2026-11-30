import React from 'react';
import { useStableCallback } from '@/hooks/useStableCallback';
import { isVSCodeRuntime } from '@/lib/desktop';
import type { GitIdentityProfile } from '@/lib/api/types';
import type { GitRemote } from '@/lib/gitApi';
import type { ChangeRequestTerm } from '@/lib/source-control/providers/descriptor';
import type { PendingDiffScope } from '@/stores/useUIStore';
import { ChangeScopeSelector } from '../ChangeScopeSelector';
import { DiffViewOptionsMenu } from '../diffView/DiffViewOptionsMenu';
import type { DiffViewMode } from '@/components/chat/message/types';

type RemoteSyncAction = 'fetch' | 'pull' | 'sync' | 'publish';

export type GitHeaderActionSources = {
  runSyncAction: (action: RemoteSyncAction, remote?: GitRemote, forceChoose?: boolean) => Promise<void>;
  removeRemote: (remote: GitRemote) => void;
  checkoutBranch: (branch: string) => void;
  createBranch: (name: string) => Promise<void>;
  renameBranch: (oldName: string, newName: string) => Promise<void>;
  applyIdentity: (profile: GitIdentityProfile) => void;
  configureRepository: () => void;
  openIdentityMenu: () => void;
  openUpdateBranch: () => void;
  openReintegrateCommits: () => void;
  startReview: () => void;
  openWalkthrough: () => void;
  openPullRequest: () => void;
  selectRepository: (repository: string) => void;
};

export function useGitHeaderActions(sources: GitHeaderActionSources) {
  const runSyncAction = useStableCallback(sources.runSyncAction);
  return {
    onFetch: useStableCallback((remote: GitRemote) => void runSyncAction('fetch', remote)),
    onPull: useStableCallback((remote: GitRemote) => void runSyncAction('pull', remote)),
    onSync: useStableCallback((remote: GitRemote) => void runSyncAction('sync', remote)),
    onPublish: useStableCallback(() => void runSyncAction('publish')),
    onChooseSyncTargets: useStableCallback(() => void runSyncAction('sync', undefined, true)),
    onRemoveRemote: useStableCallback(sources.removeRemote),
    onCheckoutBranch: useStableCallback(sources.checkoutBranch),
    onCreateBranch: useStableCallback(sources.createBranch),
    onRenameBranch: useStableCallback(sources.renameBranch),
    onSelectIdentity: useStableCallback(sources.applyIdentity),
    onConfigureRepository: useStableCallback(sources.configureRepository),
    onIdentityMenuOpen: useStableCallback(sources.openIdentityMenu),
    onOpenUpdateBranch: useStableCallback(sources.openUpdateBranch),
    onOpenReintegrateCommits: useStableCallback(sources.openReintegrateCommits),
    onStartReview: useStableCallback(sources.startReview),
    onOpenWalkthrough: useStableCallback(sources.openWalkthrough),
    onOpenPullRequest: useStableCallback(sources.openPullRequest),
    onSelectRepository: useStableCallback(sources.selectRepository),
  };
}

export function useWorkingHeaderControls(options: {
  workingCount: number;
  stagedCount: number;
  turnCount: number | null;
  showBranchOption: boolean;
  changeRequestTerm: ChangeRequestTerm;
  onScopeChange: (scope: PendingDiffScope) => void;
  unreviewedOnly: boolean | undefined;
  onChangeUnreviewedOnly: (enabled: boolean) => void;
  diffWrapLines: boolean;
  onToggleWrapLines: () => void;
  diffHideWhitespace: boolean;
  onToggleHideWhitespace: () => void;
  layoutForAllFiles: 'inline' | 'side-by-side';
  onLayoutChange: (mode: DiffViewMode) => void;
  showExpandCollapseAll: boolean;
  anyExpanded: boolean;
  onToggleExpandCollapseAll: () => void;
}) {
  const {
    workingCount, stagedCount, turnCount, showBranchOption, changeRequestTerm, onScopeChange, unreviewedOnly,
    onChangeUnreviewedOnly, diffWrapLines, diffHideWhitespace, layoutForAllFiles, showExpandCollapseAll, anyExpanded,
  } = options;
  const toggleWrapLines = useStableCallback(options.onToggleWrapLines);
  const toggleHideWhitespace = useStableCallback(options.onToggleHideWhitespace);
  const changeLayout = useStableCallback(options.onLayoutChange);
  const toggleExpandCollapseAll = useStableCallback(options.onToggleExpandCollapseAll);
  const changeScope = useStableCallback(onScopeChange);
  const changeUnreviewedOnly = useStableCallback(onChangeUnreviewedOnly);

  const scopeControl = React.useMemo(() => (
    <ChangeScopeSelector
      scope="working"
      workingCount={workingCount}
      stagedCount={stagedCount}
      turnCount={turnCount}
      branchCount={null}
      commitCount={null}
      prCount={null}
      showCommitOption={!isVSCodeRuntime()}
      showBranchOption={showBranchOption}
      hideStagedOption
      changeRequestTerm={changeRequestTerm}
      onScopeChange={changeScope}
    />
  ), [changeRequestTerm, changeScope, showBranchOption, stagedCount, turnCount, workingCount]);

  const trailingControls = React.useMemo(() => (
    <DiffViewOptionsMenu
      unreviewedOnly={unreviewedOnly}
      onChangeUnreviewedOnly={changeUnreviewedOnly}
      diffWrapLines={diffWrapLines}
      onToggleWrapLines={toggleWrapLines}
      diffHideWhitespace={diffHideWhitespace}
      onToggleHideWhitespace={toggleHideWhitespace}
      currentLayoutForAllFiles={layoutForAllFiles}
      onLayoutChange={changeLayout}
      showExpandCollapseAll={showExpandCollapseAll}
      anyExpanded={anyExpanded}
      onToggleExpandCollapseAll={toggleExpandCollapseAll}
    />
  ), [
    anyExpanded, changeLayout, changeUnreviewedOnly, diffHideWhitespace, diffWrapLines, layoutForAllFiles,
    showExpandCollapseAll, toggleExpandCollapseAll, toggleHideWhitespace, toggleWrapLines, unreviewedOnly,
  ]);

  return { scopeControl, trailingControls };
}
