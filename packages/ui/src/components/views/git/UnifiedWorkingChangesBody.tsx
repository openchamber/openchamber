import React from 'react';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { MultiFileDiffEntry } from '../diffView/MultiFileDiffEntry';
import { useDiffReviewedFiles } from '../diffView/useDiffReviewedFiles';
import { GitDiffFindBar } from './GitDiffFindBar';
import { useWorkingFocus } from './useWorkingFocus';
import { useWorkingDiffNavigation, type WorkingEntryFindProps } from './useWorkingDiffNavigation';
import { toWorkingFileEntry } from '../diffView/diffData';
import { changesTreeFileOrder } from './changesTree';
import type { WorkingFocusRequest } from './useUnifiedGitPanel';
import type { DiffData, FileEntry } from '../diffView/types';
import type { GitStatus } from '@/lib/api/types';
import { ChangesPanel, type ChangesGroupConfig } from './ChangesPanel';
import { GitSidebarColumn } from './GitSidebarColumn';
import { DelegatedTooltip } from '@/components/ui/row-tooltip';
import { useSettledFlag } from '@/hooks/useSettledFlag';
import { useLatestRef } from '@/hooks/useLatestRef';
import { ProgressiveRows } from './ProgressiveRows';
import type { DiffCommentOrigin } from '@/lib/diffCommentOrigin';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const WORKING_ORIGIN: DiffCommentOrigin = { kind: 'working-tree' };
const STAGED_ORIGIN: DiffCommentOrigin = { kind: 'working-tree', staged: true };

const StageActionButton: React.FC<{
  symbol: '+' | '-';
  label: string;
  tooltip: string;
  onClick: () => void;
}> = ({ symbol, label, tooltip, onClick }) => (
  <button
    type="button"
    onClick={(event) => {
      event.stopPropagation();
      onClick();
    }}
    aria-label={label}
    data-row-tooltip={tooltip}
    className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-interactive-hover hover:text-foreground"
  >
    <Icon name={symbol === '+' ? 'add' : 'subtract'} className="size-3.5" />
  </button>
);

export type WorkingEntrySelection = {
  groupId: 'staged' | 'unstaged';
  path: string;
};

type WorkingGroupId = WorkingEntrySelection['groupId'];

type WorkingRowActions = {
  setExpanded: (groupId: WorkingGroupId, path: string, expanded: boolean) => void;
  openInEditor: (path: string, diffData: DiffData | null, staged: boolean) => void;
  toggleReviewed: (groupId: WorkingGroupId, path: string, diffData: DiffData | null) => void;
  applyFileAction: (groupId: WorkingGroupId, path: string) => void;
  revertFile: (groupId: WorkingGroupId, path: string) => void;
};

type CachedFileEntry = { source: GitStatus['files'][number]; entry: FileEntry };

const FILE_ENTRY_FIELDS = {
  path: 'path', index: 'index', working_dir: 'working_dir', previousPath: 'previousPath',
  insertions: 'insertions', deletions: 'deletions', isNew: 'isNew',
} as const satisfies { readonly [K in keyof Required<FileEntry>]: K };

const sameFileEntry = (a: FileEntry, b: FileEntry): boolean => (
  Object.values(FILE_ENTRY_FIELDS).every((field) => a[field] === b[field])
);

type WorkingChangeRowProps = {
  groupId: WorkingGroupId;
  file: FileEntry;
  directory: string;
  visible: boolean;
  layout: 'inline' | 'side-by-side';
  wrapLines: boolean;
  hideWhitespace: boolean;
  isExpanded: boolean;
  isOpeningInEditor: boolean;
  contentRevision: number;
  isReviewed: boolean;
  actionSymbol: '+' | '-';
  actionLabel: string;
  showRevert: boolean;
  isReverting: boolean;
  registerSectionRef: (path: string, node: HTMLElement | null) => void;
  actions: WorkingRowActions;
} & WorkingEntryFindProps;

const noopSelect = () => {};

