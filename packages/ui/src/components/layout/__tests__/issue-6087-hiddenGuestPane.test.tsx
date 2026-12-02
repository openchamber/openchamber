/**
 * Regression coverage for https://github.com/openchamber/openchamber/issues/6087
 *
 * Switching between a docked extension and a built-in tab flashed one blank
 * frame on desktop: the inactive extension pane was hidden with
 * `display: none`, and Chromium treats a sandboxed cross-origin frame hidden
 * that way (or with `visibility: hidden`) as not shown, so the first frame
 * after switching back is the empty host surface. The inactive pane now stays
 * in the page at `opacity: 0`, inert and click-through.
 *
 * Whether Chromium keeps the frame composited is only observable in a real
 * desktop window (the PR's live run); this test pins what the pane renders:
 * the extension frame stays mounted and laid out, out of focus order and the
 * accessibility tree while hidden, and is the same frame once shown again.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';

const browser = new Window({ url: 'http://localhost' });
const descriptors = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries({
  window: browser, document: browser.document, navigator: browser.navigator,
  HTMLElement: browser.HTMLElement, Element: browser.Element, Node: browser.Node, Event: browser.Event,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  descriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { value, configurable: true });
}
const { createRoot } = await import('react-dom/client');
const { cn } = await import('@/lib/utils');
const { setZoneBody } = await import('../zoneHosts');
const { ZonePane } = await import('../ZonePane');
const { guestPaneVisibility } = await import('../guestPaneVisibility');

afterAll(async () => {
  await browser.happyDOM.close();
  for (const [name, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

// The plugin pane as ContextSurfacePanes renders it.
const ExtensionPane: React.FC<{ shown: boolean }> = ({ shown }) => {
  const visibility = guestPaneVisibility(shown);
  return (
    <ZonePane zone="right" isOpen interactive hidden={false} className={cn('absolute inset-0', visibility.className)} inert={visibility.inert}>
      <iframe title="Extension" data-testid="extension-frame" />
    </ZonePane>
  );
};

const mount = async (shown: boolean) => {
  const zoneBody = document.createElement('div');
  const container = document.createElement('div');
  document.body.append(zoneBody, container);
  setZoneBody('right', zoneBody);
  const root = createRoot(container);
  await act(async () => root.render(<ExtensionPane shown={shown} />));
  cleanup = () => {
    act(() => root.unmount());
    setZoneBody('right', null);
    zoneBody.remove();
    container.remove();
  };
  const frame = () => zoneBody.querySelector('iframe');
  const pane = () => frame()?.closest<HTMLElement>('.absolute') ?? null;
  return { root, frame, pane };
};

describe('issue #6087 hidden extension pane', () => {
  test('a hidden extension stays mounted and laid out, not display:none or visibility:hidden', async () => {
    const { frame, pane } = await mount(false);

    expect(frame()).not.toBeNull();
    const classes = pane()?.classList;
    expect(classes?.contains('hidden')).toBe(false);
    expect(classes?.contains('invisible')).toBe(false);
    expect(classes?.contains('opacity-0')).toBe(true);
  });

  test('a hidden extension takes no clicks, focus, or screen reader attention', async () => {
    const { pane } = await mount(false);

    expect(pane()?.classList.contains('pointer-events-none')).toBe(true);
    expect(pane()?.hasAttribute('inert')).toBe(true);
  });

  test('showing the extension again reveals the same frame, interactive', async () => {
    const { root, frame, pane } = await mount(false);
    const hiddenFrame = frame();

    await act(async () => root.render(<ExtensionPane shown />));

    expect(frame()).toBe(hiddenFrame);
    expect(pane()?.hasAttribute('inert')).toBe(false);
    expect(pane()?.classList.contains('opacity-0')).toBe(false);
    expect(pane()?.classList.contains('pointer-events-none')).toBe(false);
  });
});
