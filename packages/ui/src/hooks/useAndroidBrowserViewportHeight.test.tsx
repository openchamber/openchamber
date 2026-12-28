import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

const ANDROID_CHROME_UA = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Mobile Safari/537.36';
const IOS_SAFARI_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

class FakeVisualViewport {
  height = 710;
  offsetTop = 0;
  scale = 1;
  private listeners = new Map<string, Set<EventListener>>();

  addEventListener(type: string, listener: EventListener): void {
    const set = this.listeners.get(type) ?? new Set<EventListener>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: EventListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatchEvent(event: Event): boolean {
    for (const listener of this.listeners.get(event.type) ?? []) {
      listener(event);
    }
    return true;
  }
}

describe('useAndroidBrowserViewportHeight', () => {
  let dom: Window;
  let viewport: FakeVisualViewport;
  let frames: Map<number, FrameRequestCallback>;
  let nextFrame = 1;

  const setup = (options: {
    userAgent?: string;
    displayMode?: 'browser' | 'standalone' | 'fullscreen';
    capacitor?: boolean;
    hasVisualViewport?: boolean;
  } = {}) => {
    const {
      userAgent = ANDROID_CHROME_UA,
      displayMode = 'browser',
      capacitor = false,
      hasVisualViewport = true,
    } = options;

    dom = new Window({ url: 'http://localhost/' });
    viewport = new FakeVisualViewport();
    frames = new Map();
    nextFrame = 1;

    Object.defineProperty(dom.navigator, 'userAgent', { value: userAgent, configurable: true });
    Object.defineProperty(dom, 'matchMedia', {
      value: (query: string) => ({
        matches:
          (displayMode === 'standalone' && query === '(display-mode: standalone)')
          || (displayMode === 'fullscreen' && query === '(display-mode: fullscreen)'),
      }),
      configurable: true,
    });
    Object.defineProperty(dom, 'visualViewport', {
      value: hasVisualViewport ? viewport : undefined,
      configurable: true,
    });
    if (capacitor) {
      Object.assign(dom, { Capacitor: { isNativePlatform: () => true } });
    }
    Object.assign(dom, {
      requestAnimationFrame: (callback: FrameRequestCallback) => {
        const id = nextFrame++;
        frames.set(id, callback);
        return id;
      },
      cancelAnimationFrame: (id: number) => {
        frames.delete(id);
      },
    });
    Object.assign(globalThis, {
      window: dom,
      document: dom.document,
      navigator: dom.navigator,
      HTMLElement: dom.HTMLElement,
      Event: dom.Event,
      CustomEvent: dom.CustomEvent,
      requestAnimationFrame: dom.requestAnimationFrame,
      cancelAnimationFrame: dom.cancelAnimationFrame,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
  };

  const flushFrames = () => {
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach((callback) => callback(0));
  };

  const mountShell = async () => {
    const { createRoot } = await import('react-dom/client');
    const { useAndroidBrowserViewportHeight } = await import('./useAndroidBrowserViewportHeight');

    const Shell = () => {
      useAndroidBrowserViewportHeight();
      return (
        <div className="oc-mobile-app-shell">
          <input type="text" />
        </div>
      );
    };

    const container = document.createElement('div');
    container.id = 'root';
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<Shell />);
    });

    const shell = container.querySelector<HTMLDivElement>('.oc-mobile-app-shell');
    const input = container.querySelector<HTMLInputElement>('input');
    if (!shell || !input) throw new Error('shell did not mount');
    return {
      shell,
      input,
      unmount: () => act(async () => {
        root.unmount();
      }),
    };
  };

  beforeEach(() => {
    setup();
  });

  afterEach(() => {
    dom.close();
  });

  test('caps shell maxHeight on initial render and follows viewport and lifecycle changes', async () => {
    viewport.height = 710.8;
    const { shell, unmount } = await mountShell();

    expect(shell.style.maxHeight).toBe('710px');

    viewport.height = 796;
    viewport.dispatchEvent(new Event('resize'));
    expect(shell.style.maxHeight).toBe('796px');

    viewport.offsetTop = 120;
    viewport.height = 420;
    viewport.dispatchEvent(new Event('scroll'));
    expect(shell.style.maxHeight).toBe('540px');

    viewport.offsetTop = 0;
    viewport.height = 380;
    window.dispatchEvent(new Event('orientationchange'));
    viewport.height = 360;
    flushFrames();
    expect(shell.style.maxHeight).toBe('360px');

    viewport.height = 740;
    window.dispatchEvent(new Event('pageshow'));
    expect(shell.style.maxHeight).toBe('740px');

    viewport.height = 720;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(shell.style.maxHeight).toBe('720px');

    await unmount();
    expect(shell.style.maxHeight).toBe('');
  });

  test('pauses shell resizing while a keyboard is active in native keyboard mode and resumes on focusout', async () => {
    document.documentElement.setAttribute('data-oc-mobile-keyboard-mode', 'native');
    viewport.height = 710;
    const { shell, input, unmount } = await mountShell();
    expect(shell.style.maxHeight).toBe('710px');

    input.focus();
    viewport.height = 355;
    viewport.dispatchEvent(new Event('resize'));
    expect(shell.style.maxHeight).toBe('710px');

    input.blur();
    viewport.height = 720;
    document.dispatchEvent(new Event('focusout'));
    flushFrames();
    expect(shell.style.maxHeight).toBe('720px');

    await unmount();
  });

  test('releases maxHeight during pinch-zoom and ignores transient zero heights', async () => {
    viewport.height = 710;
    const { shell, unmount } = await mountShell();
    expect(shell.style.maxHeight).toBe('710px');

    viewport.height = 0;
    viewport.dispatchEvent(new Event('resize'));
    expect(shell.style.maxHeight).toBe('710px');

    viewport.height = 400;
    viewport.scale = 1.5;
    viewport.dispatchEvent(new Event('resize'));
    expect(shell.style.maxHeight).toBe('');

    viewport.height = 710;
    viewport.scale = 1;
    viewport.dispatchEvent(new Event('resize'));
    expect(shell.style.maxHeight).toBe('710px');

    await unmount();
  });

  test('leaves iOS Safari, installed PWAs, fullscreen mode, and Capacitor shells untouched', async () => {
    for (const options of [
      { userAgent: IOS_SAFARI_UA },
      { userAgent: ANDROID_CHROME_UA, displayMode: 'standalone' as const },
      { userAgent: ANDROID_CHROME_UA, displayMode: 'fullscreen' as const },
      { userAgent: ANDROID_CHROME_UA, capacitor: true },
      { userAgent: ANDROID_CHROME_UA, hasVisualViewport: false },
    ]) {
      dom.close();
      setup(options);
      const { shell, unmount } = await mountShell();
      expect(shell.style.maxHeight).toBe('');
      await unmount();
    }
  });
});
