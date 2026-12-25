import React from 'react';
import { defaultRangeExtractor, observeElementRect, useVirtualizer, type Range } from '@tanstack/react-virtual';
import { shownRowsOf } from '@/lib/measure-shown-row';
import { Button, ButtonFeedback } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ScrollShadow, ScrollShadowBands } from '@/components/ui/ScrollShadow';
import { savedListScrollOffset, useListScrollMemory } from '@/hooks/useListScrollMemory';
import { OverlayScrollbar } from '@/components/ui/OverlayScrollbar';
import { Icon } from '@/components/icon/Icon';
import { ChangeRow } from './ChangeRow';
import { ChangesGroupHeader } from './ChangesGroupHeader';
import { ROW_ACTION_CLASS } from './rowAction';
import { ChangesTreeDirectoryRow, ChangesTreeFileRow } from './ChangesTreeRows';
import { ProgressiveRows } from './ProgressiveRows';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { DelegatedTooltip } from '@/components/ui/row-tooltip';
import {
  TREE_INDENT_PX,
  buildChangesTree,
  flattenChangesTree,
  type ChangesTreeDirectoryNode,
  type FlattenedTreeRow,
} from './changesTree';
import type { GitStatus } from '@/lib/api/types';
import { useDeviceInfo } from '@/lib/device';
import { longPressHandlers } from '@/lib/longPress';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { phoneChangesViewMode } from '@/stores/ui/changesViewMode';
import { useI18n } from '@/lib/i18n';
import { revertFileQuestion } from './workingChangeGroups';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';

export interface ChangesGroupConfig {
  id: string;
  title: string;
  entries: GitStatus['files'];
  statsScope: 'staged' | 'working';
  actionSymbol: '+' | '-';
  actionAllLabel: string;
  getActionLabel: (path: string) => string;
  onActionFile: (path: string) => void;
  onActionAll: (paths: string[]) => void;
  onViewDiff: (path: string) => void;
  onRevertFile: (path: string) => void;
  showRevertActions?: boolean;
  accent?: boolean;
  repository?: string;
  reverting?: { paths: ReadonlySet<string>; everything: boolean };
  diffStats?: GitStatus['diffStats'];
  repositoryName?: string;
  review?: { isReviewed: (path: string) => boolean; onToggle: (path: string) => void };
}

export type ChangesPanelExtraRow = { key: string; node: React.ReactNode };

interface ChangesPanelProps {
  groups: ChangesGroupConfig[];
  hiddenGroups?: ReadonlySet<string>;
  rowsBefore?: ReadonlyMap<string, readonly ChangesPanelExtraRow[]>;
  rowsAfter?: readonly ChangesPanelExtraRow[];
  revertIn?: { directory: string; label: string } | null;
  diffStats: GitStatus['diffStats'];
  revertingPaths: ReadonlySet<string>;
  isRevertingAll?: boolean;
  headerBackgroundClassName?: string;
  scrollSurface?: string;
  onVisiblePathsChange?: (paths: string[]) => void;
  onRevertAll?: (paths: string[]) => Promise<void> | void;
  onRevertDirectory?: (paths: string[], group: ChangesGroupConfig) => Promise<void> | void;
  memoryKey?: string | null;
  memoryReady?: boolean;
  selectedKey?: string | null;
  alwaysTree?: boolean;
  nestedInRepositories?: boolean;
}

const CHANGE_LIST_VIRTUALIZE_THRESHOLD = 100;
const PHONE_CHANGE_LIST_VIRTUALIZE_THRESHOLD = 1000;
const CHANGE_ROW_ESTIMATE_PX = 34;
const VISIBLE_PREFETCH_LIMIT = 30;

const ROW_PADDING_CLASSNAME = 'ps-0 pe-2';

type PanelRow =
  | { type: 'header'; key: string; groupIndex: number; first: boolean }
  | { type: 'extra'; key: string; node: React.ReactNode }
  | { type: 'file'; key: string; groupIndex: number; file: GitStatus['files'][number]; depth: number }
  | { type: 'directory'; key: string; groupIndex: number; directory: ChangesTreeDirectoryNode; label: string; depth: number }
  | { type: 'revert-all'; key: string };

