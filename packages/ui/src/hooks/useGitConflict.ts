import React from 'react';

import type { GitStatus } from '@/lib/api/types';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useGitStore } from '@/stores/useGitStore';
import { isConflictedStatusFile } from '@/components/views/git/changeStatus';

type ConflictOperation = 'merge' | 'rebase';
type GitConflict = { directory: string; files: string[]; operation: ConflictOperation; restoredAtRead?: number };

const statusReadAt = (directory: string) => useGitStore.getState().directories.get(directory)?.lastStatusFetch ?? 0;

export function useGitConflict({ directory, sessionId, status }: {
  directory: string | null | undefined;
  sessionId: string | null;
  status: GitStatus | null;
}) {
  const [conflictDialogOpen, setConflictDialogOpen] = React.useState(false);
  const [conflict, setConflict] = React.useState<GitConflict>({ directory: '', files: [], operation: 'merge' });

  const [runtimeKey] = React.useState(getRuntimeKey);
  const storageKey = React.useCallback((repository: string) => (
    sessionId ? `openchamber.conflict:${JSON.stringify([runtimeKey, sessionId, repository])}` : null
  ), [runtimeKey, sessionId]);

  const persistConflictState = React.useCallback((repository: string, files: string[], operation: ConflictOperation) => {
    const key = storageKey(repository);
    if (!key || typeof window === 'undefined') return;
    window.localStorage.setItem(key, JSON.stringify({ conflictFiles: files, operation }));
  }, [storageKey]);

  const clearConflictState = React.useCallback((repository: string) => {
    const key = storageKey(repository);
    if (!key || typeof window === 'undefined') return;
    window.localStorage.removeItem(key);
  }, [storageKey]);

  const keepConflictRecord = React.useCallback((repository: string, operation: ConflictOperation) => <T extends { conflict?: boolean; conflictFiles?: string[] }>(result: T) => {
    if (result.conflict) persistConflictState(repository, result.conflictFiles ?? [], operation);
    else clearConflictState(repository);
    return result;
  }, [persistConflictState, clearConflictState]);

  const showConflict = React.useCallback((next: React.SetStateAction<GitConflict>) => {
    setConflict(next);
    setConflictDialogOpen(true);
  }, []);

  const openConflictDialog = React.useCallback((files: string[], operation: ConflictOperation) => {
    if (!directory) return;
    showConflict({ directory, files, operation });
    persistConflictState(directory, files, operation);
  }, [directory, showConflict, persistConflictState]);

  React.useEffect(() => {
    if (typeof window === 'undefined' || !directory) return;
    const key = storageKey(directory);
    const raw = key && window.localStorage.getItem(key);
    if (!raw) return;

    try {
      const parsed = JSON.parse(raw) as {
        conflictFiles: string[];
        operation: ConflictOperation;
      };

      showConflict({ directory, files: parsed.conflictFiles ?? [], operation: parsed.operation ?? 'merge', restoredAtRead: statusReadAt(directory) });
    } catch {
      clearConflictState(directory);
    }
  }, [storageKey, clearConflictState, showConflict, directory]);

  const restoredDirectory = conflictDialogOpen && conflict.restoredAtRead !== undefined && conflict.directory === directory ? directory : null;
  const restoredStatusReadAt = useGitStore((state) => (restoredDirectory ? state.directories.get(restoredDirectory)?.lastStatusFetch ?? 0 : 0));
  React.useEffect(() => {
    if (!restoredDirectory || !status || restoredStatusReadAt === conflict.restoredAtRead) return;
    if (status.mergeInProgress || status.rebaseInProgress || status.files.some(isConflictedStatusFile)) return;
    setConflictDialogOpen(false);
    clearConflictState(restoredDirectory);
  }, [restoredDirectory, restoredStatusReadAt, conflict.restoredAtRead, status, clearConflictState]);

  return { conflict, conflictDialogOpen, setConflictDialogOpen, showConflict, openConflictDialog, keepConflictRecord, clearConflictState };
}
