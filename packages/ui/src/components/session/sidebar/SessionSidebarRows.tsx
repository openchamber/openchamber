import React from 'react';
import { flushSync } from 'react-dom';
import { useScrollToMachineCheckout } from '@/hooks/useMachineCheckoutNavigation';
import { defaultRangeExtractor, measureElement, useVirtualizer, type VirtualItem, type Virtualizer } from '@tanstack/react-virtual';
import type { SessionSidebarRow, SessionSidebarRowModel } from './sessionSidebarRowModel';
import { SessionTreeGuides } from './sessions/SessionTreeGuides';
import { UnderMachineContext } from './works/underMachine';
import { SESSION_TREE_BASE_PADDING_PX } from './sessions/sessionTreeGeometry';
import { findSessionSidebarDisclosure } from './sessionSidebarDisclosure';
import {
  boundaryClipKeyframes,
  boundaryFadeInKeyframes,
  ROW_DISCLOSURE_EASING,
  ROW_DISCLOSURE_FADE_OUT,
  ROW_DISCLOSURE_MS,
} from '@/lib/motion/rowDisclosure';
import {
  estimateSessionSidebarRowSize,
  findFirstVisibleSessionSidebarRowIndex,
  findSessionSidebarScrollAnchor,
  getInitialSessionSidebarRowIndexes,
  isSessionSidebarUserChange,
  mergeSessionSidebarVirtualIndexes,
  resolveSessionSidebarScrollAnchor,
  sectionSpacingAfter,
  sectionWrapperClass,
  sessionSidebarRowSizeKey,
  sessionSidebarRowVirtualKey,
} from './sessionSidebarVirtualization';

type GhostRow = { row: SessionSidebarRow; nextRow: SessionSidebarRow | undefined; start: number; end: number };

type DisclosureMotion = {
  id: number;
  revealKeys: ReadonlySet<string>;
  ghosts: readonly GhostRow[];
  followingIndex: number;
  from: number;
  to: number;
  slidingIndexes: readonly number[];
};

const prefersReducedMotion = (): boolean =>
  globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

type Props = {
  model: SessionSidebarRowModel;
  scrollElement: HTMLElement | null;
  pinnedRowIndexes: ReadonlySet<number>;
  renderRow: (row: SessionSidebarRow, index: number) => React.ReactNode;
  onFirstVisibleIndexChange: (index: number) => void;
  guideSlotStartPx?: number;
  scrollRequest?: { index: number; id: number } | null;
  projectDivider?: boolean;
  getStickyHeaderHeight?: (scrollElement: HTMLElement) => number;
  heldRowRef?: React.RefObject<SessionSidebarHeldRow | null>;
};

export type SessionSidebarHeldRow = { key: string; offset: number };

