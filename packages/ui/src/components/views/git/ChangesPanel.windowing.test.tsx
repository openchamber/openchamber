import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

const ROWS = 300;
const VIEWPORT_PX = 800;

test('a long change list mounts the rows near its viewport and keeps the focused one with its neighbors', async () => {
  const dom = new Window({ url: 'http://localhost' });
  dom.happyDOM.setWindowSize({ width: 1280, height: VIEWPORT_PX });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }

  try {
    const { createRoot } = await import('react-dom/client');
    const { ChangesPanel } = await import('./ChangesPanel');
    const { I18nProvider } = await import('@/lib/i18n');
    const entries = Array.from({ length: ROWS }, (_, index) => ({
      path: `file-${String(index).padStart(4, '0')}.ts`, index: ' ', working_dir: 'M',
    }));
    const noop = () => {};
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(
      <I18nProvider><ChangesPanel
        groups={[{
          id: 'working', title: 'Changes', entries, statsScope: 'working', actionSymbol: '+', actionAllLabel: 'Stage all',
          getActionLabel: () => 'Stage', onActionFile: noop, onActionAll: noop, onViewDiff: noop, onRevertFile: noop,
        }]}
        diffStats={undefined}
        revertingPaths={new Set()}
        alwaysTree
      /></I18nProvider>,
    ));
    const list = host.querySelector('[role="list"]');
    const row = (index: number) => host.querySelector<HTMLElement>(`button[title="file-${String(index).padStart(4, '0')}.ts"]`);
    expect(list?.getAttribute('aria-label')).toBeTruthy();
    expect(row(0)).not.toBeNull();
    expect(list?.children.length).toBeLessThan(100);
    expect(row(ROWS - 1)).toBeNull();

    const focused = row(3);
    await act(async () => focused?.focus());
    const scroller = host.querySelector<HTMLElement>('.overlay-scrollbar-target');
    if (!scroller) throw new Error('the change list did not render');
    scroller.scrollTop = 6800;
    await act(async () => { scroller.dispatchEvent(new window.Event('scroll')); });
    expect(row(200)).not.toBeNull();
    expect(row(5)).toBeNull();
    expect(row(3)).toBe(focused);
    expect(row(1)).toBeNull();
    expect(row(2)).not.toBeNull();
    expect(row(4)).not.toBeNull();
    expect(document.activeElement).toBe(focused);

    const next = row(4);
    await act(async () => { focused?.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true, relatedTarget: next })); });
    expect(row(4)).toBe(next);
    await act(async () => { next?.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true })); });
    expect(row(4)).toBe(next);
    expect(row(5)).not.toBeNull();
    expect(row(2)).toBeNull();
    await act(async () => root.unmount());
  } finally {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    await dom.happyDOM.close();
  }
});
