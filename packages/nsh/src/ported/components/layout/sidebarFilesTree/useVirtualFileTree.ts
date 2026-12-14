import React from "react";
import type { Bounds, ScrollEvent, ScrollRef, ViewRef } from "nsh";

import { buildFileTreeRows, withPinnedRowIndexes } from "@/components/layout/fileTreeRows";
import type { FileNode } from "@/components/layout/sidebarFilesTree/fileNode";

const FILE_TREE_ROW_ESTIMATE_PX = 28;
const FILE_TREE_OVERSCAN = 12;

/** A drawn row, as `@tanstack/react-virtual`'s `VirtualItem`: `start` and `end` in the scroll content, the list's offset included. */
export type VirtualFileTreeItem = {
  key: string | number;
  index: number;
  start: number;
  end: number;
  size: number;
  lane: number;
};

/** The scroll view's offset and height. */
export type FileTreeViewport = { offset: number; size: number };

/**
 * What the toggle hook reads from the tree list: React queries the list's DOM for the rows it
 * has mounted (`[data-tree-disclosure-path]`); NSH asks the virtualizer for the rows it draws.
 */
export type FileTreeListHandle = {
  readonly view: ViewRef | null;
  /** The drawn rows' disclosure paths in order: a node's path, an error row's folder with a trailing slash. */
  mountedRowPaths(): string[];
};

// The virtualizer's arithmetic, as @tanstack/react-virtual 3 computes it for one lane without
// padding or gaps. Exported for the tests.

export const measureFileTreeRows = (
  count: number,
  keyAt: (index: number) => string | number,
  sizeAt: (index: number, key: string | number) => number,
  scrollMargin: number,
): VirtualFileTreeItem[] => {
  const items: VirtualFileTreeItem[] = [];
  let start = scrollMargin;
  for (let index = 0; index < count; index += 1) {
    const key = keyAt(index);
    const size = sizeAt(index, key);
    items.push({ key, index, start, size, end: start + size, lane: 0 });
    start += size;
  }
  return items;
};

const findNearestStart = (items: readonly VirtualFileTreeItem[], value: number): number => {
  let low = 0;
  let high = items.length - 1;
  while (low <= high) {
    const middle = ((low + high) / 2) | 0;
    const current = items[middle]!.start;
    if (current < value) low = middle + 1;
    else if (current > value) high = middle - 1;
    else return middle;
  }
  return low > 0 ? low - 1 : 0;
};

/** The rows the viewport touches, or null with no rows or no height, as the virtualizer's range. */
export const fileTreeVisibleRange = (
  items: readonly VirtualFileTreeItem[],
  viewport: FileTreeViewport,
): { startIndex: number; endIndex: number } | null => {
  if (items.length === 0 || viewport.size <= 0) return null;
  const last = items.length - 1;
  // An offset left from a longer list (after collapsing near the bottom) is clamped to the
  // content first, as the virtualizer does, so the rows the scroller now shows are in range.
  const offset = Math.max(0, Math.min(viewport.offset, items[last]!.end - viewport.size));
  const startIndex = findNearestStart(items, offset);
  let endIndex = startIndex;
  while (endIndex < last && items[endIndex]!.end < offset + viewport.size) endIndex += 1;
  return { startIndex, endIndex };
};

/** `defaultRangeExtractor`: the range with `overscan` rows on each side. */
export const fileTreeRangeIndexes = (range: { startIndex: number; endIndex: number }, overscan: number, count: number): number[] => {
  const start = Math.max(range.startIndex - overscan, 0);
  const end = Math.min(range.endIndex + overscan, count - 1);
  const indexes: number[] = [];
  for (let index = start; index <= end; index += 1) indexes.push(index);
  return indexes;
};

export const fileTreeTotalSize = (items: readonly VirtualFileTreeItem[], scrollMargin: number): number =>
  Math.max((items.length > 0 ? items[items.length - 1]!.end : 0) - scrollMargin, 0);

/**
 * The scroll offset that shows row `index`, as the virtualizer's `scrollToIndex`: `center` puts
 * it in the middle, `auto` moves only enough to show a clipped row and gives null for a row in
 * full view. Clamped to the content.
 */