export function SessionSidebarRows({
  model,
  scrollElement,
  pinnedRowIndexes,
  renderRow,
  onFirstVisibleIndexChange,
  guideSlotStartPx = SESSION_TREE_BASE_PADDING_PX,
  scrollRequest = null,
  getStickyHeaderHeight,
  heldRowRef,
  projectDivider = true,
}: Props): React.ReactNode {
  const rows = model.rows;
  const getScrollElement = React.useCallback(() => scrollElement, [scrollElement]);
  const measuredHeightByKeyRef = React.useRef(new Map<string, number>());
  const measuredGapBySpacingRef = React.useRef(new Map<string, number>());
  const estimateSize = React.useCallback((index: number) => {
    const row = rows[index];
    if (!row) return 32;
    const nextRow = rows[index + 1];
    return estimateSessionSidebarRowSize(row, nextRow, {
      height: measuredHeightByKeyRef.current.get(sessionSidebarRowSizeKey(row)),
      gapBySpacing: measuredGapBySpacingRef.current,
    });
  }, [rows]);
  const measureRow = React.useCallback((
    element: HTMLDivElement,
    entry: ResizeObserverEntry | undefined,
    instance: Virtualizer<HTMLElement, HTMLDivElement>,
  ) => {
    const size = measureElement(element, entry, instance);
    const index = instance.indexFromElement(element);
    const row = rows[index];
    if (row) {
      const spacing = sectionSpacingAfter(row, rows[index + 1]);
      const gap = spacing ? Number.parseFloat(getComputedStyle(element).paddingBottom) || 0 : 0;
      if (spacing) measuredGapBySpacingRef.current.set(spacing, gap);
      measuredHeightByKeyRef.current.set(sessionSidebarRowSizeKey(row), size - gap);
    }
    return size;
  }, [rows]);
  const getItemKey = React.useCallback((index: number) => {
    const row = rows[index];
    return row ? sessionSidebarRowVirtualKey(row, rows[index + 1]) : index;
  }, [rows]);
  const motionIdRef = React.useRef(0);
  const [motion, setMotion] = React.useState<DisclosureMotion | null>(null);
  const slidingIndexes = motion?.slidingIndexes;
  const rangeExtractor = React.useCallback((range: Parameters<typeof defaultRangeExtractor>[0]) => {
    const indexes = defaultRangeExtractor(range);
    const pinned = slidingIndexes?.length ? new Set([...pinnedRowIndexes, ...slidingIndexes]) : pinnedRowIndexes;
    return mergeSessionSidebarVirtualIndexes(indexes, pinned, rows.length);
  }, [pinnedRowIndexes, rows.length, slidingIndexes]);

  const virtualizer = useVirtualizer<HTMLElement, HTMLDivElement>({
    count: rows.length,
    enabled: scrollElement !== null,
    getScrollElement,
    estimateSize,
    measureElement: measureRow,
    getItemKey,
    overscan: 8,
    rangeExtractor,
  });
  const virtualItems = virtualizer.getVirtualItems();
  const totalSize = scrollElement ? virtualizer.getTotalSize() : 0;
  const maximumScrollOffset = scrollElement
    ? Math.max(totalSize - scrollElement.clientHeight, 0)
    : 0;
  const renderedScrollTop = scrollElement ? scrollElement.scrollTop : 0;
  const scrollOffset = Math.min(renderedScrollTop, maximumScrollOffset);
  const firstVisibleIndex = findFirstVisibleSessionSidebarRowIndex(virtualItems, scrollOffset);
  React.useLayoutEffect(() => {
    onFirstVisibleIndexChange(firstVisibleIndex);
  }, [firstVisibleIndex, onFirstVisibleIndexChange]);

  React.useEffect(() => {
    if (scrollRequest && scrollElement) virtualizer.scrollToIndex(scrollRequest.index, { align: 'center' });
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollRequest, scrollElement]);
  useScrollToMachineCheckout(model, scrollElement, virtualizer);

  const containerRef = React.useRef<HTMLDivElement>(null);
  const lastLayoutRef = React.useRef<{
    model: SessionSidebarRowModel;
    measurements: readonly VirtualItem[];
    items: readonly VirtualItem[];
  } | null>(null);

  React.useLayoutEffect(() => {
    const last = lastLayoutRef.current;
    if (!last || last.model.rows === rows || !scrollElement || prefersReducedMotion() || heldRowRef?.current) return;
    const disclosure = findSessionSidebarDisclosure(last.model.rows, rows);
    if (!disclosure) return;
    const before = last.measurements;
    const after = virtualizer.measurementsCache;
    const headerBefore = before[disclosure.previousHeaderIndex];
    const headerAfter = after[disclosure.nextHeaderIndex];
    if (!headerBefore || !headerAfter) return;
    const shift = headerAfter.start - headerBefore.start;
    const followingBefore = disclosure.opened ? before[disclosure.previousHeaderIndex + 1] : before[disclosure.blockEnd];
    const followingIndex = disclosure.opened ? disclosure.blockEnd : disclosure.nextHeaderIndex + 1;
    const followingAfter = after[followingIndex];
    const from = (followingBefore?.start ?? headerBefore.end) + shift;
    const to = followingAfter?.start ?? headerAfter.end;

    const top = scrollElement.scrollTop;
    const bottom = scrollElement.scrollTop + scrollElement.clientHeight;
    const revealKeys = new Set<string>();
    const ghosts: GhostRow[] = [];
    const slidingIndexes: number[] = [];
    if (disclosure.opened) {
      for (let index = disclosure.blockStart; index < disclosure.blockEnd; index += 1) revealKeys.add(rows[index].key);
      for (let index = followingIndex; index < after.length && after[index].start + from - to < bottom; index += 1) {
        slidingIndexes.push(index);
      }
    } else {
      for (let index = disclosure.blockStart; index < disclosure.blockEnd; index += 1) {
        const measured = before[index];
        if (!measured || measured.end + shift < top || measured.start + shift > bottom) continue;
        ghosts.push({ row: last.model.rows[index], nextRow: last.model.rows[index + 1], start: measured.start + shift, end: measured.end + shift });
      }
    }
    motionIdRef.current += 1;
    setMotion({ id: motionIdRef.current, revealKeys, ghosts, followingIndex, from, to, slidingIndexes });
  }, [rows, scrollElement, virtualizer, heldRowRef]);

  React.useLayoutEffect(() => {
    const last = lastLayoutRef.current;
    if (!last || last.model.rows === model.rows || !scrollElement) return;
    const held = heldRowRef?.current;
    if (!held && last.items.every(({ index, start, size }) => {
      const next = virtualizer.measurementsCache[index];
      return next?.start === start && next.size === size && last.model.rows[index]?.key === model.rows[index]?.key;
    })) return;
    if (scrollElement.clientHeight === 0) return;
    if (held && heldRowRef) {
      heldRowRef.current = null;
      const index = model.rowIndexByKey.get(held.key);
      virtualizer.getTotalSize();
      const start = index === undefined ? undefined : virtualizer.measurementsCache[index]?.start;
      if (start !== undefined) virtualizer.scrollToOffset(Math.max(start - held.offset, 0));
      return;
    }
    if (isSessionSidebarUserChange(last.model, model)) return;
    if (renderedScrollTop <= 0) return;
    const inset = getStickyHeaderHeight?.(scrollElement) ?? 0;
    const line = renderedScrollTop + inset;
    const anchor = findSessionSidebarScrollAnchor(last.model.rows, last.items, line, renderedScrollTop + scrollElement.clientHeight, model.rowIndexByKey);
    if (!anchor) return;
    virtualizer.getTotalSize();
    const nextLine = resolveSessionSidebarScrollAnchor(anchor, model.rowIndexByKey, virtualizer.measurementsCache);
    if (nextLine !== null && Math.abs(nextLine - inset - scrollElement.scrollTop) > 0.5) virtualizer.scrollToOffset(Math.max(nextLine - inset, 0));
  }, [model, scrollElement, virtualizer, renderedScrollTop, getStickyHeaderHeight, heldRowRef]);

  React.useLayoutEffect(() => {
    lastLayoutRef.current = { model, measurements: virtualizer.measurementsCache, items: virtualItems };
  });

  React.useLayoutEffect(() => {
    const container = containerRef.current;
    if (!motion || !container || !scrollElement) return;
    const timing: KeyframeAnimationOptions = { duration: ROW_DISCLOSURE_MS, easing: ROW_DISCLOSURE_EASING };
    const distance = motion.from - motion.to;
    const animations: Animation[] = [];
    for (const element of container.children) {
      if (!(element instanceof HTMLElement)) continue;
      const key = element.dataset.sidebarRowKey ?? '';
      const start = Number(element.dataset.sidebarVirtualStart);
      if (element.dataset.sidebarGhost === 'true') {
        animations.push(element.animate(boundaryClipKeyframes(start, element.offsetHeight, motion.from, motion.to), { ...timing, fill: 'forwards' }));
        animations.push(element.animate(ROW_DISCLOSURE_FADE_OUT, { ...timing, fill: 'forwards' }));
      } else if (motion.revealKeys.has(key)) {
        animations.push(element.animate(boundaryClipKeyframes(start, element.offsetHeight, motion.from, motion.to), timing));
        animations.push(element.animate(boundaryFadeInKeyframes(start, element.offsetHeight, motion.from, motion.to), timing));
      } else if (Number(element.dataset.index) >= motion.followingIndex && distance !== 0) {
        animations.push(element.animate([
          { transform: `translateY(${start + distance}px)` },
          { transform: `translateY(${start}px)` },
        ], timing));
      }
    }
    const preparedScrollTop = scrollElement.scrollTop;
    const settleOnScroll = () => {
      if (scrollElement.scrollTop !== preparedScrollTop) flushSync(() => setMotion(null));
    };
    scrollElement.addEventListener('scroll', settleOnScroll, { passive: true });
    let cancelled = false;
    void Promise.all(animations.map((animation) => animation.finished)).then(() => {
      if (!cancelled) setMotion((current) => (current?.id === motion.id ? null : current));
    }, () => undefined);
    return () => {
      cancelled = true;
      scrollElement.removeEventListener('scroll', settleOnScroll);
      for (const animation of animations) animation.cancel();
    };
  }, [motion, scrollElement]);

  const renderRowWithGuides = (row: SessionSidebarRow, index: number): React.ReactNode => (
    <UnderMachineContext.Provider value={row.underMachine === true}>
      {row.treeGuides
        ? <div className="relative flow-root">
          {renderRow(row, index)}
          <SessionTreeGuides guides={row.treeGuides} slotStartPx={guideSlotStartPx} />
        </div>
        : renderRow(row, index)}
    </UnderMachineContext.Provider>
  );

  if (!scrollElement) {
    const indexes = getInitialSessionSidebarRowIndexes(rows.length);
    const renderedHeight = indexes.reduce((total, index) => total + (rows[index]?.estimateSize ?? 0), 0);
    const estimatedTotal = rows.reduce((total, row) => total + row.estimateSize, 0);
    return <div data-sidebar-virtual-pending="true">
      {indexes.map((index) => {
        const row = rows[index];
        return row ? <div key={row.key} className={sectionWrapperClass(row, rows[index + 1], projectDivider)}>{renderRowWithGuides(row, index)}</div> : null;
      })}
      {estimatedTotal > renderedHeight ? <div aria-hidden="true" style={{ height: estimatedTotal - renderedHeight }} /> : null}
    </div>;
  }

  const ghostsEnd = motion?.ghosts.reduce((end, ghost) => Math.max(end, ghost.end), 0) ?? 0;
  return <div ref={containerRef} data-sidebar-virtual-ready="true" style={{ height: Math.max(totalSize, ghostsEnd), position: 'relative' }}>
    {motion?.ghosts.map((ghost) => <div
      key={ghost.row.key}
      aria-hidden="true"
      inert
      className={`[&_[data-session-row-box]]:my-px ${sectionWrapperClass(ghost.row, ghost.nextRow, projectDivider)}`}
      data-sidebar-ghost="true"
      data-sidebar-row-key={ghost.row.key}
      data-sidebar-virtual-start={ghost.start}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        pointerEvents: 'none',
        transform: `translateY(${ghost.start}px)`,
      }}
    >
      {renderRowWithGuides(ghost.row, -1)}
    </div>)}
    {virtualItems.map((item) => {
      const row = rows[item.index];
      if (!row) return null;
      return <div
        key={row.key}
        className={`[&_[data-session-row-box]]:my-px ${sectionWrapperClass(row, rows[item.index + 1], projectDivider)}`}
        data-index={item.index}
        data-sidebar-row-key={row.key}
        data-sidebar-virtual-start={item.start}
        ref={virtualizer.measureElement}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: '100%',
          transform: `translateY(${item.start}px)`,
        }}
      >
        {renderRowWithGuides(row, item.index)}
      </div>;
    })}
  </div>;
}