const WorkingChangeRow = React.memo<WorkingChangeRowProps>(({
  groupId, file, directory, visible, layout, wrapLines, hideWhitespace, isExpanded, isOpeningInEditor,
  contentRevision, isReviewed, actionSymbol, actionLabel, showRevert, isReverting, registerSectionRef,
  actions, registerViewerRef, onFindWordRequest, onFullContextChange, findReveal,
}) => {
  const { t } = useI18n();
  const staged = groupId === 'staged';
  const path = file.path;
  const onExpandedChange = React.useCallback((_path: string, expanded: boolean) => actions.setExpanded(groupId, path, expanded), [actions, groupId, path]);
  const onOpenInEditor = React.useCallback((filePath: string, data: DiffData | null) => actions.openInEditor(filePath, data, staged), [actions, staged]);
  const onToggleReviewed = React.useCallback((filePath: string, data: DiffData | null) => actions.toggleReviewed(groupId, filePath, data), [actions, groupId]);

  return (
    <MultiFileDiffEntry
      visible={visible}
      directory={directory}
      file={file}
      layout={layout}
      wrapLines={wrapLines}
      hideWhitespace={hideWhitespace}
      isSelected={false}
      isExpanded={isExpanded}
      isMounted={isExpanded}
      onSelect={noopSelect}
      onExpandedChange={onExpandedChange}
      registerSectionRef={registerSectionRef}
      showOpenInEditorAction
      isOpeningInEditor={isOpeningInEditor}
      onOpenInEditor={onOpenInEditor}
      staged={staged}
      commentOrigin={staged ? STAGED_ORIGIN : WORKING_ORIGIN}
      hunkActionsEnabled
      contentRevision={contentRevision}
      isReviewed={isReviewed}
      reviewButtonAtEnd
      onToggleReviewed={onToggleReviewed}
      registerViewerRef={registerViewerRef}
      onFindWordRequest={onFindWordRequest}
      onFullContextChange={onFullContextChange}
      findReveal={findReveal}
      leadingAction={
        <StageActionButton
          symbol={actionSymbol}
          label={actionLabel}
          tooltip={t(actionSymbol === '+' ? 'contextTooltips.git.stageFile' : 'contextTooltips.git.unstageFile')}
          onClick={() => actions.applyFileAction(groupId, path)}
        />
      }
      extraFileActions={
        showRevert ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                disabled={isReverting}
                onClick={(e) => {
                  e.stopPropagation();
                  actions.revertFile(groupId, path);
                }}
                aria-label={t('gitView.changes.revertFileAria', { path })}
                className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-interactive-hover hover:text-[var(--status-error)]"
              >
                <Icon name={isReverting ? 'loader-4' : 'arrow-go-back'} className={cn('size-3.5', isReverting && 'animate-spin')} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={6}>{t('gitView.changes.revertFileConfirm')}</TooltipContent>
          </Tooltip>
        ) : null
      }
    />
  );
});

interface UnifiedWorkingChangesBodyProps {
  directory: string;
  visible: boolean;
  isWide: boolean;
  groups: ChangesGroupConfig[];
  diffStats: GitStatus['diffStats'];
  revertingPaths: Set<string>;
  isRevertingAll: boolean;
  hasPendingIndexMutation: boolean;
  onRevertAll: (paths: string[]) => Promise<void> | void;
  onRevertDirectory: (paths: string[]) => Promise<void> | void;
  getLayoutForFile: (path: string) => 'inline' | 'side-by-side';
  diffWrapLines: boolean;
  diffHideWhitespace: boolean;
  workingTreeRevision: number;
  fileRefreshNonce: ReadonlyMap<string, number>;
  focusRequest: WorkingFocusRequest | null;
  expandedKeys: Set<string>;
  onToggleExpandedKey: (key: string, expanded: boolean) => void;
  selectedEntry: WorkingEntrySelection | null;
  onSelectEntry: (selection: WorkingEntrySelection) => void;
  openingEditorFilePath: string | null;
  onOpenInEditor: (filePath: string, diffData: DiffData | null, staged: boolean) => void;
  commitSlot: React.ReactNode;
  unreviewedOnly?: boolean;
  onChangeUnreviewedOnly?: (enabled: boolean) => void;
}