export const fileTreeScrollOffsetForIndex = (
  items: readonly VirtualFileTreeItem[],
  index: number,
  align: "auto" | "center",
  viewport: FileTreeViewport,
  scrollMargin: number,
): number | null => {
  const item = items[Math.max(0, Math.min(index, items.length - 1))];
  if (!item) return null;
  let resolved: "start" | "end" | "center" = "center";
  if (align === "auto") {
    if (item.end >= viewport.offset + viewport.size) resolved = "end";
    else if (item.start <= viewport.offset) resolved = "start";
    else return null;
  }
  let offset = resolved === "end" ? item.end : item.start;
  if (resolved === "center") offset += (item.size - viewport.size) / 2;
  else if (resolved === "end") offset -= viewport.size;
  const maxOffset = fileTreeTotalSize(items, scrollMargin) + scrollMargin - viewport.size;
  return Math.max(Math.min(maxOffset, offset), 0);
};

/** React centres a revealed row the list has not drawn or that lies wholly outside the viewport, and moves only as needed otherwise. */
export const fileTreeRevealAlign = (
  item: VirtualFileTreeItem | undefined,
  drawn: boolean,
  viewport: FileTreeViewport,
): "auto" | "center" => {
  if (!item || !drawn) return "center";
  const top = item.start - viewport.offset;
  const bottom = item.end - viewport.offset;
  return bottom <= 0 || top >= viewport.size ? "center" : "auto";
};

const sameRange = (a: { startIndex: number; endIndex: number } | null, b: { startIndex: number; endIndex: number } | null) =>
  a === b || (a !== null && b !== null && a.startIndex === b.startIndex && a.endIndex === b.endIndex);

/**
 * The sidebar file tree's rows, drawn in a window of the scroll view, as React's
 * `@tanstack/react-virtual` virtualizer draws them. NSH has no DOM scroll element to observe:
 * the tree's `Scroll` takes `setTreeScrollElement` as its `ref`, `onTreeScroll` as its
 * `onScroll` and `onTreeViewportLayout` as its `onLayout`; the list view takes `attachTreeList`
 * as its `ref` and `onTreeListLayout` as its `onLayout`; each drawn row takes
 * `onLayout={(e) => measureRow(item.index, e.bounds)}` and is placed at
 * `item.start - treeListOffset`, as React's `translateY`. Rows wider than the list set
 * `treeWidth` (React's `--oc-file-tree-width`).
 */
