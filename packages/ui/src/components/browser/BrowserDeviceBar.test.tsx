import { afterAll, expect, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';
import { FILL_VIEWPORT, type BrowserViewport } from '@/lib/browser/viewport';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
  Element: browser.Element, HTMLElement: browser.HTMLElement, Node: browser.Node, Event: browser.Event, KeyboardEvent: browser.KeyboardEvent,
  MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { BrowserDeviceBar } = await import('./BrowserDeviceBar');
const host = document.createElement('div');
document.body.append(host);
const root = createRoot(host);

afterAll(async () => {
  await act(async () => root.unmount());
  await browser.happyDOM.close();
});

test('a custom width is typed digit by digit and applied on Enter, and leaving a field untouched changes nothing', async () => {
  const changes: BrowserViewport[] = [];
  const Bar = () => {
    const [viewport, setViewport] = React.useState<BrowserViewport>(FILL_VIEWPORT);
    return (
      <I18nProvider>
        <BrowserDeviceBar
          viewport={viewport}
          onViewportChange={(next) => { changes.push(next); setViewport(next); }}
          colorScheme="system"
          onColorSchemeChange={() => {}}
          scale={1}
          panelSize={{ width: 800, height: 600 }}
        />
      </I18nProvider>
    );
  };
  await act(async () => root.render(<Bar />));
  const [width, height] = host.querySelectorAll<HTMLInputElement>('input[inputmode="numeric"]');
  const setValue = Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set;
  if (!setValue) throw new Error('Input value setter missing');
  const leave = (field: Element) => act(async () => { field.dispatchEvent(new Event('focusout', { bubbles: true })); });

  for (const typed of ['1', '12', '128', '1280']) {
    await act(async () => {
      setValue.call(width, typed);
      width.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(width.value).toBe(typed);
  }
  expect(changes).toEqual([]);
  await act(async () => { width.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
  expect(changes).toEqual([{ kind: 'custom', width: 1280, height: 600 }]);

  await leave(width);
  await leave(height);
  expect(changes).toHaveLength(1);
});
