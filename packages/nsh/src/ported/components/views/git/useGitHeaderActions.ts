import { useStableCallback } from "@/hooks/useStableCallback";
import type { GitIdentityProfile } from "@/lib/api/types";
import type { GitRemote } from "@/lib/gitApi";

type RemoteSyncAction = 'fetch' | 'pull' | 'sync' | 'publish';

type GitHeaderActionSources = {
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
    onSelectRepository: useStableCallback((directory: string) => {
      sources.selectRepository?.(directory);
    }),
  };
}
