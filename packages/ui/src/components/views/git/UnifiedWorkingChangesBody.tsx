import React from 'react';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { MultiFileDiffEntry } from '../diffView/MultiFileDiffEntry';
import { useReadingAnchor } from '@/hooks/useReadingAnchor';
import { useFocusAfterRemovedRow } from '@/hooks/useFocusAfterRemovedRow';
import { StageActionButton, WorkingChangeRow, type WorkingRowActions } from './WorkingChangeRow';
import { useIntersectionRows } from '@/hooks/useIntersectionRows';
import { STAGED_ORIGIN, WORKING_ORIGIN } from './workingCommentOrigins';
import { GitDiffFindBar } from './GitDiffFindBar';
import { useWorkingFocus } from './useWorkingFocus';
import { useWorkingDiffNavigation } from './useWorkingDiffNavigation';
import { useWorkingReviewedFiles } from './useWorkingReviewedFiles';
import { useLinesOwed } from './useLinesOwed';
import type { DiffFileLayout, DiffLayoutFile } from '../diffView/diffLayout';
import { toWorkingFileEntry } from '../diffView/diffData';
import { changesTreeFileOrder } from './changesTree';
import type { WorkingFocusRequest } from './useUnifiedGitPanel';
import { stillChanged } from '../diffView/changedFiles';
import { STAGED_SCOPE, useKeptDiffs, WORKING_SCOPE } from '../diffView/keptDiffs';
import type { ChangedFile, DiffData, FileEntry } from '../diffView/types';
import type { GitStatus } from '@/lib/api/types';
import type { ProjectRepository } from '@/lib/projectRepositories';
import type { HunkDiffAction } from './HunkActions';
import { ROW_ACTION_CLASS } from './rowAction';
import { ChangesPanel, type ChangesGroupConfig, type ChangesPanelExtraRow } from './ChangesPanel';
import { entryOf, revertFileQuestion, type WorkingChangesGroup } from './workingChangeGroups';
import { sectionEntryKey, workingEntryKey, type WorkingEntry } from './workingEntry';
import { GitSidebarColumn } from './GitSidebarColumn';
import { RepositoryListEnd, RepositoryRow, type RepositoryListing } from './RepositoryRows';
import { DelegatedTooltip } from '@/components/ui/row-tooltip';
import { useSettledFlag } from '@/hooks/useSettledFlag';
import { useLatestRef } from '@/hooks/useLatestRef';
import { WindowedRows } from '../diffView/WindowedRows';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { FOCUS_REGION } from '@/lib/pointerFocus';
import { useUIStore } from '@/stores/useUIStore';

type GitStatusFile = ChangedFile;

type RepositoryBlock = {
  repository: string;
  row: ProjectRepository | null;
  groups: WorkingChangesGroup[];
};

type CachedFileEntry = { source: GitStatusFile; entry: FileEntry };

const FILE_ENTRY_FIELDS = {
  path: 'path', index: 'index', working_dir: 'working_dir', previousPath: 'previousPath',
  insertions: 'insertions', deletions: 'deletions', isNew: 'isNew', keptDiff: 'keptDiff',
} as const satisfies { readonly [K in keyof Required<FileEntry>]: K };

const sameFileEntry = (a: FileEntry, b: FileEntry): boolean => (
  Object.values(FILE_ENTRY_FIELDS).every((field) => a[field] === b[field])
);

interface UnifiedWorkingChangesBodyProps {
  scopeDirectory: string;
  projectRoot: string;
  visible: boolean;
  isWide: boolean;
  groups: WorkingChangesGroup[];
  repositories: RepositoryListing | null;
  knownRepositories?: readonly string[];
  activeRepository: string | null;
  diffStatsOf: (repository: string) => GitStatus['diffStats'];
  hasPendingIndexMutation: boolean;
  onRevertAll: (repository: string, paths: string[]) => Promise<void> | void;
  onRevertDirectory: (repository: string, paths: string[]) => Promise<void> | void;
  getLayoutForFile: (file: DiffLayoutFile) => DiffFileLayout;
  diffWrapLines: boolean;
  diffHideWhitespace: boolean;
  contentRevisionOf: (repository: string, path: string) => number;
  focusRequest: WorkingFocusRequest | null;
  onFocusRequestExpired: () => void;
  onWantRepository: (directory: string) => void;
  expandedKeys: Set<string>;
  onToggleExpandedKey: (key: string, expanded: boolean) => void;
  selectedEntry: WorkingEntry | null;
  onSelectEntry: (entry: WorkingEntry) => void;
  onRevealEntry: (entry: WorkingEntry) => void;
  openingEditor: { repository: string; path: string } | null;
  onOpenInEditor: (repository: string, filePath: string, diffData: DiffData | null, staged: boolean) => void;
  commitSlot: React.ReactNode;
  emptySlot: React.ReactNode;
  unreviewedOnly?: boolean;
  onChangeUnreviewedOnly?: (enabled: boolean) => void;
}

