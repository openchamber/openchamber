import React from 'react';

import { mergeContentSearchStatus } from '@/components/session/sidebar/useSidebarConversationSearch';
import { useConversationSearch } from '@/hooks/useConversationSearch';
export type { ConversationResult } from '@/hooks/useConversationSearch';
import { normalizePath } from '@/components/session/sidebar/utils';
import type { Session } from '@/lib/opencode/model';
import { resolveGlobalSessionDirectory } from '@/stores/useGlobalSessionsStore';

type Options = Parameters<typeof useConversationSearch>[0];

export const useArchiveConversationSearch = (sessions: readonly Session[], options: Options) => {
  const { ids: shownArchivedIds, directories: shownArchivedDirectories } = React.useMemo(() => {
    const ids = new Set<string>();
    const directories = new Set<string>();
    for (const session of sessions) {
      const directory = normalizePath(resolveGlobalSessionDirectory(session));
      if (session.time?.archived || !directory || !(options.directories ?? []).includes(directory)) continue;
      ids.add(session.id);
      directories.add(directory);
    }
    return { ids, directories: [...directories].sort() };
  }, [options.directories, sessions]);
  const isShownArchived = React.useCallback((_directory: string | null, sessionId?: string) => Boolean(sessionId && shownArchivedIds.has(sessionId)), [shownArchivedIds]);
  const archived = useConversationSearch(options);
  const shown = useConversationSearch({
    ...options, enabled: options.enabled && shownArchivedDirectories.length > 0, lifecycle: 'active',
    metadataItems: [], directories: shownArchivedDirectories, isAdmitted: isShownArchived,
  });
  const enabled = shownArchivedDirectories.length > 0;

  const results = React.useMemo(() => {
    if (!enabled) return archived.results;
    const listed = new Set(archived.results.map((result) => result.sessionId));
    return [...archived.results, ...shown.results.filter((result) => !listed.has(result.sessionId)).map((result) => ({ ...result, archived: true }))];
  }, [archived.results, enabled, shown.results]);
  const shownHasMore = shown.contentStatus.kind === 'ready' && shown.contentStatus.hasMore;
  const shownRows = results.length - archived.results.length;
  const loadMoreArchived = archived.loadMore;
  const loadMoreShown = shown.loadMore;
  const loadMore = React.useCallback(() => {
    loadMoreArchived();
    if (shownHasMore) loadMoreShown();
  }, [loadMoreArchived, loadMoreShown, shownHasMore]);
  const countsByDirectory = React.useMemo(() => {
    if (!enabled || shownRows === 0 || !archived.countsByDirectory) return archived.countsByDirectory;
    if (shownHasMore) return null;
    const counts = new Map(archived.countsByDirectory);
    for (const result of results.slice(archived.results.length)) {
      if (result.directory) counts.set(result.directory, (counts.get(result.directory) ?? 0) + 1);
    }
    return counts;
  }, [archived.countsByDirectory, archived.results.length, enabled, results, shownHasMore, shownRows]);

  if (!enabled) return archived;
  return {
    ...archived,
    results,
    contentStatus: mergeContentSearchStatus(archived.contentStatus, shown.contentStatus),
    loadMore,
    loadingMore: archived.loadingMore || shown.loadingMore,
    totalCount: archived.totalCount === null || shownHasMore ? null : archived.totalCount + shownRows,
    countsByDirectory,
  };
};
