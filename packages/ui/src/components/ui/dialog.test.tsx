import { afterEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';

const browser = new Window({ url: 'http://localhost/', width: 1280, height: 800 });
Object.assign(globalThis, {
  window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
  Node: browser.Node, Element: browser.Element, HTMLElement: browser.HTMLElement, Event: browser.Event,
  getComputedStyle: browser.getComputedStyle.bind(browser), matchMedia: browser.matchMedia.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
});
// React DOM reads the DOM when imported, so it goes in first.
const { createRoot } = await import('react-dom/client');
const { Dialog, DialogContent } = await import('./dialog');
const { OverlayContainerContext } = await import('./overlay-container');
const { KeepAlive } = await import('./KeepAlive');
const { I18nProvider } = await import('@/lib/i18n');

let reactRoot: Root | null = null;

const popupFor = async (fullWindow: boolean) => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  reactRoot = createRoot(container);
  await act(async () => reactRoot?.render(
    <I18nProvider>
      <Dialog open>
        <DialogContent fullWindow={fullWindow} aria-label="Window">Body</DialogContent>
      </Dialog>
    </I18nProvider>,
  ));
  return document.querySelector('[data-slot="dialog-content"]');
};

afterEach(async () => {
  await act(async () => reactRoot?.unmount());
  reactRoot = null;
  document.body.innerHTML = '';
});

describe('DialogContent', () => {
  test('a dialog takes the installed-app inset and window corners, and a full-window one leaves both out', async () => {
    const docked = await popupFor(false);
    expect(docked?.classList.contains('pwa-dialog-content')).toBe(true);
    expect(docked?.classList.contains('oc-window-corners')).toBe(true);
    await act(async () => reactRoot?.unmount());
    document.body.innerHTML = '';
    const full = await popupFor(true);
    expect(full?.classList.contains('pwa-dialog-content')).toBe(false);
    expect(full?.classList.contains('oc-window-corners')).toBe(false);
  });

  test('a dialog opened by a screen that provides itself as the overlay container renders inside that screen', async () => {
    // Issue 8217: the instance switcher opened in document.body, under the server unavailable screen that covers it.
    const screen = document.createElement('div');
    document.body.appendChild(screen);
    reactRoot = createRoot(document.body.appendChild(document.createElement('div')));
    await act(async () => reactRoot?.render(
      <I18nProvider>
        <OverlayContainerContext.Provider value={screen}>
          <Dialog open>
            <DialogContent aria-label="Window">Body</DialogContent>
          </Dialog>
        </OverlayContainerContext.Provider>
      </I18nProvider>,
    ));
    expect(screen.querySelector('[data-slot="dialog-content"]')).not.toBeNull();
    expect(screen.querySelector('[data-slot="dialog-overlay"]')).not.toBeNull();
  });

  test('a dialog open in a retained screen leaves the window with it, and is back as it was when the screen returns', async () => {
    // Issue 8370: a page opened full screen stayed over the next session, with Esc and its close button dead.
    reactRoot = createRoot(document.body.appendChild(document.createElement('div')));
    const show = (screen: string) => act(async () => reactRoot?.render(
      <I18nProvider>
        <KeepAlive cacheKey={screen} capacity={2}>
          <Dialog open={screen === 'page'}>
            <DialogContent aria-label="Window">Body</DialogContent>
          </Dialog>
        </KeepAlive>
      </I18nProvider>,
    ));
    const hidden = () => Boolean(popup?.closest('[hidden]'));
    await show('page');
    const popup = document.querySelector('[data-slot="dialog-content"]');
    expect(popup).not.toBeNull();
    expect(hidden()).toBe(false);

    await show('other');
    expect(hidden()).toBe(true);
    expect(document.querySelector('[data-slot="dialog-overlay"]')?.closest('[hidden]')).not.toBeNull();

    await show('page');
    expect(document.querySelector('[data-slot="dialog-content"]')).toBe(popup);
    expect(hidden()).toBe(false);
  });
});
