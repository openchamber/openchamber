import React from 'react';

import { isEmptyDiff } from '@/components/views/diffView/changedFiles';
import { toWorkingFileEntry } from '@/components/views/diffView/diffData';
import { STAGED_SCOPE, useKeepCommentedDiff, useKeptComments, useKeptDiff, WORKING_SCOPE } from '@/components/views/diffView/keptDiffs';
import type { DiffData } from '@/components/views/diffView/types';
import { useGitStore } from '@/stores/useGitStore';

export function useMobileKeptDiff({ directory, path, staged, loadedDiff }: {
  directory: string | undefined;
  path: string;
  staged: boolean;
  loadedDiff: DiffData | null;
}) {
  const comments = useKeptComments(directory ?? '', path, staged ? STAGED_SCOPE : WORKING_SCOPE);
  const status = useGitStore((state) => (directory ? state.directories.get(directory)?.status : null));
  const file = React.useMemo(() => {
    const listed = status?.files.find((entry) => entry.path === path);
    return listed ? toWorkingFileEntry(listed, staged ? 'staged' : 'working', status?.diffStats) : null;
  }, [path, staged, status]);
  useKeepCommentedDiff(comments?.place ?? null, file, loadedDiff);
  const kept = useKeptDiff(comments?.place ?? null);
  const shown = kept && (!file || !loadedDiff || isEmptyDiff(loadedDiff)) ? kept : null;
  return { comments, keptDiff: shown?.diff ?? null, previousPath: (shown?.file ?? file)?.previousPath };
}
