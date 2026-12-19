import type { JSX } from "nsh";

import type { DiffViewMode } from "@/components/chat/message/types";
import type { GitIdentityProfile } from "@/lib/api/types";
import type { GitRemote } from "@/lib/gitApi";
import type { ChangeRequestTerm } from "@/lib/source-control/providers/descriptor";
import type { PendingDiffScope } from "@/stores/useUIStore";

import { ChangeScopeSelector } from "./change-scope-selector";
import { DiffViewOptionsMenu } from "./diff-view-options-menu";

type RemoteSyncAction = "fetch" | "pull" | "sync" | "publish";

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
  selectRepository?: (directory: string) => void;
};

export function useGitHeaderActions(sources: GitHeaderActionSources) {
  return {
    onFetch: (remote: GitRemote) => void sources.runSyncAction("fetch", remote),
    onPull: (remote: GitRemote) => void sources.runSyncAction("pull", remote),
    onSync: (remote: GitRemote) => void sources.runSyncAction("sync", remote),
    onPublish: () => void sources.runSyncAction("publish"),
    onChooseSyncTargets: () => void sources.runSyncAction("sync", undefined, true),
    onRemoveRemote: (remote: GitRemote) => sources.removeRemote(remote),
    onCheckoutBranch: (branch: string) => sources.checkoutBranch(branch),
    onCreateBranch: (name: string) => sources.createBranch(name),
    onRenameBranch: (oldName: string, newName: string) => sources.renameBranch(oldName, newName),
    onSelectIdentity: (profile: GitIdentityProfile) => sources.applyIdentity(profile),
    onConfigureRepository: () => sources.configureRepository(),
    onIdentityMenuOpen: () => sources.openIdentityMenu(),
    onOpenUpdateBranch: () => sources.openUpdateBranch(),
    onOpenReintegrateCommits: () => sources.openReintegrateCommits(),
    onStartReview: () => sources.startReview(),
    onOpenWalkthrough: () => sources.openWalkthrough(),
    onOpenPullRequest: () => sources.openPullRequest(),
    onSelectRepository: (directory: string) => {
      sources.selectRepository?.(directory);
    },
  };
}

export type WorkingHeaderControlsOptions = {
  workingCount: number;
  stagedCount: number;
  turnCount: number | null;
  hideScopeCount?: boolean;
  showBranchOption: boolean;
  changeRequestTerm: ChangeRequestTerm;
  onScopeChange: (scope: PendingDiffScope) => void;
  unreviewedOnly: boolean | undefined;
  onChangeUnreviewedOnly: (enabled: boolean) => void;
  showAllRepositories?: boolean | undefined;
  onChangeShowAllRepositories?: (enabled: boolean) => void;
  diffWrapLines: boolean;
  onToggleWrapLines: () => void;
  diffHideWhitespace: boolean;
  onToggleHideWhitespace: () => void;
  layoutForAllFiles: "inline" | "side-by-side";
  onLayoutChange: (mode: DiffViewMode) => void;
  showExpandCollapseAll: boolean;
  anyExpanded: boolean;
  onToggleExpandCollapseAll: () => void;
  testID?: string;
};

export type WorkingHeaderControls = { scopeControl: JSX.Element; trailingControls: JSX.Element };

export function useWorkingHeaderControls(options: WorkingHeaderControlsOptions): WorkingHeaderControls {
  const scopeControl = (
    <ChangeScopeSelector
      scope="working"
      workingCount={options.workingCount}
      stagedCount={options.stagedCount}
      turnCount={options.turnCount}
      branchCount={null}
      commitCount={null}
      prCount={null}
      hideTriggerCount={options.hideScopeCount}
      showCommitOption
      showBranchOption={options.showBranchOption}
      hideStagedOption
      changeRequestTerm={options.changeRequestTerm}
      testID={options.testID ? `${options.testID}-scope` : undefined}
      onScopeChange={(scope: PendingDiffScope) => options.onScopeChange(scope)}
    />
  );

  const trailingControls = (
    <DiffViewOptionsMenu
      unreviewedOnly={options.unreviewedOnly}
      onChangeUnreviewedOnly={(enabled: boolean) => options.onChangeUnreviewedOnly(enabled)}
      showAllRepositories={options.showAllRepositories}
      onChangeShowAllRepositories={(enabled: boolean) => {
        options.onChangeShowAllRepositories?.(enabled);
      }}
      diffWrapLines={options.diffWrapLines}
      onToggleWrapLines={() => options.onToggleWrapLines()}
      diffHideWhitespace={options.diffHideWhitespace}
      onToggleHideWhitespace={() => options.onToggleHideWhitespace()}
      currentLayoutForAllFiles={options.layoutForAllFiles}
      onLayoutChange={(mode: DiffViewMode) => options.onLayoutChange(mode)}
      showExpandCollapseAll={options.showExpandCollapseAll}
      anyExpanded={options.anyExpanded}
      onToggleExpandCollapseAll={() => options.onToggleExpandCollapseAll()}
      testID={options.testID ? `${options.testID}-options` : undefined}
    />
  );

  return { scopeControl, trailingControls };
}
