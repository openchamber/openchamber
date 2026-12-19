import { signal, untracked } from "nsh";
import type { Accessor, Bounds, ScrollEvent, ScrollRef } from "nsh";

import type { ReadingAnchorScroller } from "../../ported/hooks/useReadingAnchor";
import type { DiffAlignmentScroller } from "../../ported/components/views/diffView/useDiffViewScrollAlignment";

type Row = { key: string; top: number; height: number };

const ROW_OVERSCAN_PX = 400;

const listen = (listeners: Set<() => void>, listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export type DiffScroller = {
  setNode: (node: ScrollRef) => void;
  setRow: (path: string, bounds: Bounds | null) => void;
  setHeight: (height: number) => void;
  setScroll: (event: ScrollEvent) => void;
  readerInput: () => void;
  section: (path: string) => { contentTop: number } | null;
  scrollToTop: () => void;
  onChange: (changed: (top: number, height: number) => void) => () => void;
  near: Accessor<ReadonlySet<string>>;
  alignment: DiffAlignmentScroller;
  anchor: ReadingAnchorScroller;
};

export function createDiffScroller(): DiffScroller {
  const rows = new Map<string, Row>();
  let ordered: Row[] | null = null;
  const scrolled = new Set<() => void>();
  const laidOut = new Set<() => void>();
  const input = new Set<() => void>();
  const near = signal<ReadonlySet<string>>(new Set());
  let node: ScrollRef | null = null;
  let offset = 0;
  let anchored: number | null = null;
  let height = 0;
  let queued = false;

  const entries = () => {
    ordered ??= [...rows.values()].sort((left, right) => left.top - right.top);
    return ordered;
  };
  const updateNear = () => {
    if (height <= 0) return;
    const top = offset - ROW_OVERSCAN_PX;
    const bottom = offset + height + ROW_OVERSCAN_PX;
    const next = new Set(entries().filter((row) => row.top <= bottom && row.top + row.height >= top).map((row) => row.key));
    const previous = untracked(near);
    if (next.size !== previous.size || [...next].some((path) => !previous.has(path))) near.set(next);
  };
  const notify = (listeners: Set<() => void>) => {
    for (const listener of [...listeners]) listener();
  };
  const laidOutSoon = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      notify(laidOut);
      updateNear();
    });
  };
  const scrollToOffset = (top: number) => {
    const target = Math.max(0, top);
    anchored = null;
    node?.scrollTo({ y: target, animated: false });
    return target;
  };

  return {
    setNode: (next) => {
      if (next === node) return;
      node = next;
      offset = 0;
      anchored = null;
    },
    setRow: (path, bounds) => {
      ordered = null;
      if (bounds) rows.set(path, { key: path, top: bounds.origin.y, height: bounds.size.height });
      else rows.delete(path);
      laidOutSoon();
    },
    setHeight: (next) => {
      if (next === height) return;
      height = next;
      laidOutSoon();
    },
    setScroll: (event) => {
      offset = event.offset.y;
      anchored = null;
      height = event.size.height;
      notify(scrolled);
      updateNear();
    },
    readerInput: () => notify(input),
    section: (path) => {
      const row = rows.get(path);
      return row ? { contentTop: row.top } : null;
    },
    scrollToTop: () => { scrollToOffset(0); },
    onChange: (changed) => {
      const report = () => changed(offset, height);
      const stopScroll = listen(scrolled, report);
      const stopLayout = listen(laidOut, report);
      report();
      return () => {
        stopScroll();
        stopLayout();
      };
    },
    near,
    alignment: {
      readOffset: () => offset,
      scrollToOffset,
      observe: (moved, readerInput) => {
        const stops = [listen(scrolled, moved), listen(laidOut, moved), listen(input, readerInput)];
        return () => { for (const stop of stops) stop(); };
      },
    },
    anchor: {
      entries,
      entry: (key) => rows.get(key) ?? null,
      scrollTop: () => anchored ?? offset,
      scrollTo: (top) => {
        anchored = scrollToOffset(top);
        return anchored;
      },
      onScroll: (capture) => listen(scrolled, capture),
      onContentLayout: (restore) => listen(laidOut, restore),
    },
  };
}
