import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { OverlayScrollbar } from './OverlayScrollbar';
import { useUIStore } from '@/stores/useUIStore';

class TestResizeObserver implements ResizeObserver {
  static instances: TestResizeObserver[] = [];

  private readonly callback: ResizeObserverCallback;
  disconnectCount = 0;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    TestResizeObserver.instances.push(this);
  }

  disconnect(): void {
    this.disconnectCount += 1;
  }

  observe(): void {}
  unobserve(): void {}

  trigger(): void {
    this.callback([], this);
  }
}

describe('OverlayScrollbar', () => {
  let windowInstance: Window;
  let host: HTMLDivElement;
  let scroller: HTMLDivElement;
  let root: Root;
  let containerRef: React.RefObject<HTMLElement | null>;
  let scrollTop: number;
  let scrollbarCommits: number;
  let verticalLayoutReads: number;
  let horizontalLayoutReads: number;
  let nextFrameId: number;
  let pendingFrames: Map<number, FrameRequestCallback>;

  const flushFrames = async () => {
    await act(async () => {
      const frames = Array.from(pendingFrames.values());
      pendingFrames.clear();
      frames.forEach((callback) => callback(0));
    });
  };

  const advance = (ms: number) => act(async () => {
    jest.advanceTimersByTime(ms);
  });

  const renderScrollbar = async (props: Partial<React.ComponentProps<typeof OverlayScrollbar>> = {}) => {
    await act(async () => {
      root.render(
        <React.Profiler id="overlay-scrollbar" onRender={() => { scrollbarCommits += 1; }}>
          <OverlayScrollbar
            containerRef={containerRef}
            disableHorizontal
            {...props}
          />
        </React.Profiler>,
      );
    });
    await flushFrames();
  };

  beforeEach(() => {
    jest.useFakeTimers();
    useUIStore.getState().setAlwaysShowScrollbars(false);
    windowInstance = new Window();
    pendingFrames = new Map();
    nextFrameId = 1;
    TestResizeObserver.instances = [];

    Object.assign(globalThis, {
      window: windowInstance,
      document: windowInstance.document,
      HTMLElement: windowInstance.HTMLElement,
      Element: windowInstance.Element,
      Node: windowInstance.Node,
      PointerEvent: windowInstance.PointerEvent,
      ResizeObserver: TestResizeObserver,
      IS_REACT_ACT_ENVIRONMENT: true,
      requestAnimationFrame: (callback: FrameRequestCallback) => {
        const id = nextFrameId++;
        pendingFrames.set(id, callback);
        return id;
      },
      cancelAnimationFrame: (id: number) => {
        pendingFrames.delete(id);
      },
    });

    host = document.createElement('div');
    scroller = document.createElement('div');
    document.body.append(host, scroller);
    root = createRoot(host);
    containerRef = { current: scroller };
    scrollTop = 0;
    scrollbarCommits = 0;
    verticalLayoutReads = 0;
    horizontalLayoutReads = 0;

    Object.defineProperties(scroller, {
      clientHeight: {
        configurable: true,
        get: () => {
          verticalLayoutReads += 1;
          return 100;
        },
      },
      scrollHeight: {
        configurable: true,
        get: () => {
          verticalLayoutReads += 1;
          return 500;
        },
      },
      scrollTop: {
        configurable: true,
        get: () => scrollTop,
        set: (value: number) => {
          scrollTop = value;
        },
      },
      clientWidth: {
        configurable: true,
        get: () => {
          horizontalLayoutReads += 1;
          return 100;
        },
      },
      scrollWidth: {
        configurable: true,
        get: () => {
          horizontalLayoutReads += 1;
          return 100;
        },
      },
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    useUIStore.getState().setAlwaysShowScrollbars(false);
    windowInstance.close();
    jest.useRealTimers();
  });

  test('starts hidden and hides again after scrolling by default', async () => {
    await renderScrollbar({ hideDelayMs: 10 });
    const scrollbar = host.querySelector<HTMLElement>('.overlay-scrollbar');
    expect(scrollbar?.dataset.visible).toBe('false');
    scroller.dispatchEvent(new window.Event('scroll'));
    expect(scrollbar?.dataset.visible).toBe('true');
    await advance(10);
    expect(scrollbar?.dataset.visible).toBe('false');
  });

  test('shows overflowing thumbs immediately and keeps them visible without user input', async () => {
    useUIStore.getState().setAlwaysShowScrollbars(true);
    await renderScrollbar({ hideDelayMs: 10, suppressVisibility: true, userIntentOnly: true });
    const scrollbar = host.querySelector<HTMLElement>('.overlay-scrollbar');
    expect(scrollbar?.dataset.visible).toBe('true');
    expect(host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="vertical"]')?.hidden).toBe(false);
    expect(host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="horizontal"]')?.hidden).toBe(true);

    verticalLayoutReads = 0;
    scrollbarCommits = 0;
    scrollTop = 200;
    for (let i = 0; i < 100; i += 1) scroller.dispatchEvent(new window.Event('scroll'));
    expect(pendingFrames.size).toBe(1);
    await flushFrames();
    await advance(30);
    expect(scrollbar?.dataset.visible).toBe('true');
    expect(host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="vertical"]')?.style.transform).toBe('translate3d(0, 34px, 0)');
    expect(verticalLayoutReads).toBe(0);
    expect(scrollbarCommits).toBe(0);
  });

  test('draws no thumb on an axis that overflows without scrolling', async () => {
    useUIStore.getState().setAlwaysShowScrollbars(true);
    // Longhands: this DOM computes no longhands from the shorthand.
    scroller.style.overflowY = 'hidden';
    await renderScrollbar();
    const vertical = host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="vertical"]');
    expect(vertical?.hidden).toBe(true);

    scroller.style.overflowY = 'visible';
    TestResizeObserver.instances[0]?.trigger();
    await flushFrames();
    expect(vertical?.hidden).toBe(true);

    scroller.style.overflowY = 'auto';
    TestResizeObserver.instances[0]?.trigger();
    await flushFrames();
    expect(vertical?.hidden).toBe(false);
  });

  test('updates mounted scrollbars and cancels an existing hide timer when the preference changes', async () => {
    await renderScrollbar({ hideDelayMs: 10 });
    const scrollbar = host.querySelector<HTMLElement>('.overlay-scrollbar');
    scroller.dispatchEvent(new window.Event('scroll'));
    await act(async () => useUIStore.getState().setAlwaysShowScrollbars(true));
    await flushFrames();
    await advance(30);
    expect(scrollbar?.dataset.visible).toBe('true');
    expect(TestResizeObserver.instances).toHaveLength(1);
    expect(TestResizeObserver.instances[0]?.disconnectCount).toBe(1);

    await act(async () => useUIStore.getState().setAlwaysShowScrollbars(false));
    expect(scrollbar?.dataset.visible).toBe('false');
    scroller.dispatchEvent(new window.Event('scroll'));
    expect(scrollbar?.dataset.visible).toBe('true');
    await advance(30);
    expect(scrollbar?.dataset.visible).toBe('false');
  });

  test('keeps non-overflowing axes hidden and responds to content resizing in always-visible mode', async () => {
    useUIStore.getState().setAlwaysShowScrollbars(true);
    let contentHeight = 100;
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, get: () => contentHeight });
    Object.defineProperty(scroller, 'scrollWidth', { configurable: true, get: () => 300 });
    await renderScrollbar({ disableHorizontal: false });
    const vertical = host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="vertical"]');
    const horizontal = host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="horizontal"]');
    expect(vertical?.hidden).toBe(true);
    expect(horizontal?.hidden).toBe(false);

    contentHeight = 500;
    TestResizeObserver.instances[0]?.trigger();
    await flushFrames();
    expect(vertical?.hidden).toBe(false);
    contentHeight = 100;
    TestResizeObserver.instances[0]?.trigger();
    await flushFrames();
    expect(vertical?.hidden).toBe(true);
  });

  test('drops stale thumbs and pending work when the scrolling element disappears or is replaced', async () => {
    useUIStore.getState().setAlwaysShowScrollbars(true);
    await renderScrollbar();
    const scrollbar = host.querySelector<HTMLElement>('.overlay-scrollbar');
    const vertical = host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="vertical"]');
    scroller.dispatchEvent(new window.Event('scroll'));
    expect(pendingFrames.size).toBe(1);

    containerRef.current = null;
    await renderScrollbar();
    expect(pendingFrames.size).toBe(0);
    expect(scrollbar?.dataset.visible).toBe('false');
    expect(vertical?.hidden).toBe(true);
    scroller.dispatchEvent(new window.Event('scroll'));
    expect(pendingFrames.size).toBe(0);

    const replacement = document.createElement('div');
    Object.defineProperties(replacement, {
      clientHeight: { value: 100 },
      scrollHeight: { value: 100 },
    });
    containerRef.current = replacement;
    await renderScrollbar();
    expect(scrollbar?.dataset.visible).toBe('true');
    expect(vertical?.hidden).toBe(true);

    containerRef.current = scroller;
    await renderScrollbar();
    expect(vertical?.hidden).toBe(false);
    expect(scrollbar?.dataset.visible).toBe('true');
    replacement.dispatchEvent(new window.Event('scroll'));
    expect(pendingFrames.size).toBe(0);
    scroller.dispatchEvent(new window.Event('scroll'));
    expect(pendingFrames.size).toBe(1);
  });

  test('moves the thumb without rereading layout during steady scrolling', async () => {
    await renderScrollbar();
    scroller.dispatchEvent(new window.Event('scroll'));
    await flushFrames();
    scrollbarCommits = 0;
    verticalLayoutReads = 0;
    horizontalLayoutReads = 0;

    scrollTop = 200;
    scroller.dispatchEvent(new window.Event('scroll'));
    await flushFrames();

    const thumb = host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="vertical"]');
    expect(thumb?.style.transform).toBe('translate3d(0, 34px, 0)');
    expect(thumb?.style.top).toBe('');
    expect(verticalLayoutReads).toBe(0);
    expect(horizontalLayoutReads).toBe(0);
    expect(scrollbarCommits).toBe(0);
  });

  test('keeps the vertical track clear of a reserved top area', async () => {
    useUIStore.getState().setAlwaysShowScrollbars(true);
    await renderScrollbar({ verticalTrackStart: 32 });
    const thumb = host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="vertical"]');
    // Track: 100 - 8*2 - 32 = 52px; thumb: max(32, 100/500 * 52) = 32px.
    expect(thumb?.style.height).toBe('32px');
    expect(thumb?.style.transform).toBe('translate3d(0, 40px, 0)');

    scrollTop = 400;
    scroller.dispatchEvent(new window.Event('scroll'));
    await flushFrames();
    // At the end the thumb's bottom sits on the usual bottom inset: 60 + 32 = 100 - 8.
    expect(thumb?.style.transform).toBe('translate3d(0, 60px, 0)');
  });

  test('leaves the thumb style alone while a scroll moves it by less than a device pixel', async () => {
    useUIStore.getState().setAlwaysShowScrollbars(true);
    await renderScrollbar();
    const thumb = host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="vertical"]');
    if (!thumb) throw new Error('no vertical thumb');
    scrollTop = 200;
    scroller.dispatchEvent(new window.Event('scroll'));
    await flushFrames();
    expect(thumb.style.transform).toBe('translate3d(0, 34px, 0)');

    let writes = 0;
    const styleWrites = new window.MutationObserver((records) => { writes += records.length; });
    styleWrites.observe(thumb, { attributes: true, attributeFilter: ['style'] });
    // The thumb travels 0.13px per scrolled pixel here (8px + 200 * 0.13 = 34px).
    scrollTop = 201;
    scroller.dispatchEvent(new window.Event('scroll'));
    await flushFrames();
    await Promise.resolve();
    expect(writes).toBe(0);

    scrollTop = 210;
    scroller.dispatchEvent(new window.Event('scroll'));
    await flushFrames();
    await Promise.resolve();
    styleWrites.disconnect();
    expect(writes).toBe(1);
    expect(thumb.style.transform).toBe('translate3d(0, 35px, 0)');
  });

  test('coalesces scroll and resize updates into one animation frame', async () => {
    await renderScrollbar();

    scroller.dispatchEvent(new window.Event('scroll'));
    TestResizeObserver.instances[0]?.trigger();

    expect(pendingFrames.size).toBe(1);
  });

  test('measures visible resizes on the next frame and leaves unchanged thumbs alone', async () => {
    useUIStore.getState().setAlwaysShowScrollbars(true);
    await renderScrollbar();
    const vertical = host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="vertical"]');
    if (!vertical) throw new Error('Expected the vertical thumb');
    let thumbWrites = 0;
    const observer = new window.MutationObserver((records) => { thumbWrites += records.length; });
    observer.observe(vertical, { attributes: true });
    verticalLayoutReads = 0;

    TestResizeObserver.instances[0]?.trigger();
    expect(verticalLayoutReads).toBe(0);
    expect(pendingFrames.size).toBe(1);
    await flushFrames();
    await advance(0);
    observer.disconnect();

    expect(verticalLayoutReads).toBeGreaterThan(0);
    expect(pendingFrames.size).toBe(0);
    // Same geometry: the thumb's position style is rewritten, its size and
    // visibility are not.
    expect(thumbWrites).toBeLessThanOrEqual(1);
    expect(vertical.hidden).toBe(false);
  });

  test('reads both axes before writing updated thumb sizes', async () => {
    useUIStore.getState().setAlwaysShowScrollbars(true);
    let clientHeight = 100;
    let verticalHeightDuringHorizontalRead = '';
    let captureHorizontalRead = false;
    Object.defineProperties(scroller, {
      clientHeight: { configurable: true, get: () => clientHeight },
      clientWidth: {
        configurable: true,
        get: () => {
          if (captureHorizontalRead) {
            verticalHeightDuringHorizontalRead = host.querySelector<HTMLElement>(
              '[data-overlay-scrollbar-thumb="vertical"]',
            )?.style.height ?? '';
          }
          return 100;
        },
      },
      scrollWidth: { configurable: true, get: () => 300 },
    });
    await renderScrollbar({ disableHorizontal: false });

    clientHeight = 200;
    captureHorizontalRead = true;
    TestResizeObserver.instances[0]?.trigger();
    await flushFrames();

    const verticalThumb = host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="vertical"]');
    expect(verticalHeightDuringHorizontalRead).toBe('32px');
    expect(verticalThumb?.style.height).toBe('73.6px');
  });

  test('keeps the resize observer connected when visibility is suppressed', async () => {
    await renderScrollbar({ suppressVisibility: false });
    expect(TestResizeObserver.instances).toHaveLength(1);
    const disconnectCount = TestResizeObserver.instances[0]?.disconnectCount;

    await renderScrollbar({ suppressVisibility: true });

    expect(TestResizeObserver.instances).toHaveLength(1);
    expect(TestResizeObserver.instances[0]?.disconnectCount).toBe(disconnectCount);
  });

  test('uses the rendered thumb travel when dragging', async () => {
    useUIStore.getState().setAlwaysShowScrollbars(true);
    await renderScrollbar();
    const thumb = host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="vertical"]');
    if (!thumb) throw new Error('OverlayScrollbar did not render its vertical thumb');

    thumb.setPointerCapture = () => {};
    thumb.releasePointerCapture = () => {};
    thumb.dispatchEvent(new window.PointerEvent('pointerdown', {
      bubbles: true,
      clientY: 0,
      pointerId: 1,
    }));
    thumb.dispatchEvent(new window.PointerEvent('pointermove', {
      bubbles: true,
      clientY: 26,
      pointerId: 1,
    }));

    expect(scrollTop).toBe(200);
    thumb.dispatchEvent(new window.PointerEvent('pointerup', {
      bubbles: true,
      clientY: 26,
      pointerId: 1,
    }));
    thumb.dispatchEvent(new window.PointerEvent('pointermove', {
      bubbles: true,
      clientY: 52,
      pointerId: 1,
    }));
    expect(scrollTop).toBe(200);
  });

  test('reports a thumb drag to the owner, which the scroller itself never sees', async () => {
    useUIStore.getState().setAlwaysShowScrollbars(true);
    let dragStarts = 0;
    await renderScrollbar({ onThumbDragStart: () => { dragStarts += 1; } });
    const thumb = host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="vertical"]');
    if (!thumb) throw new Error('OverlayScrollbar did not render its vertical thumb');

    thumb.setPointerCapture = () => {};
    thumb.releasePointerCapture = () => {};
    thumb.dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true, clientY: 0, pointerId: 1 }));
    expect(dragStarts).toBe(1);
    thumb.dispatchEvent(new window.PointerEvent('pointerup', { bubbles: true, clientY: 0, pointerId: 1 }));
  });

  test('keeps the minimum thumb size within a short track', async () => {
    useUIStore.getState().setAlwaysShowScrollbars(true);
    Object.defineProperty(scroller, 'clientHeight', {
      configurable: true,
      get: () => 40,
    });

    await renderScrollbar();

    const thumb = host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="vertical"]');
    expect(thumb?.style.height).toBe('24px');
  });

  test('applies visibility suppression without reconnecting the scrollbar', async () => {
    await renderScrollbar({ suppressVisibility: false });
    const scrollbar = host.querySelector<HTMLElement>('.overlay-scrollbar');
    if (!scrollbar) throw new Error('OverlayScrollbar did not render its container');

    scroller.dispatchEvent(new window.Event('scroll'));
    expect(scrollbar.dataset.visible).toBe('true');

    await renderScrollbar({ suppressVisibility: true });

    expect(scrollbar.dataset.visible).toBe('false');
  });

  test('shows user-intent-only scrollbars for user scrolling but not programmatic scrolling', async () => {
    await renderScrollbar({ userIntentOnly: true });
    const scrollbar = host.querySelector<HTMLElement>('.overlay-scrollbar');
    if (!scrollbar) throw new Error('OverlayScrollbar did not render its container');

    scroller.dispatchEvent(new window.Event('scroll'));
    expect(scrollbar.dataset.visible).toBe('false');

    scroller.dispatchEvent(new window.WheelEvent('wheel'));
    scroller.dispatchEvent(new window.Event('scroll'));
    expect(scrollbar.dataset.visible).toBe('true');
  });

  test('re-measures on hover so a horizontally overflowing container shows its horizontal thumb', async () => {
    await renderScrollbar({ disableHorizontal: false });
    const scrollbar = host.querySelector<HTMLElement>('.overlay-scrollbar');
    if (!scrollbar) throw new Error('OverlayScrollbar did not render its container');
    const horizontalThumb = host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="horizontal"]');
    if (!horizontalThumb) throw new Error('OverlayScrollbar did not render its horizontal thumb');

    // Horizontal overflow appears after mount without a resize, so the mount
    // measure saw no overflow and the thumb is hidden. The hover re-measure is
    // the only path that can reveal it now (no ResizeObserver is triggered here).
    expect(horizontalThumb.hidden).toBe(true);
    Object.defineProperty(scroller, 'scrollWidth', { configurable: true, get: () => 300 });

    scroller.dispatchEvent(new window.PointerEvent('pointerenter', { bubbles: false, pointerType: 'mouse' }));
    await flushFrames();

    expect(scrollbar.dataset.visible).toBe('true');
    expect(horizontalThumb.hidden).toBe(false);
    expect(horizontalThumb.style.width).not.toBe('');
  });

  test('keeps the horizontal thumb hidden on hover when there is no horizontal overflow', async () => {
    await renderScrollbar({ disableHorizontal: false });
    const horizontalThumb = host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="horizontal"]');
    if (!horizontalThumb) throw new Error('OverlayScrollbar did not render its horizontal thumb');

    expect(horizontalThumb.hidden).toBe(true);
    scroller.dispatchEvent(new window.PointerEvent('pointerenter', { bubbles: false, pointerType: 'mouse' }));
    await flushFrames();

    expect(horizontalThumb.hidden).toBe(true);
  });

  test('does not reveal the thumb on touch taps (pointerType guard)', async () => {
    await renderScrollbar();
    const scrollbar = host.querySelector<HTMLElement>('.overlay-scrollbar');
    if (!scrollbar) throw new Error('OverlayScrollbar did not render its container');

    scroller.dispatchEvent(new window.PointerEvent('pointerenter', { bubbles: false, pointerType: 'touch' }));
    await flushFrames();

    expect(scrollbar.dataset.visible).toBe('false');
  });

  test('keeps the thumb visible while the pointer crosses from container onto the thumb', async () => {
    await renderScrollbar({ hideDelayMs: 10 });
    const scrollbar = host.querySelector<HTMLElement>('.overlay-scrollbar');
    if (!scrollbar) throw new Error('OverlayScrollbar did not render its container');
    const thumb = host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="vertical"]');
    if (!thumb) throw new Error('OverlayScrollbar did not render its vertical thumb');

    // Enter the container: thumb reveals.
    scroller.dispatchEvent(new window.PointerEvent('pointerenter', { bubbles: false, pointerType: 'mouse' }));
    expect(scrollbar.dataset.visible).toBe('true');

    // Leave the container (pointer moves toward the sibling thumb): this arms
    // the hide timer. The thumb's pointerover fires after the container's
    // pointerleave, so the fire-time re-check must keep the thumb visible.
    scroller.dispatchEvent(new window.PointerEvent('pointerleave', { bubbles: false, pointerType: 'mouse' }));
    thumb.dispatchEvent(new window.PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    await flushFrames();
    await advance(30);

    expect(scrollbar.dataset.visible).toBe('true');
    thumb.dispatchEvent(new window.PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse' }));
    await advance(30);
    expect(scrollbar.dataset.visible).toBe('false');
  });

  test('refreshes the vertical thumb on hover after hidden programmatic scrolling', async () => {
    await renderScrollbar({ userIntentOnly: true });
    scroller.dispatchEvent(new window.PointerEvent('pointerenter', { pointerType: 'mouse' }));
    await flushFrames();
    scroller.dispatchEvent(new window.PointerEvent('pointerleave', { pointerType: 'mouse' }));
    await advance(2000);
    expect(host.querySelector<HTMLElement>('.overlay-scrollbar')?.dataset.visible).toBe('false');
    verticalLayoutReads = 0;
    TestResizeObserver.instances[0]?.trigger();
    scrollTop = 200;
    scroller.dispatchEvent(new window.Event('scroll'));
    await flushFrames();
    const thumb = host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="vertical"]');
    expect(thumb?.style.transform).toBe('translate3d(0, 8px, 0)');
    expect(verticalLayoutReads).toBe(0);
    horizontalLayoutReads = 0;

    scroller.dispatchEvent(new window.PointerEvent('pointerenter', { pointerType: 'mouse' }));
    await flushFrames();
    expect(host.querySelector<HTMLElement>('.overlay-scrollbar')?.dataset.visible).toBe('true');
    expect(thumb?.style.transform).toBe('translate3d(0, 34px, 0)');
    expect(horizontalLayoutReads).toBe(0);
  });

  test('keeps a hovered user-intent scrollbar visible and positioned during programmatic scrolling', async () => {
    await renderScrollbar({ userIntentOnly: true });
    scroller.dispatchEvent(new window.PointerEvent('pointerenter', { pointerType: 'mouse' }));
    await flushFrames();
    verticalLayoutReads = 0;
    horizontalLayoutReads = 0;
    scrollbarCommits = 0;

    scrollTop = 200;
    for (let i = 0; i < 100; i += 1) scroller.dispatchEvent(new window.Event('scroll'));
    await flushFrames();
    expect(host.querySelector<HTMLElement>('.overlay-scrollbar')?.dataset.visible).toBe('true');
    expect(host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="vertical"]')?.style.transform).toBe('translate3d(0, 34px, 0)');
    expect(verticalLayoutReads).toBe(0);
    expect(horizontalLayoutReads).toBe(0);
    expect(scrollbarCommits).toBe(0);
  });

  test('restores hover visibility and position when programmatic suppression ends', async () => {
    await renderScrollbar({ userIntentOnly: true, suppressVisibility: true });
    scroller.dispatchEvent(new window.PointerEvent('pointerenter', { pointerType: 'mouse' }));
    scrollTop = 200;
    scroller.dispatchEvent(new window.Event('scroll'));
    expect(host.querySelector<HTMLElement>('.overlay-scrollbar')?.dataset.visible).toBe('false');

    await renderScrollbar({ userIntentOnly: true, suppressVisibility: false });
    expect(host.querySelector<HTMLElement>('.overlay-scrollbar')?.dataset.visible).toBe('true');
    expect(host.querySelector<HTMLElement>('[data-overlay-scrollbar-thumb="vertical"]')?.style.transform).toBe('translate3d(0, 34px, 0)');
    expect(TestResizeObserver.instances).toHaveLength(1);

    await renderScrollbar({ userIntentOnly: true, suppressVisibility: true });
    expect(host.querySelector<HTMLElement>('.overlay-scrollbar')?.dataset.visible).toBe('false');
  });

  test('turning off always-visible retains hover until the mouse leaves', async () => {
    useUIStore.getState().setAlwaysShowScrollbars(true);
    await renderScrollbar({ hideDelayMs: 10 });
    scroller.dispatchEvent(new window.PointerEvent('pointerenter', { pointerType: 'mouse' }));
    await act(async () => useUIStore.getState().setAlwaysShowScrollbars(false));
    await flushFrames();
    await advance(30);
    expect(host.querySelector<HTMLElement>('.overlay-scrollbar')?.dataset.visible).toBe('true');

    scroller.dispatchEvent(new window.PointerEvent('pointerleave', { pointerType: 'mouse' }));
    await advance(30);
    expect(host.querySelector<HTMLElement>('.overlay-scrollbar')?.dataset.visible).toBe('false');
  });

  test('hides the thumb after the pointer leaves the container', async () => {
    await renderScrollbar({ hideDelayMs: 0 });
    const scrollbar = host.querySelector<HTMLElement>('.overlay-scrollbar');
    if (!scrollbar) throw new Error('OverlayScrollbar did not render its container');

    scroller.dispatchEvent(new window.PointerEvent('pointerenter', { bubbles: false, pointerType: 'mouse' }));
    expect(scrollbar.dataset.visible).toBe('true');

    scroller.dispatchEvent(new window.PointerEvent('pointerleave', { bubbles: false, pointerType: 'mouse' }));
    await flushFrames();

    await advance(0);
    await flushFrames();

    expect(scrollbar.dataset.visible).toBe('false');
  });

});