export const useVirtualFileTree = ({
  root,
  childrenByDir,
  expandedPathSet,
  loadErrorsByDir,
  selectedPath,
  moveDragPath,
  slidingRowPaths,
  treeListRef,
}: {
  root: string;
  childrenByDir: Record<string, FileNode[]>;
  expandedPathSet: Set<string>;
  loadErrorsByDir: Record<string, string>;
  selectedPath: string | null;
  moveDragPath: string | null;
  slidingRowPaths: readonly string[] | null;
  treeListRef: React.MutableRefObject<FileTreeListHandle | null>;
}) => {
  const pendingRevealPathRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    pendingRevealPathRef.current = selectedPath;
  }, [selectedPath]);
  const treeRows = React.useMemo(
    () => (root ? buildFileTreeRows({ root, childrenByDir, expandedPaths: expandedPathSet, loadErrorsByDir }) : []),
    [childrenByDir, expandedPathSet, loadErrorsByDir, root],
  );
  const treeRowIndexByPath = React.useMemo(
    () => new Map(treeRows.flatMap((row, index) => (row.kind === "node" ? [[row.node.path, index] as const] : []))),
    [treeRows],
  );
  const [treeScrollElement, setTreeScrollElement] = React.useState<ScrollRef | null>(null);
  const [treeListElement, setTreeListElement] = React.useState<ViewRef | null>(null);
  const [focusedRowPath, setFocusedRowPath] = React.useState<string | null>(null);
  const pinnedRowIndexes = React.useMemo(
    () => [moveDragPath, focusedRowPath, ...(slidingRowPaths ?? [])].flatMap((path) => (path ? [treeRowIndexByPath.get(path) ?? -1] : [])),
    [focusedRowPath, moveDragPath, slidingRowPaths, treeRowIndexByPath],
  );

  // React reads the list's offset in the scroll content once its elements attach.
  const [treeListOffset, setTreeListOffset] = React.useState(0);
  const viewportRef = React.useRef<FileTreeViewport>({ offset: 0, size: 0 });
  React.useLayoutEffect(() => {
    if (!treeScrollElement || !treeListElement) return;
    let live = true;
    void Promise.all([treeListElement.measure(), treeScrollElement.measure()]).then(([list, scroller]) => {
      if (!live || !list || !scroller) return;
      // A view's page position has the scroll offsets around it applied, so adding the offset back
      // gives the list's place in the content, as React's rect difference plus scrollTop.
      const offset = list.pagePosition.y - scroller.pagePosition.y + viewportRef.current.offset;
      setTreeListOffset(Math.max(0, Math.round(offset)));
    });
    return () => {
      live = false;
    };
  }, [treeListElement, treeScrollElement]);

  // Row sizes, as the virtualizer's item size cache keyed by row key.
  const measuredRowHeightRef = React.useRef<number | null>(null);
  // The ref holds the latest sizes for measureRow; each change publishes a new Map, as the
  // virtualizer replaces its itemSizeCache, so the measurements follow it.
  const sizeCacheRef = React.useRef(new Map<string | number, number>());
  const [sizeCache, setSizeCache] = React.useState<ReadonlyMap<string | number, number>>(sizeCacheRef.current);
  const estimateSize = React.useCallback(
    (index: number) => (treeRows[index]?.kind === "node" ? measuredRowHeightRef.current : null) ?? FILE_TREE_ROW_ESTIMATE_PX,
    [treeRows],
  );
  const measurements = React.useMemo(
    () => measureFileTreeRows(
      treeRows.length,
      (index) => treeRows[index]?.key ?? index,
      (index, key) => sizeCache.get(key) ?? estimateSize(index),
      treeListOffset,
    ),
    [estimateSize, sizeCache, treeListOffset, treeRows],
  );
  const measurementsRef = React.useRef(measurements);
  measurementsRef.current = measurements;

  // The range rendered last: a scroll renders again only when it changes the drawn rows.
  const [, setRangeVersion] = React.useState(0);
  const enabled = treeScrollElement !== null;
  const range = enabled ? fileTreeVisibleRange(measurements, viewportRef.current) : null;
  const renderedRangeRef = React.useRef(range);
  renderedRangeRef.current = range;
  const virtualIndexes = range ? withPinnedRowIndexes(fileTreeRangeIndexes(range, FILE_TREE_OVERSCAN, treeRows.length), pinnedRowIndexes, treeRows.length) : [];
  const virtualRows = virtualIndexes.flatMap((index) => (measurements[index] ? [measurements[index]] : []));
  const totalSize = fileTreeTotalSize(measurements, treeListOffset);
  const virtualRowsRef = React.useRef(virtualRows);
  virtualRowsRef.current = virtualRows;
  const treeRowsRef = React.useRef(treeRows);
  treeRowsRef.current = treeRows;

  const syncViewport = React.useCallback((next: FileTreeViewport) => {
    viewportRef.current = next;
    if (!sameRange(fileTreeVisibleRange(measurementsRef.current, next), renderedRangeRef.current)) {
      setRangeVersion((version) => version + 1);
    }
  }, []);
  const onTreeScroll = React.useCallback((event: ScrollEvent) => {
    syncViewport({ offset: event.offset.y, size: event.size.height });
  }, [syncViewport]);
  const onTreeViewportLayout = React.useCallback(({ bounds }: { bounds: Bounds }) => {
    syncViewport({ offset: viewportRef.current.offset, size: bounds.size.height });
  }, [syncViewport]);
  const scrollTreeTo = React.useCallback((offset: number) => {
    if (!treeScrollElement) return;
    treeScrollElement.scrollTo({ y: offset, animated: false });
    // The scroll event reports the offset later; the window follows it from there.
    viewportRef.current = { ...viewportRef.current, offset };
  }, [treeScrollElement]);

  const attachTreeList = React.useCallback((view: ViewRef | null) => {
    treeListRef.current = view
      ? {
          view,
          mountedRowPaths: () => virtualRowsRef.current.flatMap((item) => {
            const row = treeRowsRef.current[item.index];
            if (!row) return [];
            return [row.kind === "node" ? row.node.path : `${row.directory}/`];
          }),
        }
      : null;
    setTreeListElement(view);
  }, [treeListRef]);

  // Rows wider than the list, as React's --oc-file-tree-width.
  const listWidthRef = React.useRef(0);
  const treeRowWidthsRef = React.useRef(new Map<string, number>());
  const treeWidthFrameRef = React.useRef<number | null>(null);
  const [treeWidth, setTreeWidth] = React.useState(0);
  const writeTreeWidth = React.useCallback(() => {
    setTreeWidth(Math.max(0, ...treeRowWidthsRef.current.values()));
  }, []);
  const recordTreeRowWidth = React.useCallback((path: string | undefined, width: number) => {
    if (!path || !treeListRef.current || width <= listWidthRef.current + 0.5) return;
    if (treeRowWidthsRef.current.get(path) === width) return;
    treeRowWidthsRef.current.set(path, width);
    if (treeWidthFrameRef.current !== null) return;
    treeWidthFrameRef.current = requestAnimationFrame(() => {
      treeWidthFrameRef.current = null;
      if (treeListRef.current) writeTreeWidth();
    });
  }, [treeListRef, writeTreeWidth]);
  React.useEffect(() => () => {
    if (treeWidthFrameRef.current !== null) cancelAnimationFrame(treeWidthFrameRef.current);
  }, []);
  const onTreeListLayout = React.useCallback(({ bounds }: { bounds: Bounds }) => {
    listWidthRef.current = bounds.size.width;
  }, []);
  React.useLayoutEffect(() => {
    if (!treeListElement) return;
    const widths = treeRowWidthsRef.current;
    for (const [path, width] of widths) {
      // React measures every drawn row again with the width released; NSH keeps the widths the
      // rows last reported and drops those that no longer exceed the list.
      if (!treeRowIndexByPath.has(path) || width <= listWidthRef.current + 0.5) widths.delete(path);
    }
    writeTreeWidth();
  }, [treeListElement, treeRowIndexByPath, writeTreeWidth]);

  const measureRow = React.useCallback((index: number, bounds: Bounds) => {
    const size = bounds.size.height;
    // A row with no height (one inside a closing folder's clip) keeps its cached or estimated size.
    if (size === 0) return;
    const row = treeRows[index];
    const path = row?.kind === "node" ? row.node.path : undefined;
    if (path) measuredRowHeightRef.current = size;
    recordTreeRowWidth(path, bounds.size.width);
    const item = measurementsRef.current[index];
    if (!item) return;
    const cached = sizeCacheRef.current.get(item.key) ?? item.size;
    const delta = size - cached;
    if (delta === 0) return;
    // A row above the viewport that changes size moves the content under it; the virtualizer keeps
    // the rows in view where they were by scrolling by the difference.
    if (item.start < viewportRef.current.offset) scrollTreeTo(viewportRef.current.offset + delta);
    sizeCacheRef.current = new Map(sizeCacheRef.current).set(item.key, size);
    setSizeCache(sizeCacheRef.current);
  }, [recordTreeRowWidth, scrollTreeTo, treeRows]);

  const handleTreeFocus = React.useCallback((rowPath: string | null) => {
    setFocusedRowPath(rowPath);
  }, []);
  const handleTreeBlur = React.useCallback(() => {
    setFocusedRowPath(null);
  }, []);

  React.useEffect(() => {
    const path = pendingRevealPathRef.current;
    if (!path || !treeScrollElement || !treeListElement) return;
    const index = treeRowIndexByPath.get(path);
    // React waits while the tree is hidden (no offsetParent); a hidden NSH scroll view has no height.
    if (index === undefined || viewportRef.current.size <= 0) return;
    pendingRevealPathRef.current = null;
    const viewport = viewportRef.current;
    const drawn = virtualRowsRef.current.some((item) => item.index === index);
    const align = fileTreeRevealAlign(measurementsRef.current[index], drawn, viewport);
    const offset = fileTreeScrollOffsetForIndex(measurementsRef.current, index, align, viewport, treeListOffset);
    if (offset !== null && offset !== viewport.offset) scrollTreeTo(offset);
  });

  return {
    treeRows,
    virtualRows,
    totalSize,
    measureRow,
    treeListOffset,
    treeWidth,
    setTreeScrollElement,
    onTreeScroll,
    onTreeViewportLayout,
    attachTreeList,
    onTreeListLayout,
    handleTreeFocus,
    handleTreeBlur,
  };
};
