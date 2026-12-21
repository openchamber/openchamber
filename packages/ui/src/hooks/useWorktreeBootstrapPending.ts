import React from 'react';

import { getWorktreeBootstrapState, subscribeWorktreeBootstrapState } from '@/lib/worktrees/worktreeBootstrap';

const useWorktreeBootstrapStatusIs = (directory: string | null, status: 'pending' | 'failed'): boolean => {
  const getSnapshot = React.useCallback(
    () => (directory ? getWorktreeBootstrapState(directory)?.status === status : false),
    [directory, status],
  );
  return React.useSyncExternalStore(subscribeWorktreeBootstrapState, getSnapshot, getSnapshot);
};

export const useWorktreeBootstrapPending = (directory: string | null): boolean =>
  useWorktreeBootstrapStatusIs(directory, 'pending');

export const useWorktreeBootstrapFailed = (directory: string | null): boolean =>
  useWorktreeBootstrapStatusIs(directory, 'failed');
