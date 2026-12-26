import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

const ROWS = 300;
const VIEWPORT_PX = 800;

test('a long comparison tree mounts the rows near its viewport and keeps the focused one', async () => {
  const dom = new Window({ url: 'http://localhost' });
  dom.happyDOM.setWindowSize({ width: 1280, height: VIEWPORT_PX });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver, customElements: dom.customElements,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }

  try {
    const { createRoot } = await import('react-dom/client');
    const { FileTree } = await import('./DiffFileNavigation');
    const { I18nProvider } = await import('@/lib/i18n');
    const files = Array.from({ length: ROWS }, (_, index) => ({
      path: `file-${String(index).padStart(4, '0')}.ts`, index: ' ', working_dir: 'M', insertions: 1, deletions: 0, isNew: false,
    }));
    const noop = () => {};
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(
      <I18nProvider><FileTree changedFiles={files} selectedFile={files[0].path} onSelectFile={noop} onToggleReviewed={noop} /></I18nProvider>,
    ));
    const list = host.querySelector('ul');
    const row = (index: number) => host.querySelector<HTMLElement>(`button[title="file-${String(index).padStart(4, '0')}.ts"]`);
    expect(row(0)).not.toBeNull();
    expect(list?.children.length).toBeLessThan(100);
    expect(row(ROWS - 1)).toBeNull();

    const focused = row(3);
    await act(async () => focused?.focus());
    const scroller = host.querySelector<HTMLElement>('.overlay-scrollbar-target');
    if (!scroller) throw new Error('the tree did not render');
    scroller.scrollTop = 6800;
    await act(async () => { scroller.dispatchEvent(new window.Event('scroll')); });
    expect(row(200)).not.toBeNull();
    expect(row(5)).toBeNull();
    expect(row(3)).toBe(focused);
    expect(document.activeElement).toBe(focused);
    await act(async () => root.unmount());
  } finally {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    await dom.happyDOM.close();
  }
});