type PendingDirectoryRevert = {
  group: ChangesGroupConfig;
  path: string;
  paths: string[];
  count: number;
};

const shownRows = shownRowsOf(CHANGE_ROW_ESTIMATE_PX);
const seenRowHeights = new Map<string, number>();

const directoryKey = (groupId: string, path: string): string => `${groupId} ${path}`;

export const ChangesPanel: React.FC<ChangesPanelProps> = ({
  groups,
  hiddenGroups,
  rowsBefore,
  rowsAfter,
  revertIn,
  diffStats,
  revertingPaths,
  isRevertingAll = false,
  headerBackgroundClassName = 'bg-sidebar',
  scrollSurface,
  onVisiblePathsChange,
  onRevertAll,
  onRevertDirectory,
  memoryKey,
  memoryReady,
  selectedKey = null,
  alwaysTree = false,
  nestedInRepositories = false,
}) => {
  const { t } = useI18n();
  const { isMobile } = useDeviceInfo();
  const scrollRef = React.useRef<HTMLElement | null>(null);
  const memoryBind = useListScrollMemory(memoryKey, { ready: memoryReady });
  const attachScroller = React.useCallback((node: HTMLElement | null) => {
    scrollRef.current = node;
    memoryBind(node);
  }, [memoryBind]);
  const phoneViewMode = useUIStore(phoneChangesViewMode);
  const isTreeView = alwaysTree || phoneViewMode === 'tree';

  const visibleGroups = React.useMemo(() => groups.filter((group) => group.entries.length > 0), [groups]);

  const [collapsedGroups, setCollapsedGroups] = React.useState<Set<string>>(new Set());
  const [collapsedDirectories, setCollapsedDirectories] = React.useState<Set<string>>(new Set());
  const [revealedKey, setRevealedKey] = React.useState<string | null>(null);
  if (selectedKey !== revealedKey) {
    setRevealedKey(selectedKey);
    const selectedGroup = selectedKey ? groups.find((group) => selectedKey.startsWith(`${group.id}:`)) : undefined;
    if (selectedKey && selectedGroup) {
      const groupId = selectedGroup.id;
      const path = selectedKey.slice(groupId.length + 1);
      if (collapsedGroups.has(groupId)) {
        setCollapsedGroups((previous) => {
          const next = new Set(previous);
          next.delete(groupId);
          return next;
        });
      }
      const hiding = [...collapsedDirectories].filter((key) => key.startsWith(`${groupId} `) && path.startsWith(`${key.slice(groupId.length + 1)}/`));
      if (hiding.length > 0) {
        setCollapsedDirectories((previous) => {
          const next = new Set(previous);
          hiding.forEach((key) => next.delete(key));
          return next;
        });
      }
    }
  }
  const [revertAllOpen, setRevertAllOpen] = React.useState(false);
  const [pendingDirectoryRevert, setPendingDirectoryRevert] = React.useState<PendingDirectoryRevert | null>(null);
  const revertFileConfirm = useConfirmDialog();
  const { confirm: confirmRevertFile } = revertFileConfirm;
  const requestRevertFile = React.useCallback(async (group: ChangesGroupConfig, path: string) => {
    const confirmed = await confirmRevertFile({
      title: t('gitView.changes.revertFileDialogTitle'),
      message: revertFileQuestion(group, path, t),
      action: t('gitView.changes.revertFileConfirm'),
      destructive: true,
    });
    if (confirmed) group.onRevertFile(path);
  }, [confirmRevertFile, t]);

  const revertGroups = React.useMemo(() => (
    revertIn === undefined ? visibleGroups : visibleGroups.filter((group) => group.repository === revertIn?.directory)
  ), [revertIn, visibleGroups]);

  const trees = React.useMemo(
    () => visibleGroups.map((group) => buildChangesTree(group.entries)),
    [visibleGroups]
  );

  const repositoriesWithStaged = React.useMemo(() => {
    if (!nestedInRepositories) return null;
    const staged = new Set<string>();
    for (const group of visibleGroups) {
      if (group.statsScope === 'staged' && group.repository) {
        staged.add(group.repository);
      }
    }
    return staged;
  }, [nestedInRepositories, visibleGroups]);

  const rows = React.useMemo<PanelRow[]>(() => {
    const result: PanelRow[] = [];
    const depthOffset = nestedInRepositories ? 1 : 0;

    const pushExtra = (extra: ChangesPanelExtraRow) => result.push({ type: 'extra', key: `extra:${extra.key}`, node: extra.node });

    visibleGroups.forEach((group, groupIndex) => {
      rowsBefore?.get(group.id)?.forEach(pushExtra);
      if (hiddenGroups?.has(group.id)) return;
      const hideHeader = Boolean(
        nestedInRepositories
        && group.statsScope === 'working'
        && group.repository
        && !repositoriesWithStaged?.has(group.repository)
      );
      if (!hideHeader) {
        result.push({ type: 'header', key: `header:${group.id}`, groupIndex, first: result.length === 0 || result[result.length - 1]?.type === 'extra' });
        if (collapsedGroups.has(group.id)) {
          return;
        }
      }

      if (isTreeView) {
        const treeRows = flattenChangesTree(
          trees[groupIndex],
          (path) => !collapsedDirectories.has(directoryKey(group.id, path)),
        );
        treeRows.forEach((row: FlattenedTreeRow) => {
          if (row.kind === 'file') {
            result.push({
              type: 'file',
              key: `${group.id}:${row.key}`,
              groupIndex,
              file: row.file,
              depth: row.depth + depthOffset,
            });
          } else {
            result.push({
              type: 'directory',
              key: `${group.id}:${row.key}`,
              groupIndex,
              directory: row.directory,
              label: row.label,
              depth: row.depth + depthOffset,
            });
          }
        });
        return;
      }

      group.entries.forEach((file) => {
        result.push({
          type: 'file',
          key: `${group.id}:file:${file.path}`,
          groupIndex,
          file,
          depth: depthOffset,
        });
      });
    });

    rowsAfter?.forEach(pushExtra);
    if (onRevertAll && revertGroups.length > 0) {
      result.push({ type: 'revert-all', key: 'revert-all' });
    }

    return result;
  }, [collapsedDirectories, collapsedGroups, hiddenGroups, isTreeView, nestedInRepositories, onRevertAll, repositoriesWithStaged, revertGroups, rowsAfter, rowsBefore, trees, visibleGroups]);

  const rowCount = rows.length;
  const shouldVirtualize = rowCount >= (isMobile ? PHONE_CHANGE_LIST_VIRTUALIZE_THRESHOLD : CHANGE_LIST_VIRTUALIZE_THRESHOLD);
  const heightKeyOf = (index: number): string => `${alwaysTree ? 'tree' : 'list'}:${rows[index]?.type}`;
  const [focusedRowKey, setFocusedRowKey] = React.useState<string | null>(null);
  const focusedRowIndex = React.useMemo(
    () => (shouldVirtualize && focusedRowKey !== null ? rows.findIndex((row) => row.key === focusedRowKey) : -1),
    [focusedRowKey, rows, shouldVirtualize],
  );
  const extractRange = React.useCallback((range: Range) => {
    const indexes = defaultRangeExtractor(range);
    if (focusedRowIndex < 0 || indexes.includes(focusedRowIndex)) return indexes;
    return [...indexes, focusedRowIndex].sort((a, b) => a - b);
  }, [focusedRowIndex]);
  const rowVirtualizer = useVirtualizer<HTMLElement, HTMLDivElement>({
    count: rowCount,
    enabled: shouldVirtualize,
    getScrollElement: () => scrollRef.current,
    initialOffset: () => scrollRef.current?.scrollTop ?? savedListScrollOffset(memoryReady === false ? null : memoryKey),
    initialRect: { width: 0, height: globalThis.innerHeight || 1200 },
    observeElementRect: (list, report) => observeElementRect(list, (rect) => {
      if (rect.height > 0) report(rect);
    }),
    estimateSize: (index) => seenRowHeights.get(heightKeyOf(index)) ?? CHANGE_ROW_ESTIMATE_PX,
    measureElement: (row, entry, list) => {
      // The resize observer still reports every row it starts to observe before that frame paints.
      const known = entry ? undefined : list.itemSizeCache.get(list.options.getItemKey(list.indexFromElement(row)));
      if (known) return known;
      const height = shownRows.measureElement(row, entry, list);
      if (row.isConnected && row.getClientRects().length > 0) seenRowHeights.set(heightKeyOf(list.indexFromElement(row)), height);
      return height;
    },
    rangeExtractor: extractRange,
    overscan: 12,
    getItemKey: (index) => rows[index]?.key ?? index,
  });
  const virtualRows = rowVirtualizer.getVirtualItems();
  const [virtualTreeWidth, setVirtualTreeWidth] = React.useState(0);
  const measureRowElement = rowVirtualizer.measureElement;
  const measureVirtualRow = React.useCallback((node: HTMLDivElement | null) => {
    measureRowElement(node);
    if (!node || !alwaysTree) return;
    const width = node.scrollWidth;
    setVirtualTreeWidth((previous) => (width > previous ? width : previous));
  }, [alwaysTree, measureRowElement]);
  const visibleStartIndex = React.useMemo(() => {
    if (!shouldVirtualize) return 0;
    const scrollTop = rowVirtualizer.scrollOffset ?? 0;
    const firstVisible = virtualRows.find((item) => item.end > scrollTop);
    return firstVisible?.index ?? 0;
  }, [rowVirtualizer, shouldVirtualize, virtualRows]);

  React.useEffect(() => {
    if (!onVisiblePathsChange) {
      return;
    }

    const collectFromRow = (row: PanelRow | undefined): string | null =>
      row && row.type === 'file' ? row.file.path : null;

    if (rowCount === 0) {
      onVisiblePathsChange([]);
      return;
    }

    if (!shouldVirtualize) {
      const paths: string[] = [];
      for (const row of rows) {
        if (row.type === 'file') {
          paths.push(row.file.path);
          if (paths.length >= VISIBLE_PREFETCH_LIMIT) break;
        }
      }
      onVisiblePathsChange(paths);
      return;
    }

    onVisiblePathsChange(
      rows
        .slice(
          visibleStartIndex,
          visibleStartIndex + Math.ceil((scrollRef.current?.clientHeight ?? 0) / CHANGE_ROW_ESTIMATE_PX) + VISIBLE_PREFETCH_LIMIT
        )
        .map((row) => collectFromRow(row))
        .filter((value): value is string => Boolean(value))
        .slice(0, VISIBLE_PREFETCH_LIMIT)
    );
  }, [onVisiblePathsChange, rowCount, rows, shouldVirtualize, visibleStartIndex]);

  const toggleGroupCollapsed = React.useCallback((groupId: string) => {
    setCollapsedGroups((previous) => {
      const next = new Set(previous);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }
      return next;
    });
  }, []);

  const toggleDirectoryExpanded = React.useCallback((groupId: string, path: string) => {
    setCollapsedDirectories((previous) => {
      const next = new Set(previous);
      const key = directoryKey(groupId, path);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  const allChangePaths = React.useMemo(() => {
    const seen = new Set<string>();
    revertGroups.forEach((group) => group.entries.forEach((entry) => seen.add(entry.path)));
    return Array.from(seen);
  }, [revertGroups]);
  const revertAllCount = allChangePaths.length;
  const revertingOf = React.useCallback((group: ChangesGroupConfig) => (
    group.reverting ?? { paths: revertingPaths, everything: isRevertingAll }
  ), [isRevertingAll, revertingPaths]);
  const isPendingDirectoryReverting = pendingDirectoryRevert
    ? revertingOf(pendingDirectoryRevert.group).everything
      || pendingDirectoryRevert.paths.some((path) => revertingOf(pendingDirectoryRevert.group).paths.has(path))
    : false;

  const handleConfirmRevertAll = React.useCallback(async () => {
    if (!onRevertAll || isRevertingAll || allChangePaths.length === 0) {
      return;
    }
    await onRevertAll(allChangePaths);
    setRevertAllOpen(false);
  }, [allChangePaths, isRevertingAll, onRevertAll]);

  const handleConfirmRevertDirectory = React.useCallback(async () => {
    if (!onRevertDirectory || !pendingDirectoryRevert || isPendingDirectoryReverting) {
      return;
    }
    await onRevertDirectory(pendingDirectoryRevert.paths, pendingDirectoryRevert.group);
    setPendingDirectoryRevert(null);
  }, [isPendingDirectoryReverting, onRevertDirectory, pendingDirectoryRevert]);

  const renderHeader = React.useCallback(
    (group: ChangesGroupConfig, isFirst: boolean) => (
      <ChangesGroupHeader
        title={group.title}
        count={group.entries.length}
        actionSymbol={group.actionSymbol}
        actionAllLabel={group.actionAllLabel}
        collapsed={collapsedGroups.has(group.id)}
        isFirst={isFirst}
        alwaysTree={alwaysTree}
        nestedInRepositories={nestedInRepositories}
        headerBackgroundClassName={headerBackgroundClassName}
        rowPaddingClassName={ROW_PADDING_CLASSNAME}
        onActionAll={() => group.onActionAll(group.entries.map((entry) => entry.path))}
        onToggleCollapsed={() => toggleGroupCollapsed(group.id)}
      />
    ),
    [alwaysTree, collapsedGroups, headerBackgroundClassName, nestedInRepositories, toggleGroupCollapsed]
  );

  const renderDirectory = React.useCallback(
    (group: ChangesGroupConfig, directory: ChangesTreeDirectoryNode, label: string, depth: number) => {
      const isExpanded = !collapsedDirectories.has(directoryKey(group.id, directory.path));
      const directoryPaths = directory.files.map((file) => file.path);
      const reverting = revertingOf(group);
      const isDirectoryReverting = reverting.everything || directoryPaths.some((path) => reverting.paths.has(path));
      if (alwaysTree) {
        const canRevert = group.showRevertActions !== false && Boolean(onRevertDirectory);
        return (
          <ChangesTreeDirectoryRow
            path={directory.path}
            label={label}
            depth={depth}
            fileCount={directory.files.length}
            expanded={isExpanded}
            onToggle={() => toggleDirectoryExpanded(group.id, directory.path)}
            actions={{
              stageLabel: t(group.actionSymbol === '+' ? 'gitView.changes.stageDirectoryAria' : 'gitView.changes.unstageDirectoryAria', { path: directory.path }),
              stageTooltip: t(group.actionSymbol === '+' ? 'contextTooltips.git.stageFolder' : 'contextTooltips.git.unstageFolder'),
              stageIcon: group.actionSymbol === '+' ? 'add' : 'subtract',
              onStage: () => group.onActionAll(directoryPaths),
              revert: canRevert ? {
                label: t('gitView.changes.revertDirectoryAria', { path: directory.path }),
                tooltip: t('gitView.changes.revertDirectoryTooltip'),
                onRevert: () => setPendingDirectoryRevert({ group, path: directory.path, paths: directoryPaths, count: directoryPaths.length }),
                reverting: isDirectoryReverting,
              } : null,
            }}
          />
        );
      }
      return (
        <div
          className={cn(
            'group flex items-center gap-2 text-muted-foreground hover:text-foreground',
            isMobile ? 'min-h-11 select-none' : 'py-1.5',
            ROW_PADDING_CLASSNAME,
          )}
          style={{ paddingInlineStart: `${depth * TREE_INDENT_PX}px` }}
          {...(isMobile && group.showRevertActions !== false && onRevertDirectory && !isDirectoryReverting
            ? longPressHandlers(() => setPendingDirectoryRevert({ group, path: directory.path, paths: directoryPaths, count: directoryPaths.length }))
            : null)}
        >
          <button
            type="button"
            onClick={() => toggleDirectoryExpanded(group.id, directory.path)}
            aria-expanded={isExpanded}
            className="oc-control-focus flex min-w-0 flex-1 items-center gap-1.5 rounded-sm text-start outline-none"
            aria-label={
              isExpanded
                ? t('gitView.changes.collapseDirectoryAria', { path: directory.path })
                : t('gitView.changes.expandDirectoryAria', { path: directory.path })
            }
          >
            <span className="flex w-4 shrink-0 items-center justify-center">
              <Icon name="arrow-right-s" className={cn('size-3.5 transition-transform', isExpanded && 'rotate-90 rtl:-rotate-90')} />
            </span>
            <span className="min-w-0 truncate typography-ui-label" title={directory.path}>
              {label}
            </span>
            {isExpanded ? null : (
              <span className="shrink-0 typography-micro tabular-nums text-muted-foreground">{directory.files.length}</span>
            )}
          </button>
          <span
            className={cn(
              'flex shrink-0 items-center gap-2 transition-opacity',
              !isDirectoryReverting && 'md:opacity-0 md:group-hover:opacity-100 md:group-has-[:focus-visible]:opacity-100'
            )}
          >
            {group.showRevertActions !== false && onRevertDirectory ? (
              <button
                type="button"
                onClick={() => setPendingDirectoryRevert({ group, path: directory.path, paths: directoryPaths, count: directoryPaths.length })}
                disabled={isDirectoryReverting}
                aria-busy={isDirectoryReverting}
                className={isMobile ? 'sr-only' : cn(ROW_ACTION_CLASS, 'size-5')}
                aria-label={t('gitView.changes.revertDirectoryAria', { path: directory.path })}
                data-row-tooltip={t('gitView.changes.revertDirectoryTooltip')}
              >
                {isDirectoryReverting ? (
                  <Icon name="loader-4" className="size-3.5 animate-spin" />
                ) : (
                  <Icon name="arrow-go-back" className="size-3.5" />
                )}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => group.onActionAll(directory.files.map((file) => file.path))}
              className={cn(ROW_ACTION_CLASS, 'size-5 typography-micro font-semibold')}
              aria-label={t(
                group.actionSymbol === '+' ? 'gitView.changes.stageDirectoryAria' : 'gitView.changes.unstageDirectoryAria',
                { path: directory.path }
              )}
              data-row-tooltip={t(group.actionSymbol === '+' ? 'contextTooltips.git.stageFolder' : 'contextTooltips.git.unstageFolder')}
            >
              {group.actionSymbol}
            </button>
          </span>
        </div>
      );
    },
    [alwaysTree, collapsedDirectories, isMobile, onRevertDirectory, revertingOf, t, toggleDirectoryExpanded]
  );

  const renderRow = React.useCallback(
    (row: PanelRow) => {
      if (row.type === 'extra') {
        return <div className={cn(ROW_PADDING_CLASSNAME, alwaysTree && 'sticky start-0 w-[100cqw]')}>{row.node}</div>;
      }
      if (row.type === 'revert-all') {
        return (
          <div className={cn('flex justify-end py-2', ROW_PADDING_CLASSNAME, alwaysTree && 'sticky start-0 w-[100cqw]')}>
            <ButtonTooltip sideOffset={8} label={t('contextTooltips.git.discardAll')}>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => setRevertAllOpen(true)}
                disabled={isRevertingAll}
                aria-busy={isRevertingAll}
                className="max-w-full"
              >
                <Icon name={isRevertingAll ? 'loader-4' : 'arrow-go-back'} className={cn('size-3.5 shrink-0', isRevertingAll && 'animate-spin')} />
                <span className="min-w-0 truncate">
                  {revertIn ? t('gitView.repositories.revertAllIn', { name: revertIn.label }) : t('gitView.changes.revertAll')}
                </span>
              </Button>
            </ButtonTooltip>
          </div>
        );
      }

      const group = visibleGroups[row.groupIndex];
      if (!group) return null;

      if (row.type === 'header') {
        return renderHeader(group, row.first);
      }

      if (row.type === 'directory') {
        return renderDirectory(group, row.directory, row.label, row.depth);
      }

      const file = row.file;
      const reverting = revertingOf(group);
      const isReverting = reverting.paths.has(file.path) || reverting.everything;
      const review = group.review
        ? { reviewed: group.review.isReviewed(file.path), onToggle: () => group.review?.onToggle(file.path) }
        : undefined;
      if (alwaysTree) {
        return (
          <ChangesTreeFileRow
            file={file}
            depth={row.depth}
            isSelected={selectedKey === `${group.id}:${file.path}`}
            onView={() => group.onViewDiff(file.path)}
            actions={{
              stageLabel: group.getActionLabel(file.path),
              stageTooltip: t(group.actionSymbol === '+' ? 'contextTooltips.git.stageFile' : 'contextTooltips.git.unstageFile'),
              stageIcon: group.actionSymbol === '+' ? 'add' : 'subtract',
              onStage: () => group.onActionFile(file.path),
              revert: group.showRevertActions !== false ? {
                label: t('gitView.changes.revertFileAria', { path: file.path }),
                tooltip: t('gitView.changes.revertFileTooltip'),
                onRevert: () => void requestRevertFile(group, file.path),
                reverting: isReverting,
              } : null,
              review,
            }}
          />
        );
      }
      return (
        <ChangeRow
          file={file}
          actionLabel={group.getActionLabel(file.path)}
          actionSymbol={group.actionSymbol}
          onAction={() => group.onActionFile(file.path)}
          stats={(group.diffStats ?? diffStats)?.[group.statsScope]?.[file.path]}
          onViewDiff={() => group.onViewDiff(file.path)}
          onRevert={() => void requestRevertFile(group, file.path)}
          isReverting={isReverting}
          rowPaddingClassName={ROW_PADDING_CLASSNAME}
          indentPx={row.depth * TREE_INDENT_PX}
          actionAtStart={!isTreeView}
          nameOnly={isTreeView}
          showRevert={group.showRevertActions !== false}
          isSelected={selectedKey === `${group.id}:${file.path}`}
          review={review}
        />
      );
    },
    [alwaysTree, diffStats, isRevertingAll, isTreeView, renderDirectory, renderHeader, requestRevertFile, revertIn, revertingOf, selectedKey, t, visibleGroups]
  );

  const renderIndentGuides = (row: PanelRow) => {
    if (alwaysTree || (row.type !== 'file' && row.type !== 'directory')) return null;
    return Array.from({ length: row.depth }, (_, level) => (
      <span
        key={level}
        aria-hidden
        className="pointer-events-none absolute inset-y-0 w-px bg-edge"
        style={{ insetInlineStart: `${level * TREE_INDENT_PX + 8}px` }}
      />
    ));
  };

  const selectedRowIndex = selectedKey
    ? rows.findIndex((row) => row.type === 'file' && `${visibleGroups[row.groupIndex]?.id}:${row.file.path}` === selectedKey)
    : -1;
  const firstRowsNeeded = Math.max(
    selectedRowIndex + 1,
    Math.ceil((savedListScrollOffset(memoryReady === false ? null : memoryKey) + (globalThis.innerHeight || 1200)) / 20) + 10,
  );

  const showDivider = React.useCallback(
    (index: number): boolean => {
      if (isTreeView || isMobile) return false;
      const row = rows[index];
      const previous = rows[index - 1];
      if (!row || !previous) return false;
      if (row.type !== 'file' && row.type !== 'directory') return false;
      if (previous.type !== 'file' && previous.type !== 'directory') return false;
      return previous.groupIndex === row.groupIndex;
    },
    [isMobile, isTreeView, rows]
  );

  return (
    <>
      <div className="relative flex h-full min-h-0 w-full flex-col overflow-hidden">
        <ScrollShadow
          ref={attachScroller}
          surface={scrollSurface}
          className={cn(
            'overlay-scrollbar-target overlay-scrollbar-container min-h-0 w-full flex-1 overflow-y-auto',
            alwaysTree ? '@container overflow-x-auto' : 'overflow-x-hidden',
          )}
        >
          {shouldVirtualize ? (
            <div
              role="list"
              aria-label={t('gitView.changes.changedFilesAria')}
              onFocus={(event) => {
                const index = event.target instanceof Element ? event.target.closest('[data-index]')?.getAttribute('data-index') : null;
                setFocusedRowKey(index == null ? null : rows[Number(index)]?.key ?? null);
              }}
              onBlur={() => setFocusedRowKey(null)}
              style={{ height: rowVirtualizer.getTotalSize(), position: 'relative', width: alwaysTree ? `max(100%, ${virtualTreeWidth}px)` : undefined }}
            >
              {virtualRows.map((item) => {
                const row = rows[item.index];
                if (!row) return null;
                return (
                  <div
                    key={row.key}
                    data-index={item.index}
                    ref={measureVirtualRow}
                    style={{
                      position: 'absolute',
                      top: item.start,
                      insetInlineStart: 0,
                      width: '100%',
                    }}
                    className={cn(
                      showDivider(item.index) &&
                        'before:pointer-events-none before:absolute before:inset-s-0 before:inset-e-2 before:top-0 before:border-t before:border-edge'
                    )}
                  >
                    {renderIndentGuides(row)}
                    {renderRow(row)}
                  </div>
                );
              })}
            </div>
          ) : (
            <div role="list" aria-label={t('gitView.changes.changedFilesAria')} className={alwaysTree ? 'w-max min-w-full' : undefined}>
              <ProgressiveRows minimum={alwaysTree ? firstRowsNeeded : Number.POSITIVE_INFINITY}>{(limit) => rows.slice(0, limit).map((row, index) => (
                <div
                  key={row.key}
                  className={cn(
                    'relative',
                    showDivider(index) &&
                      'before:pointer-events-none before:absolute before:inset-s-0 before:inset-e-2 before:top-0 before:border-t before:border-edge'
                  )}
                >
                  {renderIndentGuides(row)}
                  {renderRow(row)}
                </div>
              ))}</ProgressiveRows>
            </div>
          )}
        </ScrollShadow>
        {scrollSurface ? <ScrollShadowBands surface={scrollSurface} /> : null}
        <OverlayScrollbar containerRef={scrollRef} disableHorizontal={!alwaysTree} />
        <DelegatedTooltip containerRef={scrollRef} sideOffset={8} />
      </div>

      {revertFileConfirm.dialog}

      <Dialog
        open={revertAllOpen}
        onOpenChange={(open) => {
          if (!isRevertingAll && !open) setRevertAllOpen(false);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('gitView.changes.revertAllDialogTitle')}</DialogTitle>
            <DialogDescription>
              {revertIn
                ? t(revertAllCount === 1 ? 'gitView.repositories.revertAllInDescriptionSingle' : 'gitView.repositories.revertAllInDescriptionPlural', { count: revertAllCount, name: revertIn.label })
                : revertAllCount === 1
                  ? t('gitView.changes.revertAllDescriptionSingle', { count: revertAllCount })
                  : t('gitView.changes.revertAllDescriptionPlural', { count: revertAllCount })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setRevertAllOpen(false)} disabled={isRevertingAll}>
              {t('gitView.common.cancel')}
            </Button>
            <Button
              variant="destructive-confirm"
              size="sm"
              onClick={() => void handleConfirmRevertAll()}
              disabled={isRevertingAll}
              aria-busy={isRevertingAll}
            >
              <ButtonFeedback state={isRevertingAll ? 'pending' : null}>{t('gitView.changes.revertAll')}</ButtonFeedback>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!pendingDirectoryRevert}
        onOpenChange={(open) => {
          if (!isPendingDirectoryReverting && !open) setPendingDirectoryRevert(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('gitView.changes.revertDirectoryDialogTitle')}</DialogTitle>
            <DialogDescription>
              {pendingDirectoryRevert
                ? pendingDirectoryRevert.count === 1
                  ? t('gitView.changes.revertDirectoryDescriptionSingle', { count: pendingDirectoryRevert.count, path: pendingDirectoryRevert.path })
                  : t('gitView.changes.revertDirectoryDescriptionPlural', { count: pendingDirectoryRevert.count, path: pendingDirectoryRevert.path })
                : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setPendingDirectoryRevert(null)} disabled={isPendingDirectoryReverting}>
              {t('gitView.common.cancel')}
            </Button>
            <Button
              variant="destructive-confirm"
              size="sm"
              onClick={() => void handleConfirmRevertDirectory()}
              disabled={isPendingDirectoryReverting || !pendingDirectoryRevert}
              aria-busy={isPendingDirectoryReverting}
            >
              <ButtonFeedback state={isPendingDirectoryReverting ? 'pending' : null}>{t('gitView.changes.revertDirectory')}</ButtonFeedback>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
