import React from 'react';

import type { FileListEntry } from '@/lib/api/types';
import { useDirectoryShowHidden } from '@/lib/directoryShowHidden';
import { useFilesViewShowGitignored } from '@/lib/filesViewShowGitignored';
import {
  buildCommandPaletteFilesystemSearchKey,
  commandPaletteFilesystemHits,
  parseCommandPaletteFilesystemQuery,
  type CommandPaletteFileHit,
} from '@/components/ui/commandPaletteFilesState';

export function useCommandPaletteFilesystemSearch({
  open,
  query,
  trimmedQuery,
  homeDirectory,
  workingDirectory,
  filesApi,
}: {
  open: boolean;
  query: string;
  trimmedQuery: string;
  homeDirectory: string;
  workingDirectory: string | null;
  filesApi: { listDirectory: (path: string, options?: { respectGitignore?: boolean }) => Promise<{ entries: FileListEntry[] }> };
}) {
  const showHidden = useDirectoryShowHidden();
  const showGitignored = useFilesViewShowGitignored();
  const active = React.useMemo(
    () => parseCommandPaletteFilesystemQuery(query, homeDirectory, workingDirectory),
    [query, homeDirectory, workingDirectory],
  );
  const debounced = React.useMemo(
    () => (active ? parseCommandPaletteFilesystemQuery(trimmedQuery, homeDirectory, workingDirectory) : null),
    [active, trimmedQuery, homeDirectory, workingDirectory],
  );
  const key = active
    ? buildCommandPaletteFilesystemSearchKey(trimmedQuery, homeDirectory, workingDirectory, { includeHidden: showHidden, respectGitignore: !showGitignored })
    : null;
  const [result, setResult] = React.useState<{ key: string; prefix: string; hits: CommandPaletteFileHit[] }>({ key: '', prefix: '', hits: [] });

  React.useEffect(() => {
    if (!open || !key || !debounced) {
      setResult({ key: '', prefix: '', hits: [] });
      return;
    }
    let cancelled = false;
    void filesApi.listDirectory(debounced.directory, { respectGitignore: !showGitignored })
      .then((answer) => {
        if (!cancelled) {
          setResult({
            key,
            prefix: debounced.prefix,
            hits: commandPaletteFilesystemHits(answer.entries, debounced, showHidden),
          });
        }
      })
      .catch(() => {
        if (!cancelled) setResult({ key, prefix: debounced.prefix, hits: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [open, key, debounced, filesApi, showHidden, showGitignored]);

  const settled = key !== null && result.key === key;
  return {
    active,
    filesystemMode: active !== null,
    prefix: debounced?.prefix ?? '',
    hits: settled ? result.hits : [],
    stale: open && Boolean(key) && !settled,
  };
}
