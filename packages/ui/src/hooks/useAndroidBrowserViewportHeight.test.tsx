import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

describe('Android browser toolbar clearance', () => {
  let dom: Window;
  let viewport: EventTarget;
  let sizes = { large: 1012.5, small: 864, maxInset: 37 };
  let browser: boolean;
  let portrait: boolean;
  let notify: () => void;
  let unmount: (() => Promise<void>) | undefined;

  beforeEach(() => {
    dom = new Window({ url: 'http://localhost/' });
    Object.assign(globalThis, {
      window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement,
      Event: dom.Event, EventTarget: dom.EventTarget, IS_REACT_ACT_ENVIRONMENT: true,
    });
    Object.defineProperty(dom.navigator, 'userAgent', { value: 'Android Chrome/159 Mobile', configurable: true });
    Object.defineProperties(dom.screen, { height: { value: 987 }, availHeight: { value: 885 } });
    viewport = Object.assign(new EventTarget(), { height: 864, scale: 1, offsetTop: 0 });
    Object.defineProperty(dom, 'visualViewport', { value: viewport });
    browser = true;
    portrait = true;
    sizes = { large: 1012.5, small: 864, maxInset: 37 };
    Object.defineProperty(dom, 'matchMedia', { value: (query: string) => ({
      get matches() {
        return query === '(display-mode: browser)' ? browser : query === '(orientation: portrait)' && portrait;
      },
    }) });
    // Supply the CSS viewport units and safe area that happy-dom cannot lay out.
    class LayoutObserver {
      private count = 0;
      constructor(callback: () => void) { notify = callback; }
      observe(el: HTMLElement) {
        const large = this.count++ === 0;
        Object.assign(el, { getBoundingClientRect: () => ({
          width: sizes.maxInset, height: large ? sizes.large : sizes.small,
        }) });
      }
      disconnect() { notify = () => {}; }
    }
    Object.assign(globalThis, { ResizeObserver: LayoutObserver });
  });

  afterEach(async () => {
    await unmount?.();
    dom.close();
  });

  const mount = async () => {
    const { createRoot } = await import('react-dom/client');
    const { useAndroidBrowserViewportHeight } = await import('./useAndroidBrowserViewportHeight');
    const Shell = () => {
      useAndroidBrowserViewportHeight();
      return <div className="oc-mobile-app-shell"><input /><textarea /></div>;
    };
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    unmount = async () => {
      await act(async () => root.unmount());
      unmount = undefined;
    };
    await act(async () => root.render(<Shell />));
    return container.querySelector<HTMLElement>('.oc-mobile-app-shell')!;
  };

  test('clears the toolbar even when the visual, small and dynamic heights agree', async () => {
    const shell = await mount();
    expect(shell.style.maxHeight).toBe('calc(100dvh - 90.5px)');
    sizes = { large: 512.4, small: 456.2, maxInset: 0 };
    notify();
    expect(shell.style.maxHeight).toBe('');
    sizes = { large: 922, small: 772, maxInset: 37 };
    notify();
    expect(shell.style.maxHeight).toBe('');
    sizes = { large: 1012.5, small: 864, maxInset: 37 };
    notify();
    expect(shell.style.maxHeight).toBe('calc(100dvh - 90.5px)');
    await unmount?.();
    expect(shell.style.maxHeight).toBe('');
    expect(document.body.childElementCount).toBe(1);
  });

  test('leaves normal geometry alone during Follow browser focus transfers', async () => {
    document.documentElement.setAttribute('data-oc-mobile-keyboard-mode', 'native');
    sizes.large = 922;
    const shell = await mount();
    shell.querySelector('input')!.focus();
    Object.assign(viewport, { height: 355 });
    viewport.dispatchEvent(new Event('resize'));
    shell.querySelector('textarea')!.focus();
    expect(shell.style.maxHeight).toBe('');
  });

  test('requires a credible screen bound and clears the cap when zoomed or rotated', async () => {
    sizes.maxInset = 0;
    const shell = await mount();
    expect(shell.style.maxHeight).toBe('');
    sizes.maxInset = 37;
    sizes.small = 940;
    notify();
    expect(shell.style.maxHeight).toBe('');
    sizes.small = 864;
    notify();
    expect(shell.style.maxHeight).toBe('calc(100dvh - 90.5px)');
    Object.assign(viewport, { scale: 1.5 });
    viewport.dispatchEvent(new Event('resize'));
    expect(shell.style.maxHeight).toBe('');
    Object.assign(viewport, { scale: 1 });
    portrait = false;
    window.dispatchEvent(new Event('resize'));
    expect(shell.style.maxHeight).toBe('');
  });

  test('skips installed apps and other browser platforms', async () => {
    browser = false;
    expect((await mount()).style.maxHeight).toBe('');
    await unmount?.();
    browser = true;
    Object.assign(dom, { Capacitor: { isNativePlatform: () => true } });
    expect((await mount()).style.maxHeight).toBe('');
    await unmount?.();
    Object.assign(dom, { Capacitor: undefined });
    Object.defineProperty(dom.navigator, 'userAgent', { value: 'iPhone Safari' });
    expect((await mount()).style.maxHeight).toBe('');
  });
});
