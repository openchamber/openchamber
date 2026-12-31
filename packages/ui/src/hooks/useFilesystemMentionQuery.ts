import React from 'react';

import type { FilesAPI } from '@/lib/api/types';
import {
  filesystemMentionSearchKey,
  mentionEntriesForDirectory,
  parseFilesystemMentionQuery,
  type FilesystemMentionQueryState,
  type MentionDirectoryEntries,
} from '@/components/chat/fileMentionFilesystem';

export function useFilesystemMentionQuery({
  query,
  debouncedQuery,
  homeDirectory,
  workingDirectory,
  includeHidden,
  respectGitignore,
  filesApi,
  onResult,
}: {
  query: string;
  debouncedQuery: string;
  homeDirectory: string | null;
  workingDirectory: string | null;
  includeHidden: boolean;
  respectGitignore: boolean;
  filesApi: Pick<FilesAPI, 'listDirectory'>;
  onResult: (key: string, entries: MentionDirectoryEntries) => void;
}): FilesystemMentionQueryState {
  const active = parseFilesystemMentionQuery(query, homeDirectory, workingDirectory);
  const debounced = parseFilesystemMentionQuery(debouncedQuery, homeDirectory, workingDirectory);
  const wantedKey = active
    ? filesystemMentionSearchKey(query, homeDirectory, { includeHidden, respectGitignore, workingDirectory })
    : null;
  const debouncedKey = debounced
    ? filesystemMentionSearchKey(debouncedQuery, homeDirectory, { includeHidden, respectGitignore, workingDirectory })
    : null;
  const directory = debounced?.directory ?? null;
  const prefix = debounced?.prefix ?? '';
  const displayDirectory = debounced?.displayDirectory ?? '';
  const mode = debounced?.mode ?? 'absolute';
  const listDirectory = filesApi.listDirectory;

  React.useEffect(() => {
    if (directory === null || debouncedKey === null) return;
    let cancelled = false;
    void listDirectory(directory, { respectGitignore })
      .then((result) => {
        if (cancelled) return;
        onResult(debouncedKey, mentionEntriesForDirectory(
          result.entries,
          { directory, prefix, mode, displayDirectory },
          includeHidden,
        ));
      })
      .catch(() => {
        if (!cancelled) onResult(debouncedKey, { files: [], directories: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedKey, directory, displayDirectory, mode, includeHidden, listDirectory, onResult, prefix, respectGitignore]);

  return { active, debounced, wantedKey, debouncedKey };
}
