import { expect, test } from "nsh/test";

import {
  fileTreeRangeIndexes,
  fileTreeRevealAlign,
  fileTreeScrollOffsetForIndex,
  fileTreeVisibleRange,
  measureFileTreeRows,
  type FileTreeViewport,
} from "../../../../../src/ported/components/layout/sidebarFilesTree/useVirtualFileTree";

// packages/ui's useVirtualFileTree.test.tsx lays the tree out in happy-dom: rows of ROW px from
// the list's top, a VIEWPORT px window at scrollTop, scrollTo clamped to the content. NSH lays
// out natively, so these cases run the port's virtualizer arithmetic on the same geometry: the
// rows it draws at an offset, and where a reveal scrolls.
const ROW = 28;
const VIEWPORT = 280;
const COUNT = 200;
const OVERSCAN = 12;
const maxScroll = COUNT * ROW - VIEWPORT;
const centred = (index: number) => Math.min(maxScroll, Math.max(0, index * ROW + ROW / 2 - VIEWPORT / 2));

const rows = measureFileTreeRows(COUNT, (index) => `/repo/f${index}`, () => ROW, 0);

const renderTree = () => {
  let offset = 0;
  const viewport = (): FileTreeViewport => ({ offset, size: VIEWPORT });
  const drawn = () => {
    const range = fileTreeVisibleRange(rows, viewport());
    return range ? fileTreeRangeIndexes(range, OVERSCAN, COUNT) : [];
  };
  const select = (index: number) => {
    const align = fileTreeRevealAlign(rows[index], drawn().includes(index), viewport());
    const next = fileTreeScrollOffsetForIndex(rows, index, align, viewport(), 0);
    if (next !== null) offset = next;
  };
  const scrollTo = (top: number) => {
    offset = Math.max(0, Math.min(maxScroll, top));
  };
  return { select, scrollTo, mounted: (index: number) => drawn().includes(index), scrollTop: () => offset };
};

test("a revealed row the list has not drawn lands centred", () => {
  const tree = renderTree();
  expect(tree.mounted(150)).toBe(false);
  tree.select(150);
  expect(tree.scrollTop()).toBe(centred(150));
});

test("a drawn row wholly below or above the viewport lands centred", () => {
  const tree = renderTree();
  expect(tree.mounted(15)).toBe(true);
  tree.select(15);
  expect(tree.scrollTop()).toBe(centred(15));

  tree.scrollTo(50 * ROW);
  expect(tree.mounted(40)).toBe(true);
  tree.select(40);
  expect(tree.scrollTop()).toBe(centred(40));
});

test("centring stays inside the scroll bounds at both ends of the list", () => {
  const tree = renderTree();
  tree.select(COUNT - 1);
  expect(tree.scrollTop()).toBe(maxScroll);
  tree.select(0);
  expect(tree.scrollTop()).toBe(0);
});

test("a partly clipped row moves only enough to come into view", () => {
  const tree = renderTree();
  tree.scrollTo(50 * ROW + 10);
  // Row 60 spans 1680-1708 under a viewport of 1410-1690: its bottom 18px are cut off.
  tree.select(60);
  expect(tree.scrollTop()).toBe(61 * ROW - VIEWPORT);

  tree.scrollTo(50 * ROW + 10);
  // Row 50 spans 1400-1428 under the same viewport: its top 10px are cut off.
  tree.select(50);
  expect(tree.scrollTop()).toBe(50 * ROW);
});

test("switching between rows already on screen keeps the scroll position", () => {
  const tree = renderTree();
  tree.scrollTo(50 * ROW);
  for (const index of [52, 58, 50, 59]) {
    tree.select(index);
    expect(tree.scrollTop()).toBe(50 * ROW);
  }
});

test("the drawn window is the viewport's rows with the overscan on each side", () => {
  expect(fileTreeVisibleRange(rows, { offset: 0, size: VIEWPORT })).toEqual({ startIndex: 0, endIndex: 9 });
  expect(fileTreeVisibleRange(rows, { offset: 50 * ROW + 10, size: VIEWPORT })).toEqual({ startIndex: 50, endIndex: 60 });
  expect(fileTreeVisibleRange(rows, { offset: 0, size: 0 })).toBe(null);
  expect(fileTreeRangeIndexes({ startIndex: 50, endIndex: 60 }, OVERSCAN, COUNT)).toEqual(Array.from({ length: 35 }, (_, index) => 38 + index));
});
