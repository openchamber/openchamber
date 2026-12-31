import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

let I18nProvider: typeof import('@/lib/i18n').I18nProvider;
let ContextMenuItem: typeof import('./context-menu').ContextMenuItem;
let SortableTabsStrip: typeof import('./sortable-tabs-strip').SortableTabsStrip;

describe('tab strip wheel scrolling', () => {
  let dom: Window;
  let root: Root;
  let host: HTMLDivElement;
  let restoreGlobals: () => void;
  let selections: string[];
  let reorders: string[][];

  beforeEach(async () => {
    dom = new Window({ url: 'http://localhost' });
    const globals = {
      window: dom, document: dom.document, navigator: dom.navigator,
      Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement,
      MouseEvent: dom.MouseEvent, WheelEvent: dom.WheelEvent,
      Event: dom.Event, CustomEvent: dom.CustomEvent,
      KeyboardEvent: dom.KeyboardEvent, DOMRect: dom.DOMRect,
      MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
      getComputedStyle: dom.getComputedStyle.bind(dom),
      requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
      cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const previous = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
    for (const [name, value] of Object.entries(globals)) {
      Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    restoreGlobals = () => {
      for (const [name, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    };
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    selections = [];
    reorders = [];
    // Base UI reads the DOM globals when its modules load.
    ({ I18nProvider } = await import('@/lib/i18n'));
    ({ ContextMenuItem } = await import('./context-menu'));
    ({ SortableTabsStrip } = await import('./sortable-tabs-strip'));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    await dom.happyDOM.close();
    restoreGlobals();
  });

  const render = async (
    options: Pick<React.ComponentProps<typeof SortableTabsStrip>, 'scrollWithWheel' | 'layoutMode' | 'tabContextMenu' | 'onTabDragOut'> = { scrollWithWheel: true },
  ) => {
    await act(async () => root.render(
      <I18nProvider>
        <SortableTabsStrip
          items={[{ id: 'first', label: 'first.ts' }, { id: 'second', label: 'second.ts' }]}
          activeId="first"
          onSelect={(id) => selections.push(id)}
          onReorder={(active, over) => reorders.push([active, over])}
          {...options}
        />
      </I18nProvider>,
    ));
    const strip = host.querySelector<HTMLDivElement>('[role="tablist"]');
    if (!strip) throw new Error('Expected a tab strip');
    return strip;
  };

  const wheel = async (strip: HTMLDivElement, init: WheelEventInit) => {
    const tab = strip.querySelector('[role="tab"]');
    if (!tab) throw new Error('Expected a tab');
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
    // happy-dom's WheelEvent omits the mouse modifier fields.
    Object.defineProperties(event, {
      shiftKey: { value: init.shiftKey ?? false },
      ctrlKey: { value: init.ctrlKey ?? false },
      metaKey: { value: init.metaKey ?? false },
    });
    await act(async () => { tab.dispatchEvent(event); });
    return event;
  };

  test('scrolls in both directions from a tab without selecting or reordering files', async () => {
    const strip = await render();
    const event = await wheel(strip, { deltaY: 120 });
    expect(strip.scrollLeft).toBe(120);
    await wheel(strip, { deltaY: -40 });
    expect(strip.scrollLeft).toBe(80);
    expect(selections).toEqual([]);
    expect(reorders).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
  });

  test('converts line deltas and scrolls toward later tabs in RTL', async () => {
    host.dir = 'rtl';
    const strip = await render();
    await wheel(strip, { deltaY: 3, deltaMode: WheelEvent.DOM_DELTA_LINE });
    expect(strip.scrollLeft).toBe(-48);
    await wheel(strip, { deltaY: -1, deltaMode: WheelEvent.DOM_DELTA_LINE });
    expect(strip.scrollLeft).toBe(-32);
  });

  test('leaves horizontal gestures and modified wheels to the browser', async () => {
    const strip = await render();
    strip.scrollLeft = 100;
    for (const init of [
      { deltaX: 120, deltaY: 0 },
      { deltaX: 120, deltaY: 40 },
      { deltaX: 40, deltaY: 40 },
      { deltaY: 120, shiftKey: true },
      { deltaY: 120, ctrlKey: true },
      { deltaY: 120, metaKey: true },
    ]) {
      const event = await wheel(strip, init);
      expect(strip.scrollLeft).toBe(100);
      expect(event.defaultPrevented).toBe(false);
    }
  });

  test('keeps wheel mapping opt-in and disabled for fitted strips', async () => {
    for (const options of [{}, { scrollWithWheel: true, layoutMode: 'fit' as const }]) {
      const strip = await render(options);
      await wheel(strip, { deltaY: 120 });
      expect(strip.scrollLeft).toBe(0);
    }
  });

  test('does not scroll the strip from a portalled tab menu', async () => {
    const strip = await render({ scrollWithWheel: true, tabContextMenu: () => <ContextMenuItem>Menu item</ContextMenuItem> });
    const tab = strip.querySelector('[role="tab"]');
    if (!tab) throw new Error('Expected a tab');
    await act(async () => { tab.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, button: 2 })); });
    const menu = document.querySelector<HTMLElement>('[role="menu"]');
    if (!menu) throw new Error('Expected a tab menu');
    expect(strip.contains(menu)).toBe(false);
    await act(async () => { menu.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 120 })); });
    expect(strip.scrollLeft).toBe(0);
    expect(selections).toEqual([]);
  });

  test('cancels tab drag-out on window blur, unpressed mousemove, and Escape, and finishes on mouseup', async () => {
    const events: string[] = [];
    const strip = await render({
      scrollWithWheel: true,
      onTabDragOut: (id) => {
        events.push(`start:${id}`);
        return {
          finish: () => {
            events.push(`finish:${id}`);
            return true;
          },
          cancel: () => {
            events.push(`cancel:${id}`);
          },
        };
      },
    });
    const tab = strip.querySelector<HTMLElement>('[data-sortable-tab-id="first"] [role="tab"]');
    if (!tab) throw new Error('Expected first tab');

    const mouse = (type: string, clientX: number, clientY: number, buttons: number) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons, clientX, clientY });
      Object.defineProperty(event, 'buttons', { value: buttons });
      return event;
    };

    const startDrag = async () => {
      await act(async () => { tab.dispatchEvent(mouse('mousedown', 20, 20, 1)); });
      await act(async () => { document.dispatchEvent(mouse('mousemove', 20, 60, 1)); });
    };

    await startDrag();
    await act(async () => { window.dispatchEvent(new Event('blur')); });
    expect(events).toEqual(['start:first', 'cancel:first']);

    events.length = 0;
    await startDrag();
    await act(async () => { document.dispatchEvent(mouse('mousemove', 20, 80, 0)); });
    expect(events).toEqual(['start:first', 'cancel:first']);

    events.length = 0;
    await startDrag();
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })); });
    expect(events).toEqual(['start:first', 'cancel:first']);
    await act(async () => {
      document.dispatchEvent(mouse('mouseup', 20, 20, 0));
      tab.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(selections).toEqual([]);
    await act(async () => {
      tab.dispatchEvent(mouse('mousedown', 20, 20, 1));
      document.dispatchEvent(mouse('mouseup', 20, 20, 0));
      tab.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(selections).toEqual(['first']);

    events.length = 0;
    await startDrag();
    await act(async () => { document.dispatchEvent(mouse('mouseup', 20, 80, 0)); });
    expect(events).toEqual(['start:first', 'finish:first']);
    expect(reorders).toEqual([]);
  });

  test('keeps an inactive tab unselected when Escape repeats before the cancelled drag is released', async () => {
    const strip = await render();
    const tab = strip.querySelector<HTMLElement>('[data-sortable-tab-id="second"] [role="tab"]');
    if (!tab) throw new Error('Expected second tab');
    const mouse = async (target: EventTarget, type: string, clientY: number, buttons: number) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons, clientX: 20, clientY });
      Object.defineProperty(event, 'buttons', { value: buttons });
      await act(async () => { target.dispatchEvent(event); });
    };
    const press = async (key: string) => {
      await act(async () => { tab.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true })); });
    };
    const cancelHeldDrag = async () => {
      await mouse(tab, 'mousedown', 20, 1);
      await mouse(document, 'mousemove', 60, 1);
      await press('Escape');
      await press('Escape');
    };

    await cancelHeldDrag();
    await mouse(tab, 'mouseup', 20, 0);
    await mouse(tab, 'click', 20, 0);
    expect(selections).toEqual([]);

    await mouse(tab, 'mousedown', 20, 1);
    await mouse(tab, 'mouseup', 20, 0);
    await mouse(tab, 'click', 20, 0);
    expect(selections).toEqual(['second']);

    // A keyboard click arrives without a mouseup, here while the button is still held.
    selections.length = 0;
    await cancelHeldDrag();
    await press('Enter');
    await mouse(tab, 'click', 20, 1);
    expect(selections).toEqual(['second']);
    await mouse(tab, 'mouseup', 20, 0);
    await mouse(tab, 'click', 20, 0);
    expect(selections).toEqual(['second']);

    // The release produced no click, so the next keyboard activation must pass.
    selections.length = 0;
    await cancelHeldDrag();
    await mouse(document, 'mouseup', 60, 0);
    await press('Enter');
    await mouse(tab, 'click', 20, 0);
    expect(selections).toEqual(['second']);
    expect(reorders).toEqual([]);
  });
});
