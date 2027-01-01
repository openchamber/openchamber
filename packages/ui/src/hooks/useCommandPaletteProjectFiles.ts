import React from 'react';
import { useFileSearchStore } from '@/stores/useFileSearchStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { normalizePath } from '@/components/views/files/view/fileViewPaths';
import { buildCommandPaletteFileSearchKey, scoreCommandPaletteFiles, type CommandPaletteFileHit } from '@/components/ui/commandPaletteFilesState';

export function useCommandPaletteProjectFiles({
  open,
  currentRoot,
  trimmedQuery,
}: {
  open: boolean;
  currentRoot: string | null;
  trimmedQuery: string;
}) {
  const searchFiles = useFileSearchStore((s) => s.searchFiles);
  const availableWorktrees = useSessionUIStore((s) => s.availableWorktrees);
  const nestedWorktreePrefixes = React.useMemo(() => {
    if (!currentRoot) return [];
    return availableWorktrees
      .map((worktree) => normalizePath(worktree.path))
      .filter((path) => path.startsWith(`${currentRoot}/`))
      .map((path) => `${path}/`);
  }, [availableWorktrees, currentRoot]);
  const nestedWorktreePrefixesRef = React.useRef(nestedWorktreePrefixes);
  nestedWorktreePrefixesRef.current = nestedWorktreePrefixes;

  const fileSearchKey = buildCommandPaletteFileSearchKey(currentRoot, trimmedQuery);
  const [fileResults, setFileResults] = React.useState<CommandPaletteFileHit[]>([]);
  const [fileResultsKey, setFileResultsKey] = React.useState('');

  React.useEffect(() => {
    if (!open || !currentRoot || !fileSearchKey) {
      setFileResults([]);
      setFileResultsKey('');
      return;
    }
    let cancelled = false;
    const excludedPrefixes = nestedWorktreePrefixesRef.current;
    const limit = excludedPrefixes.length > 0 ? 100 : 40;
    void searchFiles(currentRoot, trimmedQuery, limit, { type: 'file' })
      .then((results) => {
        if (cancelled) return;
        setFileResults(
          results
            .map((file) => ({
              path: normalizePath(file.path),
              name: file.name,
              relativePath: file.relativePath,
              kind: 'file' as const,
            }))
            .filter((file) => !excludedPrefixes.some((prefix) => file.path.startsWith(prefix))),
        );
        setFileResultsKey(fileSearchKey);
      })
      .catch(() => {
        if (!cancelled) {
          setFileResults([]);
          setFileResultsKey(fileSearchKey);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, currentRoot, trimmedQuery, fileSearchKey, searchFiles]);

  return {
    fileSearchKey,
    scoredFiles: React.useMemo(
      () => (open ? scoreCommandPaletteFiles(fileResults, trimmedQuery, fileSearchKey, fileResultsKey) : []),
      [open, fileResults, fileResultsKey, fileSearchKey, trimmedQuery],
    ),
    isFileSearchStale: open && fileSearchKey.length > 0 && fileResultsKey !== fileSearchKey,
  };
}