const makeEntryKey = (groupId: string, path: string): string => `${groupId}:${path}`;

export const UnifiedWorkingChangesBody: React.FC<UnifiedWorkingChangesBodyProps> = ({
  directory,
  visible,
  isWide,
  groups,
  diffStats,
  revertingPaths,
  isRevertingAll,
  hasPendingIndexMutation,
  onRevertAll,
  onRevertDirectory,
  getLayoutForFile,
  diffWrapLines,
  diffHideWhitespace,
  workingTreeRevision,
  fileRefreshNonce,
  focusRequest,
  expandedKeys,
  onToggleExpandedKey,
  selectedEntry,
  onSelectEntry,
  openingEditorFilePath,
  onOpenInEditor,
  commitSlot,
  unreviewedOnly = false,
  onChangeUnreviewedOnly,
}) => {
  const { t } = useI18n();
  const [collapsedGroups, setCollapsedGroups] = React.useState<Set<string>>(() => new Set());
  const confirmDialog = useConfirmDialog();

  const runtimeKey = getRuntimeKey();
  const stagedFiles = React.useMemo(
    () => (groups.find((g) => g.id === 'staged')?.entries ?? []).map((file) => toWorkingFileEntry(file, 'staged', diffStats)),
    [diffStats, groups],
  );
  const workingFiles = React.useMemo(
    () => groups
      .filter((g) => g.id !== 'staged')
      .flatMap((g) => g.entries.map((file) => toWorkingFileEntry(file, g.statsScope, diffStats))),
    [diffStats, groups],
  );
  const stagedReviewed = useDiffReviewedFiles({
    runtimeKey,
    directory,
    activeDiffScope: 'staged',
    changedFiles: stagedFiles,
    filesReady: true,
    onReviewedChange: (path, reviewed) => {
      if (reviewed) onToggleExpandedKey(makeEntryKey('staged', path), false);
    },
  });
  const workingReviewed = useDiffReviewedFiles({
    runtimeKey,
    directory,
    activeDiffScope: 'working',
    changedFiles: workingFiles,
    filesReady: true,
    onReviewedChange: (path, reviewed) => {
      if (!reviewed) return;
      for (const group of groups) {
        if (group.id === 'staged') continue;
        if (group.entries.some((f) => f.path === path)) {
          onToggleExpandedKey(makeEntryKey(group.id, path), false);
        }
      }
    },
  });

  const visibleGroups = React.useMemo(() => groups.map((group) => {
    const paths = group.id === 'staged' ? stagedReviewed.reviewedPaths : workingReviewed.reviewedPaths;
    const entries = unreviewedOnly ? group.entries.filter((entry) => !paths.has(entry.path)) : group.entries;
    return { ...group, entries: isWide ? changesTreeFileOrder(entries) : entries };
  }).filter((group) => group.entries.length > 0), [groups, isWide, stagedReviewed.reviewedPaths, unreviewedOnly, workingReviewed.reviewedPaths]);
  const sidebarGroups = React.useMemo(() => visibleGroups.map((group) => ({
    ...group,
    onViewDiff: (path: string) => onSelectEntry({ groupId: group.id as WorkingEntrySelection['groupId'], path }),
  })), [onSelectEntry, visibleGroups]);

  const resolvedSelection = React.useMemo<WorkingEntrySelection | null>(() => {
    if (selectedEntry) {
      const group = visibleGroups.find((g) => g.id === selectedEntry.groupId);
      if (group?.entries.some((f) => f.path === selectedEntry.path)) {
        return selectedEntry;
      }
      if (unreviewedOnly && groups.some((g) => g.id === selectedEntry.groupId && g.entries.some((f) => f.path === selectedEntry.path))) {
        return null;
      }
      const otherGroup = visibleGroups.find((g) => g.entries.some((f) => f.path === selectedEntry.path));
      if (otherGroup) {
        return { groupId: otherGroup.id as 'staged' | 'unstaged', path: selectedEntry.path };
      }
    }
    const firstGroup = visibleGroups[0];
    const firstFile = firstGroup?.entries[0];
    if (!firstGroup || !firstFile) return null;
    return { groupId: firstGroup.id as 'staged' | 'unstaged', path: firstFile.path };
  }, [groups, selectedEntry, unreviewedOnly, visibleGroups]);

  const toggleGroup = React.useCallback((groupId: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  }, []);

  const requestRevertFile = React.useCallback(async (group: ChangesGroupConfig, path: string) => {
    const confirmed = await confirmDialog.confirm({
      title: t('gitView.changes.revertFileDialogTitle'),
      message: t('gitView.changes.revertFileDescription', { path }),
      action: t('gitView.changes.revertFileConfirm'),
      destructive: true,
    });
    if (confirmed) group.onRevertFile(path);
  }, [confirmDialog, t]);

  const requestRevertAll = React.useCallback(async () => {
    const allPaths = Array.from(new Set(visibleGroups.flatMap((g) => g.entries.map((f) => f.path))));
    if (allPaths.length === 0) return;
    const confirmed = await confirmDialog.confirm({
      title: t('gitView.changes.revertAllDialogTitle'),
      message: allPaths.length === 1
        ? t('gitView.changes.revertAllDescriptionSingle', { count: 1 })
        : t('gitView.changes.revertAllDescriptionPlural', { count: allPaths.length }),
      action: t('gitView.changes.revertAll'),
      destructive: true,
    });
    if (confirmed) await onRevertAll(allPaths);
  }, [confirmDialog, onRevertAll, t, visibleGroups]);

  const revealGroup = React.useCallback((groupId: string) => {
    setCollapsedGroups((prev) => {
      if (!prev.has(groupId)) return prev;
      const next = new Set(prev);
      next.delete(groupId);
      return next;
    });
  }, []);
  const expandKey = React.useCallback((key: string) => onToggleExpandedKey(key, true), [onToggleExpandedKey]);
  const selectRevealedEntry = React.useCallback((entry: WorkingEntrySelection) => {
    const paths = entry.groupId === 'staged' ? stagedReviewed.reviewedPaths : workingReviewed.reviewedPaths;
    if (unreviewedOnly && paths.has(entry.path)) onChangeUnreviewedOnly?.(false);
    onSelectEntry(entry);
  }, [onChangeUnreviewedOnly, onSelectEntry, stagedReviewed.reviewedPaths, unreviewedOnly, workingReviewed.reviewedPaths]);
  const { registerSectionRef, focus, revealEntry, cancel } = useWorkingFocus({
    focusRequest,
    groups,
    directory,
    revealGroup,
    expand: expandKey,
    select: selectRevealedEntry,
  });
  const contentRevisionOf = (path: string) => workingTreeRevision + (fileRefreshNonce.get(path) ?? 0);
  const noopRegisterRef = React.useCallback(() => {}, []);

  const findRootRef = React.useRef<HTMLDivElement | null>(null);
  const { diffFind, findFocusNonce, findPropsFor, toggleAndAdvance } = useWorkingDiffNavigation({
    directory,
    visible,
    groups: visibleGroups,
    diffStats,
    getLayoutForFile,
    diffHideWhitespace,
    workingTreeRevision,
    fileRefreshNonce,
    currentEntry: isWide ? resolvedSelection : selectedEntry,
    reviewFor: (entry) => entry.groupId === 'staged' ? stagedReviewed : workingReviewed,
    focus,
    expandEntry: revealEntry,
    cancelScrollHold: cancel,
    rootRef: findRootRef,
  });

  const rowHandlersRef = useLatestRef({
    groups, onToggleExpandedKey, onSelectEntry, onOpenInEditor, toggleAndAdvance, requestRevertFile,
  });
  const rowActions = React.useMemo<WorkingRowActions>(() => {
    const groupOf = (groupId: WorkingGroupId) => rowHandlersRef.current.groups.find((g) => g.id === groupId);
    return {
      setExpanded: (groupId, path, expanded) => {
        const handlers = rowHandlersRef.current;
        handlers.onToggleExpandedKey(makeEntryKey(groupId, path), expanded);
        if (expanded) handlers.onSelectEntry({ groupId, path });
      },
      openInEditor: (path, diffData, staged) => rowHandlersRef.current.onOpenInEditor(path, diffData, staged),
      toggleReviewed: (groupId, path, diffData) => rowHandlersRef.current.toggleAndAdvance({ groupId, path }, diffData),
      applyFileAction: (groupId, path) => groupOf(groupId)?.onActionFile(path),
      revertFile: (groupId, path) => {
        const group = groupOf(groupId);
        if (group) void rowHandlersRef.current.requestRevertFile(group, path);
      },
    };
  }, [rowHandlersRef]);

  const previousFileEntriesRef = React.useRef<ReadonlyMap<string, CachedFileEntry>>(new Map());
  const fileEntries = React.useMemo(() => {
    const previous = previousFileEntriesRef.current;
    const next = new Map<string, CachedFileEntry>();
    for (const group of groups) {
      for (const file of group.entries) {
        const key = makeEntryKey(group.id, file.path);
        const entry = toWorkingFileEntry(file, group.statsScope, diffStats);
        const kept = previous.get(key)?.entry;
        next.set(key, { source: file, entry: kept && sameFileEntry(kept, entry) ? kept : entry });
      }
    }
    previousFileEntriesRef.current = next;
    return next;
  }, [diffStats, groups]);
  const fileEntryOf = (group: ChangesGroupConfig, file: GitStatus['files'][number]): FileEntry => {
    const cached = fileEntries.get(makeEntryKey(group.id, file.path));
    return cached?.source === file ? cached.entry : toWorkingFileEntry(file, group.statsScope, diffStats);
  };

  const wideSettled = useSettledFlag(isWide);
  const wideDiffRef = React.useRef<HTMLDivElement | null>(null);
  const narrowListRef = React.useRef<HTMLDivElement | null>(null);

  const renderGroupHeader = (group: ChangesGroupConfig) => {
    const isCollapsed = collapsedGroups.has(group.id);
    const paths = group.entries.map((entry) => entry.path);
    return (
      <div className="flex h-8 items-center gap-1.5 px-2.5 select-none">
        <StageActionButton
          symbol={group.actionSymbol}
          label={group.actionAllLabel}
          tooltip={group.actionAllLabel}
          onClick={() => group.onActionAll(paths)}
        />
        <button
          type="button"
          onClick={() => toggleGroup(group.id)}
          className="flex min-w-0 items-center gap-1.5 rounded px-1 py-0.5 text-start hover:bg-interactive-hover"
        >
          <span className="typography-ui-label font-semibold text-foreground">{group.title}</span>
          <span className="typography-micro tabular-nums text-muted-foreground">{group.entries.length}</span>
          <Icon
            name={isCollapsed ? 'arrow-right-s' : 'arrow-down-s'}
            className="size-3.5 text-muted-foreground"
          />
        </button>
      </div>
    );
  };

  const renderRevertAllButton = () => {
    const hasUnstaged = visibleGroups.some((g) => g.showRevertActions !== false && g.entries.length > 0);
    if (unreviewedOnly || !hasUnstaged) return null;
    return (
      <div className="flex justify-end px-3 pt-2 pb-1">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={isRevertingAll}
          onClick={() => void requestRevertAll()}
          className="gap-1.5 text-[var(--status-error)] hover:bg-[var(--status-error-background)] hover:text-[var(--status-error)]"
        >
          <Icon name={isRevertingAll ? 'loader-4' : 'arrow-go-back'} className={cn('size-3.5', isRevertingAll && 'animate-spin')} />
          {t('gitView.changes.revertAll')}
        </Button>
      </div>
    );
  };

  const activeGroup = resolvedSelection
    ? visibleGroups.find((g) => g.id === resolvedSelection.groupId) ?? null
    : null;
  const activeRawFile = activeGroup && resolvedSelection
    ? activeGroup.entries.find((f) => f.path === resolvedSelection.path) ?? null
    : null;
  const activeFileEntry = activeGroup && activeRawFile
    ? toWorkingFileEntry(activeRawFile, activeGroup.statsScope, diffStats)
    : null;
  const activeIsStaged = activeGroup?.statsScope === 'staged';
  const reviewedEmptyState = unreviewedOnly && visibleGroups.length === 0 ? (
    <div className="flex flex-1 items-center justify-center px-6 text-center typography-meta text-muted-foreground">
      {t('diffView.reviewed.allReviewed')}
    </div>
  ) : null;

  const wideBody = (
    <div className="flex min-h-0 flex-1 overflow-hidden" aria-busy={hasPendingIndexMutation || undefined}>
      <GitSidebarColumn>
        <div className="min-h-0 flex-1 overflow-hidden ps-1.5 pt-1">
          <ChangesPanel
            groups={sidebarGroups}
            diffStats={diffStats}
            revertingPaths={revertingPaths}
            isRevertingAll={isRevertingAll}
            onRevertAll={unreviewedOnly ? undefined : onRevertAll}
            onRevertDirectory={onRevertDirectory}
            memoryKey={`changes:${getRuntimeKey()}:${directory}`}
            memoryReady
            selectedKey={resolvedSelection ? `${resolvedSelection.groupId}:${resolvedSelection.path}` : null}
            alwaysTree
            headerBackgroundClassName="bg-background"
            scrollSurface="var(--background)"
          />
        </div>
        <div className="shrink-0 border-t border-edge-muted bg-background px-3">
          {commitSlot}
        </div>
      </GitSidebarColumn>

      <div ref={wideDiffRef} className="flex min-w-0 flex-1 flex-col overflow-hidden bg-background">
        <DelegatedTooltip containerRef={wideDiffRef} sideOffset={6} />
        {activeFileEntry && activeGroup ? (
          <ScrollableOverlay outerClassName="flex-1 min-h-0" disableHorizontal preventOverscroll data-diff-virtual-root>
            <div data-diff-virtual-content>
            <MultiFileDiffEntry
              key={`${activeGroup.id}:${activeFileEntry.path}`}
              visible={visible}
              directory={directory}
              file={activeFileEntry}
              layout={getLayoutForFile(activeFileEntry.path)}
              wrapLines={diffWrapLines}
              hideWhitespace={diffHideWhitespace}
              isSelected={false}
              isExpanded
              isMounted={wideSettled}
              hideExpandChevron
              onSelect={() => {}}
              onExpandedChange={() => {}}
              registerSectionRef={noopRegisterRef}
              showOpenInEditorAction
              isOpeningInEditor={openingEditorFilePath === activeFileEntry.path}
              onOpenInEditor={(path, data) => onOpenInEditor(path, data, activeIsStaged)}
              staged={activeIsStaged}
              commentOrigin={activeIsStaged ? STAGED_ORIGIN : WORKING_ORIGIN}
              hunkActionsEnabled
              contentRevision={contentRevisionOf(activeFileEntry.path)}
              isReviewed={(activeIsStaged ? stagedReviewed.reviewedPaths : workingReviewed.reviewedPaths).has(activeFileEntry.path)}
              onToggleReviewed={(path, diff) => toggleAndAdvance({ groupId: activeIsStaged ? 'staged' : 'unstaged', path }, diff)}
              {...findPropsFor(activeGroup.id as WorkingEntrySelection['groupId'], activeFileEntry.path)}
              leadingAction={
                <StageActionButton
                  symbol={activeGroup.actionSymbol}
                  label={activeGroup.getActionLabel(activeFileEntry.path)}
                  tooltip={t(activeGroup.actionSymbol === '+' ? 'contextTooltips.git.stageFile' : 'contextTooltips.git.unstageFile')}
                  onClick={() => activeGroup.onActionFile(activeFileEntry.path)}
                />
              }
              extraFileActions={
                activeGroup.showRevertActions !== false ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        disabled={revertingPaths.has(activeFileEntry.path)}
                        onClick={(e) => {
                          e.stopPropagation();
                          void requestRevertFile(activeGroup, activeFileEntry.path);
                        }}
                        aria-label={t('gitView.changes.revertFileAria', { path: activeFileEntry.path })}
                        className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-interactive-hover hover:text-[var(--status-error)]"
                      >
                        <Icon
                          name={revertingPaths.has(activeFileEntry.path) ? 'loader-4' : 'arrow-go-back'}
                          className={cn('size-3.5', revertingPaths.has(activeFileEntry.path) && 'animate-spin')}
                        />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="top" sideOffset={6}>{t('gitView.changes.revertFileConfirm')}</TooltipContent>
                  </Tooltip>
                ) : null
              }
            />
            </div>
          </ScrollableOverlay>
        ) : reviewedEmptyState}
      </div>
    </div>
  );

  let expandedRows = 0;
  let rowIndex = 0;
  for (const group of visibleGroups) {
    if (collapsedGroups.has(group.id)) continue;
    for (const file of group.entries) {
      rowIndex += 1;
      if (expandedKeys.has(makeEntryKey(group.id, file.path))) expandedRows = rowIndex;
    }
  }

  const narrowBody = (
    <div ref={narrowListRef} className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-busy={hasPendingIndexMutation || undefined}>
      <DelegatedTooltip containerRef={narrowListRef} sideOffset={6} />
      {reviewedEmptyState ?? <ScrollableOverlay
        outerClassName="flex-1 min-h-0"
        className="pb-3"
        disableHorizontal
        preventOverscroll
        data-diff-virtual-root
      >
        <div data-diff-virtual-content>
        <div aria-hidden className="h-1" />
        <ProgressiveRows minimum={expandedRows}>{(limit) => {
        let rowBudget = limit;
        return visibleGroups.map((group) => {
          const isCollapsed = collapsedGroups.has(group.id);
          const shownEntries = isCollapsed ? [] : group.entries.slice(0, Math.max(0, rowBudget));
          rowBudget -= shownEntries.length;
          const showRevert = group.showRevertActions !== false;

          return (
            <div key={group.id} className="mb-1">
              {renderGroupHeader(group)}
              {!isCollapsed && (
                <div className="flex flex-col">
                  {shownEntries.map((file) => {
                    const entryKey = makeEntryKey(group.id, file.path);
                    const isExpanded = expandedKeys.has(entryKey);
                    const groupId = group.id as WorkingGroupId;

                    return (
                      <WorkingChangeRow
                        key={entryKey}
                        groupId={groupId}
                        file={fileEntryOf(group, file)}
                        directory={directory}
                        visible={isExpanded && visible}
                        layout={getLayoutForFile(file.path)}
                        wrapLines={diffWrapLines}
                        hideWhitespace={diffHideWhitespace}
                        isExpanded={isExpanded}
                        isOpeningInEditor={openingEditorFilePath === file.path}
                        contentRevision={contentRevisionOf(file.path)}
                        isReviewed={(groupId === 'staged' ? stagedReviewed.reviewedPaths : workingReviewed.reviewedPaths).has(file.path)}
                        actionSymbol={group.actionSymbol}
                        actionLabel={group.getActionLabel(file.path)}
                        showRevert={showRevert}
                        isReverting={revertingPaths.has(file.path)}
                        registerSectionRef={registerSectionRef[groupId]}
                        actions={rowActions}
                        {...findPropsFor(groupId, file.path)}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          );
        });
        }}</ProgressiveRows>
        {renderRevertAllButton()}
        </div>
      </ScrollableOverlay>}
      <div className="shrink-0 border-t border-edge-muted bg-background px-4">
        {commitSlot}
      </div>
    </div>
  );

  return (
    <>
      {confirmDialog.dialog}
      <div ref={findRootRef} tabIndex={-1} data-find-surface="" className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <GitDiffFindBar find={diffFind} focusNonce={findFocusNonce} />
        {isWide ? wideBody : narrowBody}
      </div>
    </>
  );
};
