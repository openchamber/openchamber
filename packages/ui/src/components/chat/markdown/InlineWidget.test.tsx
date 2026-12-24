import { afterAll, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { GuestInlineWidget } from '@openchamber/sdk';
import type { GuestInlineWidgetClaim } from '@/lib/guests/inline-widgets';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, Event: browser.Event, CustomEvent: browser.CustomEvent, navigator: browser.navigator,
  KeyboardEvent: browser.KeyboardEvent, MouseEvent: browser.MouseEvent, localStorage: browser.localStorage, sessionStorage: browser.sessionStorage,
  HTMLElement: browser.HTMLElement, Element: browser.Element, Node: browser.Node, SVGElement: browser.SVGElement,
  MutationObserver: browser.MutationObserver, DOMParser: browser.DOMParser, IS_REACT_ACT_ENVIRONMENT: true,
});
const realFetch = globalThis.fetch;
globalThis.fetch = async (input) => (String(input instanceof Request ? input.url : input).includes('/inline-widgets/content')
  ? Response.json({ widget: { parts: [{ text: 'From the service' }] } })
  : Response.json([]));

const { InlineWidget } = await import('./InlineWidget');
const { TableRemeasure } = await import('./TableCellContent');
const { I18nProvider } = await import('@/lib/i18n');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
const { useInlineWidgetContentStore } = await import('@/lib/guests/inline-widget-content');
const serviceAnswered = () => new Promise<void>((resolve) => {
  const answered = () => [...useInlineWidgetContentStore.getState().content.values()].some((entry) => entry.state === 'ready');
  if (answered()) return resolve();
  const stop = useInlineWidgetContentStore.subscribe(() => {
    if (!answered()) return;
    stop();
    resolve();
  });
});
const host = document.createElement('div');
document.body.append(host);
const root = createRoot(host);
afterAll(async () => {
  await act(() => root.unmount());
  browser.happyDOM.abort();
  globalThis.fetch = realFetch;
});

const LINK = 'https://ci.example.com/runs/7';
const LOG = 'https://ci.example.com/logs/7';
const CARD = 'https://ci.example.com/card/7';

let remeasured = 0;
const remeasure = { drawn: new Map<string, string>(), remeasure: () => { remeasured += 1; } };

const draw = async (template: GuestInlineWidget, { link = null, content = false }: { link?: string | null; content?: boolean } = {}) => {
  const opened: string[] = [];
  const followed: string[] = [];
  const claim: GuestInlineWidgetClaim = {
    rule: { runtimeKey: getRuntimeKey(), installation: {}, guestId: 'ci', name: 'CiRun', args: ['id'], urls: null, template, content },
    args: { id: '7' }, values: { id: '7' }, link, label: '#7',
  };
  await act(() => root.render(<I18nProvider><TableRemeasure.Provider value={remeasure}>
    <InlineWidget
      claim={claim}
      openUrl={(url) => { opened.push(url); }}
      onOpenLink={(event) => { event.preventDefault(); followed.push(event.currentTarget.href); }}
    />
  </TableRemeasure.Provider></I18nProvider>));
  const press = async (selector: string, key: string) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    await act(() => { host.querySelector(selector)?.dispatchEvent(event); });
    return event.defaultPrevented;
  };
  const click = (selector: string, init: MouseEventInit = {}) => act(() => {
    host.querySelector(selector)?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
  });
  return { opened, followed, press, click };
};

test('Enter and Space on a widget without a link run its action, and other keys do not', async () => {
  const { opened, press } = await draw({ parts: [{ text: 'Build #{id}' }], action: { url: LINK } });
  expect(host.querySelector('[role="button"]')?.getAttribute('tabindex')).toBe('0');
  expect(await press('[role="button"]', 'a')).toBe(false);
  expect(opened).toEqual([]);
  expect(await press('[role="button"]', 'Enter')).toBe(true);
  expect(await press('[role="button"]', ' ')).toBe(true);
  expect(opened).toEqual([LINK, LINK]);
});