const ROW_OVERSCAN_PX = 400;
const INITIALLY_NEAR_ROWS = 24;
const NO_ROW_KEYS: readonly string[] = [];

const NO_REVERTING_PATHS: ReadonlySet<string> = new Set();
const NO_COLLAPSED: ReadonlySet<string> = new Set();
const ignore = () => {};
const isFileRow = () => true;

const toggled = (previous: ReadonlySet<string>, value: string): ReadonlySet<string> => {
  const next = new Set(previous);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
};

const without = (previous: ReadonlySet<string>, value: string): ReadonlySet<string> => {
  if (!previous.has(value)) return previous;
  const next = new Set(previous);
  next.delete(value);
  return next;
};

export const UnifiedWorkingChangesBody: React.FC<UnifiedWorkingChangesBodyProps> = ({
  scopeDirectory,
  projectRoot,
  visible,
  isWide,
  groups,
  repositories,
  knownRepositories: knownRepositoriesProp,
  activeRepository,
  diffStatsOf,
  hasPendingIndexMutation,
  onRevertAll,
  onRevertDirectory,
  getLayoutForFile,
  diffWrapLines,
  diffHideWhitespace,
  contentRevisionOf,
  focusRequest,
  onFocusRequestExpired,
  onWantRepository,
  expandedKeys,
  onToggleExpandedKey,
  selectedEntry,
  onSelectEntry,
  onRevealEntry,
  openingEditor,
  onOpenInEditor,
  commitSlot,
  emptySlot,
  unreviewedOnly = false,
  onChangeUnreviewedOnly,
}) => {
  const { t } = useI18n();
  const gitChangesViewMode = useUIStore((state) => state.gitChangesViewMode);
  const [collapsedGroups, setCollapsedGroups] = React.useState<ReadonlySet<string>>(NO_COLLAPSED);
  const [collapsedRepositories, setCollapsedRepositories] = React.useState<ReadonlySet<string>>(NO_COLLAPSED);
  const confirmDialog = useConfirmDialog();

  const collapseReviewed = (entry: WorkingEntry, reviewed: boolean) => {
    if (reviewed) onToggleExpandedKey(workingEntryKey(entry), false);
  };
  const review = useWorkingReviewedFiles({ runtimeKey: getRuntimeKey(), groups, onReviewedChange: collapseReviewed });
  const isReviewed = review.isReviewed;

  const visibleGroups = React.useMemo(() => groups.map((group) => {
    const entries = unreviewedOnly ? group.entries.filter((file) => !isReviewed(entryOf(group, file.path))) : group.entries;
    return { ...group, entries: isWide ? changesTreeFileOrder(entries) : entries };
  }).filter((group) => group.entries.length > 0), [groups, isReviewed, isWide, unreviewedOnly]);
  const revertIn = repositories ? repositories.active : undefined;
  const revertGroups = React.useMemo(() => (
    revertIn === undefined ? visibleGroups : visibleGroups.filter((group) => group.repository === revertIn?.directory)
  ), [revertIn, visibleGroups]);
  const keptDiffs = useKeptDiffs();
  const isRevertingAll = revertGroups.some((group) => group.reverting?.everything);

  const blocks = React.useMemo<RepositoryBlock[]>(() => {
    if (repositories) {
      return repositories.shown.map((row) => ({
        repository: row.directory,
        row,
        groups: visibleGroups.filter((group) => group.repository === row.directory),
      }));
    }
    const byRepository = new Map<string, RepositoryBlock>();
    for (const group of visibleGroups) {
      const block = byRepository.get(group.repository) ?? { repository: group.repository, row: null, groups: [] };
      block.groups.push(group);
      byRepository.set(group.repository, block);
    }
    return [...byRepository.values()];
  }, [repositories, visibleGroups]);

  const resolvedSelection = React.useMemo<WorkingEntry | null>(() => {
    if (selectedEntry) {
      const inRepository = visibleGroups.filter((g) => g.repository === selectedEntry.repository);
      const group = inRepository.find((g) => g.section === selectedEntry.section);
      if (group?.entries.some((f) => f.path === selectedEntry.path)) {
        return selectedEntry;
      }
      const hiddenAsReviewed = unreviewedOnly && groups.some((g) => (
        g.repository === selectedEntry.repository && g.section === selectedEntry.section && g.entries.some((f) => f.path === selectedEntry.path)
      ));
      if (hiddenAsReviewed) return null;
      const otherGroup = inRepository.find((g) => g.entries.some((f) => f.path === selectedEntry.path));
      if (otherGroup) {
        return entryOf(otherGroup, selectedEntry.path);
      }
    }
    for (const group of visibleGroups) {
      const scope = group.section === 'staged' ? STAGED_SCOPE : WORKING_SCOPE;
      const commented = group.entries.find((file) => keptDiffs.some((kept) => (
        kept.directory === group.repository && kept.scope === scope && kept.path === file.path
      )));
      if (commented) return entryOf(group, commented.path);
    }
    const firstGroup = visibleGroups.find((g) => g.repository === activeRepository) ?? visibleGroups[0];
    const firstFile = firstGroup?.entries[0];
    if (!firstGroup || !firstFile) return null;
    return entryOf(firstGroup, firstFile.path);
  }, [activeRepository, groups, keptDiffs, selectedEntry, unreviewedOnly, visibleGroups]);

  const toggleGroup = React.useCallback((groupId: string) => {
    setCollapsedGroups((previous) => toggled(previous, groupId));
  }, []);
  const toggleRepository = React.useCallback((directory: string) => {
    setCollapsedRepositories((previous) => toggled(previous, directory));
  }, []);

  const requestRevertFile = React.useCallback(async (group: ChangesGroupConfig, path: string) => {
    const confirmed = await confirmDialog.confirm({
      title: t('gitView.changes.revertFileDialogTitle'),
      message: revertFileQuestion(group, path, t),
      object: path,
      action: t('gitView.changes.revertFileConfirm'),
      destructive: true,
    });
    if (confirmed) group.onRevertFile(path);
  }, [confirmDialog, t]);

  const pathsByRepository = React.useMemo(() => {
    const byRepository = new Map<string, Set<string>>();
    for (const group of revertGroups) {
      const paths = byRepository.get(group.repository) ?? new Set<string>();
      stillChanged(group.entries).forEach((file) => paths.add(file.path));
      byRepository.set(group.repository, paths);
    }
    return byRepository;
  }, [revertGroups]);
  const revertEverything = React.useCallback(async () => {
    const isCurrentVisit = captureRuntimeInstance();
    for (const [repository, paths] of pathsByRepository) {
      if (!isCurrentVisit()) return;
      await onRevertAll(repository, [...paths]);
    }
  }, [onRevertAll, pathsByRepository]);

  const requestRevertAll = React.useCallback(async () => {
    const count = [...pathsByRepository.values()].reduce((total, paths) => total + paths.size, 0);
    if (count === 0) return;
    const isCurrentVisit = captureRuntimeInstance();
    const confirmed = await confirmDialog.confirm({
      title: t('gitView.changes.revertAllDialogTitle'),
      message: revertIn
        ? t(count === 1 ? 'gitView.repositories.revertAllInDescriptionSingle' : 'gitView.repositories.revertAllInDescriptionPlural', { count, name: revertIn.label })
        : count === 1
          ? t('gitView.changes.revertAllDescriptionSingle', { count: 1 })
          : t('gitView.changes.revertAllDescriptionPlural', { count }),
      object: revertIn?.label,
      action: t('gitView.changes.revertAll'),
      destructive: true,
    });
    if (confirmed && isCurrentVisit()) await revertEverything();
  }, [confirmDialog, pathsByRepository, revertEverything, revertIn, t]);

  const revealGroup = React.useCallback((groupId: string) => {
    setCollapsedGroups((previous) => without(previous, groupId));
    const repository = groups.find((group) => group.id === groupId)?.repository;
    if (repository) setCollapsedRepositories((previous) => without(previous, repository));
  }, [groups]);
  const expandKey = React.useCallback((key: string) => onToggleExpandedKey(key, true), [onToggleExpandedKey]);
  const knownRepositories = React.useMemo(
    () => repositories?.directories ?? (knownRepositoriesProp && knownRepositoriesProp.length > 0 ? knownRepositoriesProp : (activeRepository ? [activeRepository] : [])),
    [activeRepository, knownRepositoriesProp, repositories],
  );
  const selectRevealedEntry = React.useCallback((entry: WorkingEntry) => {
    if (unreviewedOnly && isReviewed(entry)) onChangeUnreviewedOnly?.(false);
    onSelectEntry(entry);
  }, [isReviewed, onChangeUnreviewedOnly, onSelectEntry, unreviewedOnly]);
  const { registerRefIn, focus, revealEntry, cancel } = useWorkingFocus({
    focusRequest,
    groups,
    root: projectRoot,
    repositories: knownRepositories,
    revealGroup,
    expand: expandKey,
    select: selectRevealedEntry,
    show: onRevealEntry,
    wantRepository: repositories || knownRepositories.length > 1 ? onWantRepository : undefined,
    expire: onFocusRequestExpired,
  });
  const commentLabelOf = (group: WorkingChangesGroup, path: string): string | undefined => (
    group.repository.startsWith(`${projectRoot}/`) ? `${group.repository.slice(projectRoot.length + 1)}/${path}` : undefined
  );
  const revertDirectory = React.useCallback((paths: string[], group: ChangesGroupConfig) => (
    onRevertDirectory(group.repository ?? scopeDirectory, paths)
  ), [onRevertDirectory, scopeDirectory]);

  const findRootRef = React.useRef<HTMLDivElement | null>(null);
  const { diffFind, findFocusNonce, findPropsFor, toggleAndAdvance } = useWorkingDiffNavigation({
    scopeDirectory,
    visible,
    groups: visibleGroups,
    diffStatsOf,
    getLayoutForFile,
    diffHideWhitespace,
    contentRevisionOf,
    currentEntry: isWide ? resolvedSelection : selectedEntry,
    review,
    focus,
    expandEntry: revealEntry,
    cancelScrollHold: cancel,
    rootRef: findRootRef,
  });

  const activate = repositories?.onActivate;
  const actIn = repositories?.onAction;

  const rowHandlersRef = useLatestRef({
    groups, onToggleExpandedKey, onSelectEntry, onOpenInEditor, toggleAndAdvance, requestRevertFile, actIn,
  });
  const rowActions = React.useMemo<WorkingRowActions>(() => {
    const groupOf = (groupId: string) => rowHandlersRef.current.groups.find((g) => g.id === groupId);
    return {
      setExpanded: (groupId, path, expanded) => {
        const handlers = rowHandlersRef.current;
        const group = groupOf(groupId);
        if (!group) return;
        const entry = entryOf(group, path);
        handlers.onToggleExpandedKey(workingEntryKey(entry), expanded);
        if (expanded) handlers.onSelectEntry(entry);
      },
      openInEditor: (groupId, path, diffData) => {
        const group = groupOf(groupId);
        if (group) rowHandlersRef.current.onOpenInEditor(group.repository, path, diffData, group.statsScope === 'staged');
      },
      toggleReviewed: (groupId, path, diffData) => {
        const group = groupOf(groupId);
        if (group) rowHandlersRef.current.toggleAndAdvance(entryOf(group, path), diffData);
      },
      applyFileAction: (groupId, path) => groupOf(groupId)?.onActionFile(path),
      revertFile: (groupId, path) => {
        const group = groupOf(groupId);
        if (group) void rowHandlersRef.current.requestRevertFile(group, path);
      },
      hunkAction: (groupId, action) => {
        const group = groupOf(groupId);
        if (group) rowHandlersRef.current.actIn?.(group.repository, action);
      },
    };
  }, [rowHandlersRef]);
  const sidebarGroups = React.useMemo(() => visibleGroups.map((group) => ({
    ...group,
    onViewDiff: (path: string) => onSelectEntry(entryOf(group, path)),
    review: {
      isReviewed: (path: string) => isReviewed(entryOf(group, path)),
      onToggle: (path: string) => rowActions.toggleReviewed(group.id, path, null),
    },
  })), [isReviewed, onSelectEntry, rowActions, visibleGroups]);

  const previousFileEntriesRef = React.useRef<ReadonlyMap<string, CachedFileEntry>>(new Map());
  const fileEntries = React.useMemo(() => {
    const previous = previousFileEntriesRef.current;
    const next = new Map<string, CachedFileEntry>();
    for (const group of groups) {
      for (const file of group.entries) {
        const key = sectionEntryKey(group.id, file.path);
        const entry = toWorkingFileEntry(file, group.statsScope, diffStatsOf(group.repository));
        const kept = previous.get(key)?.entry;
        next.set(key, { source: file, entry: kept && sameFileEntry(kept, entry) ? kept : entry });
      }
    }
    previousFileEntriesRef.current = next;
    return next;
  }, [diffStatsOf, groups]);
  const rowKeys = React.useMemo(
    () => new Map(visibleGroups.map((group) => [group.id, group.entries.map((file) => workingEntryKey(entryOf(group, file.path)))])),
    [visibleGroups],
  );
  const fileEntryOf = (group: WorkingChangesGroup, file: GitStatusFile): FileEntry => {
    const cached = fileEntries.get(sectionEntryKey(group.id, file.path));
    return cached?.source === file ? cached.entry : toWorkingFileEntry(file, group.statsScope, diffStatsOf(group.repository));
  };

  const narrowScrollerRef = React.useRef<HTMLElement | null>(null);
  const [narrowScroller, setNarrowScroller] = React.useState<HTMLElement | null>(null);
  const attachNarrowScroller = React.useCallback((node: HTMLElement | null) => {
    narrowScrollerRef.current = node;
    setNarrowScroller(node);
  }, []);
  const observeRow = useIntersectionRows(narrowScrollerRef, narrowScroller !== null, ROW_OVERSCAN_PX);
  useReadingAnchor(narrowScroller);

  const wideSettled = useSettledFlag(isWide);
  const linesOwed = useLinesOwed(groups);
  const wideDiffRef = React.useRef<HTMLDivElement | null>(null);
  const narrowListRef = React.useRef<HTMLDivElement | null>(null);

  const shownCounts = React.useMemo(() => {
    const paths = new Map<string, Set<string>>();
    for (const group of visibleGroups) {
      const shown = paths.get(group.repository) ?? new Set<string>();
      stillChanged(group.entries).forEach((file) => shown.add(file.path));
      paths.set(group.repository, shown);
    }
    return paths;
  }, [visibleGroups]);
  const unstagedByRepository = React.useMemo(() => {
    const map = new Map<string, WorkingChangesGroup>();
    for (const group of groups) {
      if (group.statsScope === 'working' && stillChanged(group.entries).length > 0) {
        map.set(group.repository, group);
      }
    }
    return map;
  }, [groups]);

  const renderRepositoryRow = React.useCallback((row: ProjectRepository, follows: boolean) => {
    const unstaged = unstagedByRepository.get(row.directory);
    return (
      <RepositoryRow
        repository={row}
        shownCount={shownCounts.get(row.directory)?.size ?? 0}
        follows={follows}
        expanded={!collapsedRepositories.has(row.directory)}
        onToggle={toggleRepository}
        onActivate={activate ?? ignore}
        onStageAll={unstaged ? () => unstaged.onActionAll(stillChanged(unstaged.entries).map((entry) => entry.path)) : undefined}
      />
    );
  }, [activate, collapsedRepositories, shownCounts, toggleRepository, unstagedByRepository]);

  const renderGroupHeader = (group: ChangesGroupConfig, nested = false) => {
    const isCollapsed = collapsedGroups.has(group.id);
    const paths = stillChanged(group.entries).map((entry) => entry.path);
    return (
      <div className={cn('flex items-center gap-1.5 select-none', nested ? 'h-7 ps-5 pe-2.5' : 'h-8 px-2.5')}>
        {paths.length > 0 ? <StageActionButton
          symbol={group.actionSymbol}
          label={group.actionAllLabel}
          tooltip={group.actionAllLabel}
          onClick={() => group.onActionAll(paths)}
        /> : null}
        <button
          type="button"
          onClick={() => toggleGroup(group.id)}
          aria-expanded={!isCollapsed}
          className={cn('oc-control-focus group flex min-w-0 items-center gap-1.5 rounded-sm px-1 py-0.5 text-start outline-none transition-colors hover:text-foreground', nested ? 'text-muted-foreground' : 'text-[var(--oc-text-intermediate)]')}
        >
          <span className={cn('min-w-0 truncate font-medium', nested ? 'typography-micro' : 'typography-ui-label')}>
            {group.title}
          </span>
          <span className="typography-micro tabular-nums text-muted-foreground">{paths.length}</span>
          <Icon
            name="arrow-down-s"
            className={cn('size-3.5 shrink-0 text-muted-foreground transition-[rotate,color] group-hover:text-foreground', isCollapsed && '-rotate-90 rtl:rotate-90')}
          />
        </button>
      </div>
    );
  };

  const renderRevertAllButton = () => {
    const hasUnstaged = revertGroups.some((g) => g.showRevertActions !== false && stillChanged(g.entries).length > 0);
    if (unreviewedOnly || !hasUnstaged) return null;
    return (
      <div className="flex justify-end px-3 pt-2 pb-1">
        <Button
          type="button"
          variant="destructive"
          size="xs"
          disabled={isRevertingAll}
          aria-busy={isRevertingAll}
          onClick={() => void requestRevertAll()}
          className="max-w-full"
        >
          <Icon name={isRevertingAll ? 'loader-4' : 'arrow-go-back'} className={cn('size-3.5 shrink-0', isRevertingAll && 'animate-spin')} />
          <span className="min-w-0 truncate">
            {revertIn ? t('gitView.repositories.revertAllIn', { name: revertIn.label }) : t('gitView.changes.revertAll')}
          </span>
        </Button>
      </div>
    );
  };

  const renderWideEntry = (group: WorkingChangesGroup, file: GitStatusFile) => {
    const entry = entryOf(group, file.path);
    const isStaged = group.statsScope === 'staged';
    const isReverting = (group.reverting?.paths ?? NO_REVERTING_PATHS).has(file.path);
    return (
      <MultiFileDiffEntry
        key={workingEntryKey(entry)}
        visible={visible}
        directory={group.repository}
        file={fileEntryOf(group, file)}
        layout={getLayoutForFile(fileEntryOf(group, file))}
        wrapLines={diffWrapLines}
        hideWhitespace={diffHideWhitespace}
        isSelected={false}
        isExpanded
        isMounted={wideSettled && !linesOwed.has(group.repository)}
        singleFile
        onSelect={ignore}
        onExpandedChange={ignore}
        registerSectionRef={ignore}
        showOpenInEditorAction
        isOpeningInEditor={openingEditor?.repository === group.repository && openingEditor.path === file.path}
        onOpenInEditor={(path, data) => onOpenInEditor(group.repository, path, data, isStaged)}
        staged={isStaged}
        commentOrigin={isStaged ? STAGED_ORIGIN : WORKING_ORIGIN}
        commentLabel={commentLabelOf(group, file.path)}
        commentScope={isStaged ? STAGED_SCOPE : WORKING_SCOPE}
        hunkActionsEnabled
        onHunkAction={actIn ? (_path: string, action: HunkDiffAction) => actIn(group.repository, action) : undefined}
        contentRevision={contentRevisionOf(group.repository, file.path)}
        isReviewed={isReviewed(entry)}
        onToggleReviewed={(_path, diff) => toggleAndAdvance(entry, diff)}
        {...findPropsFor(entry)}
        trailingAction={
          <StageActionButton
            symbol={group.actionSymbol}
            label={group.getActionLabel(file.path)}
            tooltip={t(group.actionSymbol === '+' ? 'contextTooltips.git.stageFile' : 'contextTooltips.git.unstageFile')}
            onClick={() => group.onActionFile(file.path)}
          />
        }
        extraFileActions={
          group.showRevertActions !== false ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  disabled={isReverting}
                  onClick={(e) => {
                    e.stopPropagation();
                    void requestRevertFile(group, file.path);
                  }}
                  aria-label={t('gitView.changes.revertFileAria', { path: file.path })}
                  aria-busy={isReverting}
                  className={cn(ROW_ACTION_CLASS, 'size-6 hover:text-[var(--error-text)]')}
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
  };

  const activeGroup = resolvedSelection
    ? visibleGroups.find((g) => g.repository === resolvedSelection.repository && g.section === resolvedSelection.section) ?? null
    : null;
  const activeFile = activeGroup && resolvedSelection
    ? activeGroup.entries.find((f) => f.path === resolvedSelection.path) ?? null
    : null;

  const reviewedEmptyState = unreviewedOnly && visibleGroups.length === 0 ? (
    <div className="flex flex-1 items-center justify-center px-6 text-center typography-meta text-muted-foreground">
      {t('diffView.reviewed.allReviewed')}
    </div>
  ) : null;

  const hiddenGroups = React.useMemo(() => new Set(
    visibleGroups.filter((group) => collapsedRepositories.has(group.repository)).map((group) => group.id),
  ), [collapsedRepositories, visibleGroups]);

  const sidebarRows = React.useMemo(() => {
    if (!repositories) return null;
    const before = new Map<string, ChangesPanelExtraRow[]>();
    let waiting: ChangesPanelExtraRow[] = [];
    for (const block of blocks) {
      if (block.row) waiting.push({ key: `repository:${block.repository}`, node: renderRepositoryRow(block.row, block !== blocks[0]) });
      const first = block.groups[0];
      if (!first) continue;
      before.set(first.id, waiting);
      waiting = [];
    }
    return { before, after: [...waiting, { key: 'repositories-end', node: <RepositoryListEnd listing={repositories} /> }] };
  }, [blocks, renderRepositoryRow, repositories]);

  const wideBody = (
    <div className="flex min-h-0 flex-1 overflow-hidden" aria-busy={hasPendingIndexMutation || undefined}>
      <GitSidebarColumn>
        <div className="min-h-0 flex-1 overflow-hidden ps-1.5 pt-1">
          <ChangesPanel
            groups={sidebarGroups}
            hiddenGroups={hiddenGroups}
            rowsBefore={sidebarRows?.before}
            rowsAfter={sidebarRows?.after}
            revertIn={revertIn}
            diffStats={diffStatsOf(activeRepository ?? scopeDirectory)}
            revertingPaths={NO_REVERTING_PATHS}
            isRevertingAll={isRevertingAll}
            onRevertAll={unreviewedOnly ? undefined : revertEverything}
            onRevertDirectory={revertDirectory}
            memoryKey={`changes:${getRuntimeKey()}:${scopeDirectory}`}
            memoryReady
            selectedKey={resolvedSelection ? workingEntryKey(resolvedSelection) : null}
            alwaysTree={gitChangesViewMode === 'tree'}
            nestedInRepositories={Boolean(repositories)}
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
        {activeGroup && activeFile ? (
          <ScrollableOverlay outerClassName="flex-1 min-h-0" disableHorizontal preventOverscroll data-diff-virtual-root>
            <div data-diff-virtual-content>
              {renderWideEntry(activeGroup, activeFile)}
            </div>
          </ScrollableOverlay>
        ) : reviewedEmptyState}
      </div>
    </div>
  );

  const repositoriesWithStaged = React.useMemo(() => {
    const staged = new Set<string>();
    for (const group of visibleGroups) {
      if (group.statsScope === 'staged') staged.add(group.repository);
    }
    return staged;
  }, [visibleGroups]);
  const inRepositories = Boolean(repositories);
  const isGroupHeaderHidden = React.useCallback((group: WorkingChangesGroup): boolean => (
    inRepositories && group.statsScope === 'working' && !repositoriesWithStaged.has(group.repository)
  ), [inRepositories, repositoriesWithStaged]);
  const isGroupCollapsed = React.useCallback((group: WorkingChangesGroup): boolean => (
    !isGroupHeaderHidden(group) && collapsedGroups.has(group.id)
  ), [collapsedGroups, isGroupHeaderHidden]);
  const narrowRows = React.useMemo(() => blocks.flatMap((block) => (collapsedRepositories.has(block.repository) ? [] : block.groups))
    .flatMap((group) => (isGroupCollapsed(group) ? [] : rowKeys.get(group.id) ?? NO_ROW_KEYS))
    .map((key) => ({ key })), [blocks, collapsedRepositories, isGroupCollapsed, rowKeys]);
  const [nextFocusedRow, setNextFocusedRow] = React.useState<string | null>(null);
  const keptRows = React.useMemo(() => (nextFocusedRow === null ? expandedKeys : new Set(expandedKeys).add(nextFocusedRow)), [expandedKeys, nextFocusedRow]);
  const focusedRowHandlers = useFocusAfterRemovedRow({ rows: narrowRows, isFile: isFileRow, scrollRef: narrowScrollerRef, onNextRow: setNextFocusedRow });

  const firstRowOf = new Map<string, number>();
  let rowCount = 0;
  for (const group of visibleGroups) {
    if (isGroupCollapsed(group) || collapsedRepositories.has(group.repository)) continue;
    firstRowOf.set(group.id, rowCount);
    rowCount += group.entries.length;
  }

  const narrowBody = (
    <div ref={narrowListRef} className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-busy={hasPendingIndexMutation || undefined}>
      <DelegatedTooltip containerRef={narrowListRef} sideOffset={6} />
      {reviewedEmptyState && !repositories ? reviewedEmptyState : <ScrollableOverlay
        ref={attachNarrowScroller}
        outerClassName="flex-1 min-h-0"
        className="pb-3"
        disableHorizontal
        preventOverscroll
        data-diff-virtual-root
      >
        <div data-diff-virtual-content {...focusedRowHandlers}>
        <div aria-hidden className="h-1" />
        {blocks.map((block) => (
          <React.Fragment key={block.repository}>
            {block.row ? <div className="px-2.5">{renderRepositoryRow(block.row, block !== blocks[0])}</div> : null}
            {collapsedRepositories.has(block.repository) ? null : block.groups.map((group) => {
              const isStaged = group.statsScope === 'staged';
              const reverting = group.reverting?.paths ?? NO_REVERTING_PATHS;
              const hideHeader = isGroupHeaderHidden(group);
              return (
                <div key={group.id} className="mb-1">
                  {hideHeader ? null : renderGroupHeader(group, Boolean(block.row))}
                  {isGroupCollapsed(group) ? null : (
                    <div className="flex flex-col">
                      <WindowedRows
                        rowKeys={rowKeys.get(group.id) ?? NO_ROW_KEYS}
                        keptKeys={keptRows}
                        initialRows={Math.max(0, INITIALLY_NEAR_ROWS - (firstRowOf.get(group.id) ?? 0))}
                        observeRow={observeRow}
                        gapClassName="[--windowed-row:2rem]"
                      >{(index) => {
                        const file = group.entries[index];
                        const entry = entryOf(group, file.path);
                        const entryKey = workingEntryKey(entry);
                        const isExpanded = expandedKeys.has(entryKey);
                        return (
                          <WorkingChangeRow
                            key={entryKey}
                            rowKey={entryKey}
                            groupId={group.id}
                            staged={isStaged}
                            file={fileEntryOf(group, file)}
                            directory={group.repository}
                            commentLabel={commentLabelOf(group, file.path)}
                            visible={isExpanded && visible}
                            layout={getLayoutForFile(fileEntryOf(group, file))}
                            wrapLines={diffWrapLines}
                            hideWhitespace={diffHideWhitespace}
                            isExpanded={isExpanded}
                            awaitsLineCounts={linesOwed.has(group.repository)}
                            isOpeningInEditor={openingEditor?.repository === group.repository && openingEditor.path === file.path}
                            contentRevision={contentRevisionOf(group.repository, file.path)}
                            isReviewed={isReviewed(entry)}
                            actionSymbol={group.actionSymbol}
                            actionLabel={group.getActionLabel(file.path)}
                            showRevert={group.showRevertActions !== false}
                            isReverting={reverting.has(file.path)}
                            registerSectionRef={registerRefIn(group.id)}
                            observeRow={observeRow}
                            initiallyNear={(firstRowOf.get(group.id) ?? 0) + index < INITIALLY_NEAR_ROWS}
                            actions={rowActions}
                            {...findPropsFor(entry)}
                          />
                        );
                      }}</WindowedRows>
                    </div>
                  )}
                </div>
              );
            })}
          </React.Fragment>
        ))}
        {repositories && reviewedEmptyState ? (
          <div className="px-6 py-6 text-center typography-meta text-muted-foreground">{t('diffView.reviewed.allReviewed')}</div>
        ) : null}
        {repositories ? <div className="px-2.5"><RepositoryListEnd listing={repositories} /></div> : null}
        {renderRevertAllButton()}
        </div>
      </ScrollableOverlay>}
      <div className="shrink-0 border-t border-edge-muted bg-background px-4">
        {commitSlot}
      </div>
    </div>
  );

  if (groups.every((group) => group.entries.length === 0)) {
    if (!repositories) {
      return <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-4 pb-4">{emptySlot}</div>;
    }
    return (
      <ScrollableOverlay outerClassName="flex-1 min-h-0" className="px-4 pb-4" disableHorizontal preventOverscroll>
        <div className="mx-auto w-full max-w-md pt-1">
          {blocks.map((block) => (block.row ? <React.Fragment key={block.repository}>{renderRepositoryRow(block.row, block !== blocks[0])}</React.Fragment> : null))}
          {emptySlot}
          <RepositoryListEnd listing={repositories} />
        </div>
      </ScrollableOverlay>
    );
  }

  return (
    <>
      {confirmDialog.dialog}
      <div ref={findRootRef} tabIndex={-1} {...FOCUS_REGION} data-find-surface="" className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <GitDiffFindBar find={diffFind} focusNonce={findFocusNonce} />
        {isWide ? wideBody : narrowBody}
      </div>
    </>
  );
};
