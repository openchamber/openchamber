import React from 'react';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { runBackgroundNetworkTask } from '@/lib/background-network';
import { useDirectoryOffline } from '@/lib/locations/liveness';
import { useGitBranchLabel, useGitStore } from '@/stores/useGitStore';

export const useLiveGitBranch = (directory: string | null): string | null => {
  const git = React.useContext(RuntimeAPIContext)?.git ?? null;
  const ensureStatus = useGitStore((state) => state.ensureStatus);
  const runtimeKey = useGitStore((state) => state.runtimeKey);
  const offline = useDirectoryOffline(directory);
  React.useEffect(() => {
    if (!directory || !git || offline) return;
    void runBackgroundNetworkTask(() => ensureStatus(directory, git)).catch(() => undefined);
  }, [directory, ensureStatus, git, offline, runtimeKey]);
  return useGitBranchLabel(directory);
};

export const useMachineBranch = (directory: string | null): string | null => {
  const branch = useLiveGitBranch(directory);
  return branch && branch !== 'HEAD' ? branch : null;
};