test('a linked widget keeps its link and its button apart, each reached and run by the keyboard', async () => {
  const { opened, followed, click, press } = await draw({
    parts: [{ text: 'Build #{id}' }, { button: { icon: 'refresh', title: 'Open the log', action: { url: LOG } } }],
    action: { url: CARD },
  }, { link: LINK });
  const link = host.querySelector('a');
  const button = host.querySelector('button');
  expect(link?.parentElement).toBe(button?.parentElement ?? null);
  expect(link?.getAttribute('href')).toBe(LINK);
  expect([link?.tabIndex, button?.tabIndex]).toEqual([0, 0]);

  // A browser turns Enter on a link, and Enter or Space on a button, into a click unless the key was handled.
  expect([await press('a', 'Enter'), await press('button', 'Enter'), await press('button', ' ')]).toEqual([false, false, false]);
  expect(opened).toEqual([]);
  await click('a');
  expect(opened).toEqual([CARD]);
  await click('button');
  expect(opened).toEqual([CARD, LOG]);
  expect(followed).toEqual([]);
});

test('a modified click on the link opens the link, not the action', async () => {
  const { opened, followed, click } = await draw({ parts: [{ text: 'Build #{id}' }], action: { url: CARD } }, { link: LINK });
  for (const key of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const) await click('a', { [key]: true });
  expect(opened).toEqual([]);
  expect(followed).toEqual([LINK, LINK, LINK, LINK]);
});

test('parts keep their order around a button, with one stop for the link', async () => {
  await draw({ parts: [{ text: 'Build' }, { button: { label: 'Log', title: 'Open the log', action: { url: LOG } } }, { badge: 'passed', tone: 'success' }] }, { link: LINK });
  expect(host.textContent).toBe('BuildLogpassed');
  expect(Array.from(host.querySelectorAll('a'), (link) => [link.href, link.tabIndex])).toEqual([[LINK, 0], [LINK, -1]]);
});

test('the link stays the same element when an answer moves the parts around it, so a card open on it stays anchored', async () => {
  const button = { button: { label: 'Log', title: 'Open the log', action: { url: LOG } } };
  await draw({ parts: [{ text: 'Build' }, button] }, { link: LINK });
  const link = host.querySelector('a');
  await draw({ parts: [button, { text: 'Build' }] }, { link: LINK });
  expect(host.textContent).toBe('LogBuild');
  expect(host.querySelector('a')).toBe(link);
});

test('a linked widget of buttons alone still shows its link', async () => {
  const { followed, click } = await draw({ parts: [{ button: { label: 'Log', title: 'Open the log', action: { url: LOG } } }] }, { link: LINK });
  expect(host.querySelector('a')?.textContent).toBe('#7');
  await click('a');
  expect(followed).toEqual([LINK]);
});

test('a widget that no longer asks a service draws its template, not the answer kept from before', async () => {
  const template = { parts: [{ text: 'From the template' }] };
  await draw(template, { content: true });
  await act(serviceAnswered);
  expect(host.textContent).toBe('From the service');
  await draw(template);
  expect(host.textContent).toBe('From the template');
});

test('a widget in a table asks for new column widths only when what it shows changed', async () => {
  await draw({ parts: [{ text: '#7' }] });
  remeasured = 0;
  await draw({ parts: [{ text: '#7' }] });
  expect(remeasured).toBe(0);
  await draw({ parts: [{ text: '#7' }, { badge: 'failing', tone: 'error' }, { text: 'Fix the login loop' }] });
  expect(remeasured).toBe(1);
});

test('a widget in a table that comes back with an answer the table never measured asks for new column widths', async () => {
  remeasure.drawn.clear();
  await draw({ parts: [{ text: '#7' }] });
  await act(() => root.render(null));
  remeasured = 0;
  await draw({ parts: [{ text: '#7' }, { text: 'Fix the login loop' }] });
  expect(remeasured).toBe(1);
  await act(() => root.render(null));
  await draw({ parts: [{ text: '#7' }, { text: 'Fix the login loop' }] });
  expect(remeasured).toBe(1);
});

test('a progress value over its maximum is announced as the maximum', async () => {
  await draw({ parts: [{ progress: { value: 9, max: 5 } }] });
  expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('5');
});
