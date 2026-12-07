import React from 'react';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from '@/components/ui';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { getQuickPushAPI } from '@maduoduo/ui/git/quick-push/api';
import { markQuickPushTaskReadyToContinue } from '@maduoduo/ui/git/quick-push/view-state';
import { useGitStore } from '@/stores/useGitStore';
import { useGitConflictStore } from '@maduoduo/ui/stores/useGitConflictStore';
import type { QuickPushConflictFileDetail, QuickPushConflictFileEntry } from '@maduoduo/shared/quick-push';
import { ConflictMergeEditor } from './ConflictMergeEditor';

type PendingDelete = {
  path: string;
  side: 'ours' | 'theirs';
};

const getDirectoryName = (filePath: string): string => {
  const parts = filePath.split('/');
  parts.pop();
  return parts.join('/');
};

const getFileName = (filePath: string): string => {
  const parts = filePath.split('/');
  return parts[parts.length - 1] || filePath;
};

export const ConflictManagerDialog: React.FC = () => {
  const { t } = useI18n();
  const open = useGitConflictStore((state) => state.open);
  const activeDirectory = useGitConflictStore((state) => state.activeDirectory);
  const session = useGitConflictStore((state) => (
    state.activeDirectory ? state.sessions[state.activeDirectory] : undefined
  ));
  const closeManager = useGitConflictStore((state) => state.closeManager);
  const setSession = useGitConflictStore((state) => state.setSession);
  const setState = useGitConflictStore((state) => state.setState);
  const setFileProgress = useGitConflictStore((state) => state.setFileProgress);
  const markResolved = useGitConflictStore((state) => state.markResolved);
  const markPending = useGitConflictStore((state) => state.markPending);
  const selectFile = useGitConflictStore((state) => state.selectFile);
  const toggleGrouped = useGitConflictStore((state) => state.toggleGrouped);
  const toggleCollapsedDir = useGitConflictStore((state) => state.toggleCollapsedDir);
  const openEditor = useGitConflictStore((state) => state.openEditor);
  const closeEditor = useGitConflictStore((state) => state.closeEditor);

  const { git } = useRuntimeAPIs();
  const [pendingDelete, setPendingDelete] = React.useState<PendingDelete | null>(null);
  const [resolving, setResolving] = React.useState(false);
  const loadedPathRef = React.useRef<string | null>(null);

  const api = getQuickPushAPI();

  const refreshState = React.useCallback(async (directory: string, silent: boolean) => {
    if (!api) return;
    if (!silent) setSession(directory, { loading: true, error: null });
    try {
      setState(directory, await api.getConflictState(directory));
    } catch (error) {
      setSession(directory, {
        loading: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }, [api, setSession, setState]);

  React.useEffect(() => {
    if (!open || !activeDirectory) return;
    const current = useGitConflictStore.getState().sessions[activeDirectory];
    if (!current) return;
    void refreshState(activeDirectory, Boolean(current.state));
  }, [open, activeDirectory, refreshState]);

  React.useEffect(() => {
    if (!api || !session?.editorPath || !activeDirectory) {
      loadedPathRef.current = null;
      return;
    }
    if (loadedPathRef.current === session.editorPath) return;
    loadedPathRef.current = session.editorPath;
    const directory = activeDirectory;
    const path = session.editorPath;
    const isCurrentEditorPath = (): boolean => (
      useGitConflictStore.getState().sessions[directory]?.editorPath === path
    );
    setSession(directory, { editorLoading: true, editorError: null });
    api.getConflictFile(directory, path)
      .then((detail) => {
        if (!isCurrentEditorPath()) return;
        setSession(directory, { editorDetail: detail, editorLoading: false, editorError: null });
        setFileProgress(directory, path, detail.blocks.length > 0
          ? { resolved: 0, total: detail.blocks.length }
          : null);
      })
      .catch((error) => {
        if (!isCurrentEditorPath()) return;
        setSession(directory, {
          editorLoading: false,
          editorDetail: null,
          editorError: error instanceof Error ? error.message : String(error),
        });
      });
  }, [activeDirectory, session?.editorPath, api, setSession, setFileProgress]);

  const files = session?.files ?? [];
  const totalCount = files.length;
  const resolvedCount = files.filter((file) => file.resolved).length;
  const allResolved = totalCount > 0 && resolvedCount === totalCount;
  const selectedFile = files.find((file) => file.path === (session?.selectedPath ?? '')) ?? null;

  const handleEditorProgressChange = React.useCallback((resolved: number, total: number) => {
    if (!activeDirectory || !session?.editorPath) return;
    setFileProgress(activeDirectory, session.editorPath, total > 0 ? { resolved, total } : null);
  }, [activeDirectory, session?.editorPath, setFileProgress]);

  React.useEffect(() => {
    if (!allResolved || !session) return;
    markQuickPushTaskReadyToContinue(session.sessionId);
  }, [allResolved, session]);

  const refreshGitStore = React.useCallback(() => {
    if (!git) return;
    void useGitStore.getState().refresh(git, { force: true }).catch(() => undefined);
  }, [git]);

  const executeResolve = React.useCallback(async (filePath: string, side: 'ours' | 'theirs'): Promise<boolean> => {
    if (!activeDirectory || !api) return false;
    setResolving(true);
    setSession(activeDirectory, { resolvingPath: filePath });
    try {
      await api.resolveConflict(activeDirectory, filePath, { side });
      markResolved(activeDirectory, filePath);
      refreshGitStore();
      return true;
    } catch (error) {
      toast.error(t('gitView.conflictManager.resolveFailed'), {
        description: error instanceof Error ? error.message : String(error),
      });
      return false;
    } finally {
      setResolving(false);
      setSession(activeDirectory, { resolvingPath: null });
    }
  }, [activeDirectory, api, markResolved, refreshGitStore, setSession, t]);

  const revertResolution = React.useCallback(async (filePath: string): Promise<boolean> => {
    if (!activeDirectory || !api) return false;
    setResolving(true);
    setSession(activeDirectory, { resolvingPath: filePath });
    try {
      await api.revertConflict(activeDirectory, filePath);
      markPending(activeDirectory, filePath);
      refreshGitStore();
      void refreshState(activeDirectory, true);
      toast.success(t('gitView.conflictManager.toast.reverted'));
      return true;
    } catch (error) {
      toast.error(t('gitView.conflictManager.revertFailed'), {
        description: error instanceof Error ? error.message : String(error),
      });
      return false;
    } finally {
      setResolving(false);
      setSession(activeDirectory, { resolvingPath: null });
    }
  }, [activeDirectory, api, markPending, refreshGitStore, refreshState, setSession, t]);

  const requestAcceptSide = React.useCallback((side: 'ours' | 'theirs') => {
    if (!selectedFile) return;
    const kind = side === 'ours' ? selectedFile.local : selectedFile.remote;
    if (kind === 'deleted') {
      setPendingDelete({ path: selectedFile.path, side });
      return;
    }
    void executeResolve(selectedFile.path, side);
  }, [executeResolve, selectedFile]);

  const advanceToNextPendingFile = React.useCallback((directory: string, resolvedPath: string): void => {
    const files = useGitConflictStore.getState().sessions[directory]?.files ?? [];
    const currentIndex = files.findIndex((file) => file.path === resolvedPath);
    const ordered = currentIndex >= 0
      ? [...files.slice(currentIndex + 1), ...files.slice(0, currentIndex)]
      : files;
    const next = ordered.find((file) => !file.resolved);
    if (next) openEditor(directory, next.path);
  }, [openEditor]);

  const handleApplyResult = React.useCallback(async (content: string) => {
    if (!activeDirectory || !session?.editorPath || !api) return;
    const resolvedPath = session.editorPath;
    await api.resolveConflict(activeDirectory, resolvedPath, { side: 'result', content });
    markResolved(activeDirectory, resolvedPath);
    refreshGitStore();
    toast.success(t('gitView.conflictManager.toast.resolved'));
    advanceToNextPendingFile(activeDirectory, resolvedPath);
  }, [activeDirectory, advanceToNextPendingFile, api, markResolved, refreshGitStore, session?.editorPath, t]);

  const handleResolveEditorSide = React.useCallback(async (side: 'ours' | 'theirs') => {
    if (!session?.editorPath) return;
    const ok = await executeResolve(session.editorPath, side);
    if (ok) closeEditor(useGitConflictStore.getState().activeDirectory ?? '');
  }, [closeEditor, executeResolve, session?.editorPath]);

  const groupedFolders = Array.from(new Set(files.map((file) => getDirectoryName(file.path))));

  const changeLabel = (kind: string): string => {
    if (kind === 'modified') return t('gitView.conflictManager.change.modified');
    if (kind === 'added') return t('gitView.conflictManager.change.added');
    if (kind === 'deleted') return t('gitView.conflictManager.change.deleted');
    return t('gitView.conflictManager.change.unknown');
  };

  const renderRow = (file: QuickPushConflictFileEntry) => {
    const selected = file.path === session?.selectedPath;
    const name = session?.grouped ? getFileName(file.path) : file.path;
    const progress = session?.fileProgress[file.path];
    return (
      <tr
        key={file.path}
        tabIndex={0}
        aria-selected={selected}
        className={cn(
          'cursor-pointer border-b border-[var(--surface-subtle)] text-start align-middle transition-colors',
          selected ? 'bg-[var(--interactive-selection)]' : 'hover:bg-[var(--interactive-hover)]',
        )}
        onClick={() => activeDirectory && selectFile(activeDirectory, file.path)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (activeDirectory) selectFile(activeDirectory, file.path);
          }
        }}
      >
        <td className={cn('max-w-0 py-2 pe-3', session?.grouped ? 'ps-12' : 'ps-3')}>
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="min-w-0 truncate typography-meta text-foreground" title={file.path}>
              {name}
            </span>
            {progress ? (
              <span className="shrink-0 whitespace-nowrap typography-micro text-muted-foreground">
                {t('gitView.conflictManager.fileProgress', {
                  resolved: progress.resolved,
                  total: progress.total,
                })}
              </span>
            ) : null}
          </div>
        </td>
        <td className="w-32 py-2 pe-3 typography-micro text-muted-foreground">{changeLabel(file.local)}</td>
        <td className="w-32 py-2 pe-3 typography-micro text-muted-foreground">{changeLabel(file.remote)}</td>
        <td className="w-24 py-2 pe-3">
          <span className={cn(
            'typography-micro',
            file.resolved ? 'text-[var(--status-success)]' : 'text-[var(--status-warning)]',
          )}>
            {file.resolved
              ? t('gitView.conflictManager.status.resolved')
              : t('gitView.conflictManager.status.pending')}
          </span>
        </td>
      </tr>
    );
  };

  const renderRows = () => {
    if (!session?.grouped) return files.map(renderRow);
    const rows: React.ReactNode[] = [];
    groupedFolders.forEach((folder) => {
      const folderFiles = files.filter((file) => getDirectoryName(file.path) === folder);
      if (folder) {
        const collapsed = session.collapsedDirs.includes(folder);
        rows.push(
          <tr key={`dir:${folder}`} className="border-b border-[var(--surface-subtle)]">
            <td colSpan={4} className="py-1 ps-3 pe-3">
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded px-1 py-1 text-start hover:bg-[var(--interactive-hover)]"
                aria-expanded={!collapsed}
                onClick={() => toggleCollapsedDir(session.directory, folder)}
              >
                <Icon
                  name="arrow-down-s"
                  className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', collapsed && '-rotate-90')}
                />
                <Icon name="folder-3" className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 truncate typography-meta text-foreground">{folder}</span>
                <span className="typography-micro text-muted-foreground">
                  {t('gitView.conflictManager.fileCount', { count: folderFiles.length })}
                </span>
              </button>
            </td>
          </tr>,
        );
        if (collapsed) return;
      }
      folderFiles.forEach((file) => rows.push(renderRow(file)));
    });
    return rows;
  };

  const contextText = session?.state?.sourceBranch
    ? t('gitView.conflictManager.mergeContext', {
        source: session.state.sourceBranch,
        target: session.state.targetBranch,
      })
    : t('gitView.conflictManager.mergeContextUnknown');

  const editorDetail: QuickPushConflictFileDetail | null = session?.editorDetail ?? null;

  if (!api || !session) return null;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) closeManager(); }}>
      <DialogContent className="relative w-[calc(100vw-32px)] max-w-[1200px] max-h-[calc(100dvh-32px)] overflow-hidden p-0">
        <div className="flex max-h-[calc(100dvh-32px)] flex-col">
          <DialogHeader className="border-b border-[var(--interactive-border)] px-5 py-4">
            <DialogTitle>{t('gitView.conflictManager.title')}</DialogTitle>
            <DialogDescription>{contextText}</DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
            {session.loading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
                <Icon name="loader-4" className="size-4 animate-spin" />
                <span className="typography-meta">{t('gitView.conflictManager.loading')}</span>
              </div>
            ) : session.error ? (
              <div className="rounded-lg bg-[var(--status-error-bg)] p-3 typography-meta text-[var(--status-error)]">
                {session.error}
              </div>
            ) : session.editorPath ? (
              <div className="flex min-h-[420px] flex-col">
                {session.editorLoading ? (
                  <div className="flex flex-1 items-center justify-center gap-2 text-muted-foreground">
                    <Icon name="loader-4" className="size-4 animate-spin" />
                    <span className="typography-meta">{t('gitView.conflictManager.editor.loading')}</span>
                  </div>
                ) : session.editorError ? (
                  <div className="rounded-lg bg-[var(--status-error-bg)] p-3 typography-meta text-[var(--status-error)]">
                    {session.editorError}
                  </div>
                ) : editorDetail ? (
                  <ConflictMergeEditor
                    key={`${session.state?.headInfo ?? ''}:${session.editorPath}`}
                    filePath={session.editorPath}
                    detail={editorDetail}
                    oursLabel={session.state?.targetBranch
                      ? t('gitView.conflictManager.oursLabel', { branch: session.state.targetBranch })
                      : t('gitView.conflictManager.ours')}
                    theirsLabel={session.state?.sourceBranch
                      ? t('gitView.conflictManager.theirsLabel', { branch: session.state.sourceBranch })
                      : t('gitView.conflictManager.theirs')}
                    onApply={handleApplyResult}
                    onResolveSide={handleResolveEditorSide}
                    onProgressChange={handleEditorProgressChange}
                    onClose={() => closeEditor(session.directory)}
                    hasNextPending={files.some((file) => !file.resolved && file.path !== session.editorPath)}
                  />
                ) : null}
              </div>
            ) : (
              <>
                {allResolved ? (
                  <div className="mb-4 flex items-center gap-2 rounded-lg bg-[var(--status-success-bg)] px-3 py-2 typography-meta text-[var(--status-success)]">
                    <Icon name="checkbox-circle" className="size-4" />
                    {t('gitView.conflictManager.allResolved')}
                  </div>
                ) : null}

                <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_180px]">
                  <div className="min-w-0">
                    <div className="max-h-[420px] overflow-auto rounded-lg border border-[var(--interactive-border)]">
                      <table className="w-full border-collapse text-start">
                        <thead className="sticky top-0 z-10 bg-[var(--surface-elevated)]">
                          <tr className="border-b border-[var(--interactive-border)]">
                            <th className="py-2 ps-3 pe-3 text-start typography-micro font-medium text-muted-foreground">
                              {t('gitView.conflictManager.column.file')}
                            </th>
                            <th className="w-32 py-2 pe-3 text-start typography-micro font-medium text-muted-foreground">
                              {t('gitView.conflictManager.column.local')}
                            </th>
                            <th className="w-32 py-2 pe-3 text-start typography-micro font-medium text-muted-foreground">
                              {t('gitView.conflictManager.column.remote')}
                            </th>
                            <th className="w-24 py-2 pe-3 text-start typography-micro font-medium text-muted-foreground">
                              {t('gitView.conflictManager.column.status')}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {files.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="px-3 py-8 text-center typography-meta text-muted-foreground">
                                {t('gitView.conflictManager.empty')}
                              </td>
                            </tr>
                          ) : renderRows()}
                        </tbody>
                      </table>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-3">
                      <label className="flex items-center gap-2 typography-meta text-foreground">
                        <Checkbox
                          checked={session.grouped}
                          onChange={() => toggleGrouped(session.directory)}
                        />
                        {t('gitView.conflictManager.groupByDirectory')}
                      </label>
                      <span className="typography-meta text-muted-foreground" role="status">
                        {t('gitView.conflictManager.progress', { resolved: resolvedCount, total: totalCount })}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    <Button
                      variant="default"
                      onClick={() => requestAcceptSide('ours')}
                      disabled={!selectedFile || resolving || Boolean(selectedFile?.resolved)}
                      className="w-full"
                    >
                      {t('gitView.conflictManager.acceptOurs')}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => requestAcceptSide('theirs')}
                      disabled={!selectedFile || resolving || Boolean(selectedFile?.resolved)}
                      className="w-full"
                    >
                      {t('gitView.conflictManager.acceptTheirs')}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => {
                        if (selectedFile) openEditor(session.directory, selectedFile.path);
                      }}
                      disabled={!selectedFile || resolving || selectedFile.isBinary}
                      className="w-full"
                    >
                      {t('gitView.conflictManager.merge')}
                    </Button>
                    {selectedFile?.resolved ? (
                      <Button
                        variant="outline"
                        onClick={() => { if (selectedFile) void revertResolution(selectedFile.path); }}
                        disabled={resolving}
                        className="w-full"
                      >
                        {t('gitView.conflictManager.revertResolution')}
                      </Button>
                    ) : null}
                    {selectedFile?.isBinary ? (
                      <p className="typography-micro text-muted-foreground">
                        {t('gitView.conflictManager.binaryHint')}
                      </p>
                    ) : null}
                  </div>
                </div>
              </>
            )}
          </div>

          {!session.editorPath ? (
            <div className="flex items-center justify-end border-t border-[var(--interactive-border)] px-5 py-3">
              <Button
                variant={allResolved ? 'default' : 'ghost'}
                size="sm"
                onClick={closeManager}
              >
                {t('gitView.conflictManager.close')}
              </Button>
            </div>
          ) : null}
        </div>

        {pendingDelete ? (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-[var(--surface-background)]/80 p-4 backdrop-blur-sm">
            <div className="w-full max-w-md rounded-xl border border-[var(--interactive-border)] bg-[var(--surface-elevated)] p-4 shadow-lg">
              <p className="typography-ui-label font-medium text-foreground">
                {t('gitView.conflictManager.deleteConfirmTitle')}
              </p>
              <p className="mt-1 typography-meta text-muted-foreground">
                {t('gitView.conflictManager.deleteConfirmDescription', {
                  side: pendingDelete.side === 'ours' ? t('gitView.conflictManager.ours') : t('gitView.conflictManager.theirs'),
                  path: pendingDelete.path,
                })}
              </p>
              <div className="mt-4 flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setPendingDelete(null)}>
                  {t('gitView.conflictManager.cancel')}
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => {
                    const target = pendingDelete;
                    setPendingDelete(null);
                    void executeResolve(target.path, target.side);
                  }}
                >
                  {t('gitView.conflictManager.deleteConfirmAction')}
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};
