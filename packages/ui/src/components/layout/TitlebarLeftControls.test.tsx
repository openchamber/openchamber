import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { panelFrameLoop } from '@/lib/motion/panelSpring';
import { useSidebarSpring } from '@/hooks/useSidebarSpring';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { I18nProvider } from '@/lib/i18n';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useUIStore } from '@/stores/useUIStore';
import { Sidebar } from './Sidebar';
import { TitlebarLeftControls } from './TitlebarLeftControls';

let browser: Window;
let root: Root;
const descriptors = new Map<string, PropertyDescriptor | undefined>();

const OVERLAY_SELECTOR = 'div.app-region-no-drag.absolute.inset-s-0.top-0';

beforeEach(() => {
  browser = new Window({ url: 'http://localhost' });
  for (const [key, value] of Object.entries({
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    Element: browser.Element,
    HTMLElement: browser.HTMLElement,
    InputEvent: browser.InputEvent,
    KeyboardEvent: browser.KeyboardEvent,
    PointerEvent: browser.PointerEvent,
    MouseEvent: browser.MouseEvent,
    ResizeObserver: browser.ResizeObserver,
    MutationObserver: browser.MutationObserver,
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    getComputedStyle: browser.getComputedStyle.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  await browser.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

async function renderControls(railWidth = 0) {
  await act(async () => root.render(
    <I18nProvider>
      <TooltipProvider>
        <TitlebarLeftControls railWidth={railWidth} />
      </TooltipProvider>
    </I18nProvider>,
  ));
}

describe('TitlebarLeftControls', () => {
  for (const width of [0, 48]) test(`a closing sidebar lands at the latest ${width}px rail width`, async () => {
    let frame: (dt: number) => boolean = () => false;
    const loop = spyOn(panelFrameLoop, 'add').mockImplementation((job) => { frame = job; return () => {}; });
    function Panel({ open, rail }: { open: boolean; rail: number }) {
      const sidebarRef = React.useRef<HTMLDivElement>(null);
      const asideRef = React.useRef<HTMLElement>(null);
      useSidebarSpring({ sidebarRef, asideRef, openWidth: 280, closedWidth: rail, isOpen: open,
        isMobile: false, isResizing: false, peeking: false, layoutAnimationMs: 180, onSettledClosed: () => {} });
      return <div ref={sidebarRef} data-left-sidebar=""><aside ref={asideRef} /></div>;
    }
    try {
      await act(async () => root.render(<Panel open rail={48 - width} />));
      await act(async () => root.render(<Panel open={false} rail={48 - width} />));
      expect(frame(0.016)).toBe(true);
      await act(async () => root.render(<Panel open={false} rail={width} />));
      for (let i = 0; i < 100 && frame(0.016); i++) { /* step until rest */ }
      expect(document.querySelector<HTMLElement>('[data-left-sidebar]')?.style.width).toBe(`${width}px`);
    } finally { loop.mockRestore(); }
  });
  test('uses the tab rail width only while the vertical sidebar is closed', async () => {
    useUIStore.getState().setSidebarOpen(false);
    await renderControls(48);
    const overlay = document.querySelector<HTMLElement>('[data-titlebar-left-controls]');
    expect(overlay?.style.width).toBe('48px');
    const inset = overlay?.style.paddingInlineStart;
    await act(async () => useUIStore.getState().setSidebarOpen(true));
    expect(overlay?.style.width).toBe('');
    expect(overlay?.style.paddingInlineStart).toBe(inset);
    await act(async () => useUIStore.getState().setSidebarOpen(false));
    await renderControls();
    expect(overlay?.style.width).toBe('');
  });

  test('caps the overlay to the sidebar width when the sidebar is open', async () => {
    useUIStore.getState().setSidebarOpen(true);
    await renderControls();

    const overlay = document.querySelector<HTMLElement>(OVERLAY_SELECTOR);
    expect(overlay).not.toBeNull();
    expect(overlay!.style.maxWidth).toBe('var(--oc-left-sidebar-width, 100%)');
  });

  test('is reachable by the attribute the sidebar drag writes to', async () => {
    useUIStore.getState().setSidebarOpen(true);
    await renderControls();

    // `Sidebar.applyLiveWidth` finds the overlay by this attribute during a
    // drag. A rename would leave the drag working and the overlay snapping
    // only at settle, with every test green.
    const overlay = document.querySelector<HTMLElement>('[data-titlebar-left-controls]');
    expect(overlay).not.toBeNull();
    expect(overlay).toBe(document.querySelector(OVERLAY_SELECTOR));
  });

  test('keeps its cap after a sidebar drag settles', async () => {
    useUIStore.getState().setSidebarOpen(true);
    useUIStore.getState().setSidebarWidth(300);
    await act(async () => root.render(
      <I18nProvider>
        <TooltipProvider>
          <TitlebarLeftControls />
          <Sidebar isOpen isMobile={false}>content</Sidebar>
        </TooltipProvider>
      </I18nProvider>,
    ));

    const overlay = document.querySelector<HTMLElement>(OVERLAY_SELECTOR);
    const handle = document.querySelector<HTMLElement>('[role="separator"]');
    expect(overlay).not.toBeNull();
    expect(handle).not.toBeNull();
    const pointer = (type: string, clientX: number) => new PointerEvent(type, { bubbles: true, pointerId: 1, clientX });
    await act(async () => { handle!.dispatchEvent(pointer('pointerdown', 100)); });
    await act(async () => { handle!.dispatchEvent(pointer('pointermove', 160)); });
    // During the drag the overlay carries the live width itself.
    expect(overlay!.style.getPropertyValue('--oc-left-sidebar-width')).toBe('360px');
    await act(async () => { handle!.dispatchEvent(pointer('pointerup', 160)); });

    // Settled: the root variable is the source again and the cap is intact.
    expect(overlay!.style.getPropertyValue('--oc-left-sidebar-width')).toBe('');
    expect(overlay!.style.maxWidth).toBe('var(--oc-left-sidebar-width, 100%)');
    expect(document.documentElement.style.getPropertyValue('--oc-left-sidebar-width')).toBe('360px');
  });

  test('drops the cap when the sidebar is closed', async () => {
    useUIStore.getState().setSidebarOpen(false);
    await renderControls();

    const overlay = document.querySelector<HTMLElement>(OVERLAY_SELECTOR);
    expect(overlay).not.toBeNull();
    expect(overlay!.style.maxWidth).toBe('');
  });

  for (const platform of ['linux', 'win32', undefined]) test(`sends no header height to a ${platform ?? 'unidentified'} shell`, async () => {
    const commands: string[] = [];
    Object.assign(browser, {
      __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
      __OPENCHAMBER_PLATFORM__: platform,
      __OPENCHAMBER_DESKTOP__: { invoke: async (command: string) => { commands.push(command); return null; } },
    });
    Object.defineProperty(browser.HTMLElement.prototype, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ height: 60, width: 100 }),
    });
    document.documentElement.style.setProperty('--oc-header-height', '60px');

    await renderControls();
    expect(commands).not.toContain('desktop_set_traffic_light_header_height');
  });

  test('publishes the measured header height to the desktop shell once per change', async () => {
    let height = 56;
    const observers = new Set<() => void>();
    const resize = () => observers.forEach((notify) => notify());
    const calls: Array<{ command: string; height?: number }> = [];
    Object.assign(browser, {
      __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
      __OPENCHAMBER_PLATFORM__: 'darwin',
      __OPENCHAMBER_DESKTOP__: {
        invoke: (command: string, args?: { height?: number }) => {
          if (command === 'desktop_set_traffic_light_header_height') {
            calls.push({ command, height: args?.height });
          }
          return Promise.resolve(null);
        },
      },
    });
    Object.defineProperty(globalThis, 'ResizeObserver', {
      value: class {
        constructor(callback: () => void) { observers.add(callback); }
        observe() {}
        disconnect() {}
      },
      configurable: true,
    });
    Object.defineProperty(browser.HTMLElement.prototype, 'getBoundingClientRect', {
      configurable: true,
      value: function (this: HTMLElement) {
        const measuredHeight = this.hasAttribute('data-titlebar-left-controls') ? height : 0;
        return { height: measuredHeight, width: 100, top: 0, left: 0, right: 100, bottom: measuredHeight, x: 0, y: 0, toJSON: () => ({}) };
      },
    });

    await renderControls();
    expect(calls).toEqual([]);

    document.documentElement.style.setProperty('--oc-header-height', '40px');
    height = 40;
    await act(async () => resize());
    expect(calls).toEqual([{ command: 'desktop_set_traffic_light_header_height', height: 40 }]);

    await act(async () => resize());
    expect(calls).toHaveLength(1);

    height = 60;
    await act(async () => resize());
    expect(calls).toEqual([
      { command: 'desktop_set_traffic_light_header_height', height: 40 },
      { command: 'desktop_set_traffic_light_header_height', height: 60 },
    ]);
  });

  for (const open of [true, false]) test(`New session is the same icon button with the sidebar ${open ? 'open' : 'closed'}`, async () => {
    useUIStore.getState().setSidebarOpen(open);
    await renderControls();

    const button = document.querySelector<HTMLButtonElement>('button[aria-label="New session"]');
    expect(button).not.toBeNull();
    expect(button!.textContent?.trim()).toBe('');
    expect(button!.classList.contains('shrink-0')).toBe(true);
    expect(button!.querySelector('use')?.getAttribute('href')).toBe('#oc-edit-box');
  });
});
