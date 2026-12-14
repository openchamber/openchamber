import type { ViewRef } from "nsh";
import { describe, expect, test } from "nsh/test";

import { blockKey, hasMarkdownWindow, holdMarkdownBlocks, MarkdownWindow } from "../../../../../src/ported/components/chat/markdown/markdownWindow";
import type { MarkdownWindowLayout, MarkdownWindowSource } from "../../../../../src/ported/components/chat/markdown/markdownWindow";

function ref(): ViewRef {
  return {
    focus() {}, blur() {}, clearSelection() {}, selectAll() {}, reveal() {}, animateLayout() {},
    measure: async () => null,
  };
}

function fixture(count = 30) {
  const container = ref();
  const scroller = ref();
  const refs = Array.from({ length: count }, ref);
  const indices = refs.map((_, index) => index);
  const blocks = indices.map((index) => ({ index, key: `${index}:10`, top: index * 100, height: 100, start: 0, end: 0, playing: false, placeholder: false }));
  const layout: MarkdownWindowLayout = { width: 400, viewport: { top: 0, height: 100 }, blocks };
  let onUpdate: (() => void) | undefined;
  const source: MarkdownWindowSource = {
    read: () => layout,
    subscribe: (listener) => {
      onUpdate = listener;
      return () => { onUpdate = undefined; };
    },
  };
  const markdown = new MarkdownWindow();
  const attach = () => {
    markdown.attach(container, source);
    markdown.associate(scroller);
    refs.forEach((block, index) => markdown.associate(block, index));
  };
  const scroll = (top: number, height = layout.viewport.height) => {
    layout.viewport = { top, height };
    onUpdate?.();
  };
  return { markdown, container, scroller, refs, blocks, layout, attach, scroll, rendered: () => indices.filter((index) => markdown.isRendered(index)) };
}

describe("markdown window", () => {
  test("initially renders 24 blocks, then the viewport with one page of overscan in either direction", () => {
    const f = fixture();
    expect(f.rendered()).toHaveLength(24);
    f.attach();
    expect(f.rendered()).toEqual([0, 1, 2]);
    f.scroll(1_000);
    expect(f.rendered()).toEqual([8, 9, 10, 11, 12]);
    expect(f.markdown.charsPerLine).toBe(53);
  });

  test("a hidden scroller keeps the existing window, and a real resize updates the line estimate", () => {
    const f = fixture();
    f.attach();
    f.layout.width = 0;
    f.scroll(1_000, 0);
    expect(f.rendered()).toEqual([0, 1, 2]);
    expect(f.markdown.charsPerLine).toBe(53);
    f.layout.width = 210;
    f.scroll(1_000, 100);
    expect(f.rendered()).toEqual([8, 9, 10, 11, 12]);
    expect(f.markdown.charsPerLine).toBe(28);
  });

  test("records the outgoing block's actual height and edge margins but never measures its placeholder", () => {
    const f = fixture();
    f.attach();
    f.blocks[0].start = 12;
    f.scroll(1_000);
    expect(f.markdown.size("0:10")).toEqual({ height: 100, start: 12, end: 0 });
    f.blocks[0].placeholder = true;
    f.blocks[0].height = 40;
    f.scroll(1_200);
    expect(f.markdown.size("0:10")).toEqual({ height: 100, start: 12, end: 0 });
  });

  test("all-block and block-specific holds keep their own lifetimes", () => {
    const f = fixture();
    f.attach();
    const releaseAll = holdMarkdownBlocks(f.container);
    expect(f.rendered()).toHaveLength(30);
    const release = holdMarkdownBlocks(f.refs[15], { block: f.refs[15], sync: true });
    const releaseDuplicate = holdMarkdownBlocks(f.scroller, { block: f.refs[15] });
    releaseAll();
    expect(f.rendered()).toEqual([0, 1, 2, 15]);
    release();
    release();
    expect(f.rendered()).toEqual([0, 1, 2, 15]);
    releaseDuplicate();
    expect(f.rendered()).toEqual([0, 1, 2]);
  });

  test("native aliases report the owner only during that attachment, and detaching unsubscribes layout updates", () => {
    const f = fixture();
    expect(hasMarkdownWindow(f.scroller)).toBe(false);
    holdMarkdownBlocks(f.scroller)();
    expect(f.rendered()).toHaveLength(24);
    f.attach();
    expect(hasMarkdownWindow(f.scroller)).toBe(true);
    expect(hasMarkdownWindow(f.refs[3])).toBe(true);
    f.markdown.detach();
    f.scroll(1_000);
    expect(hasMarkdownWindow(f.scroller)).toBe(false);
    expect(hasMarkdownWindow(f.refs[3])).toBe(false);
    expect(f.rendered()).toHaveLength(24);
  });

  test("a toggled disclosure and a playing media block remain mounted outside overscan", () => {
    const f = fixture();
    f.attach();
    f.markdown.keepBlock("1:10");
    f.blocks[2].playing = true;
    f.scroll(1_000);
    expect(f.rendered()).toEqual([1, 2, 8, 9, 10, 11, 12]);
    f.blocks[2].playing = false;
    f.scroll(1_000);
    expect(f.rendered()).toEqual([1, 8, 9, 10, 11, 12]);
  });

  test("a backwards selection spanning unmounted blocks holds them all until it collapses", () => {
    const f = fixture();
    f.attach();
    f.markdown.setSelection({ start: 15, end: 0 });
    expect(f.rendered()).toHaveLength(30);
    f.markdown.setSelection(null);
    expect(f.rendered()).toEqual([0, 1, 2]);
  });

  test("detaching releases the selection hold before reattaching", () => {
    const f = fixture();
    f.attach();
    f.markdown.setSelection({ start: 0, end: 15 });
    expect(f.rendered()).toHaveLength(30);
    f.markdown.detach();
    f.attach();
    expect(f.rendered()).toEqual([0, 1, 2]);
  });

  test("keeps the blocks within an active selection as the viewport scrolls", () => {
    const f = fixture();
    f.attach();
    f.markdown.setSelection({ start: 0, end: 1 });
    f.scroll(1_000);
    expect(f.rendered()).toEqual([0, 1, 2, 8, 9, 10, 11, 12]);
    f.markdown.setSelection(null);
    expect(f.rendered()).toEqual([8, 9, 10, 11, 12]);
  });

  test("without a scrolling host every block stays rendered and keys distinguish content and occurrences", () => {
    const f = fixture();
    f.markdown.attach(f.container);
    expect(f.rendered()).toHaveLength(30);
    expect(blockKey(1, "same")).toBe(blockKey(1, "same"));
    expect(blockKey(1, "same")).not.toBe(blockKey(1, "else"));
    expect(blockKey(1, "same")).not.toBe(blockKey(2, "same"));
  });
});
