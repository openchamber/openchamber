import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import { act } from 'react';
import { Window } from 'happy-dom';

const dom = new Window({ url: 'https://remote.example/' });
Object.assign(globalThis, {
  window: dom, document: dom.document, navigator: dom.navigator,
  Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement,
  Event: dom.Event, MouseEvent: dom.MouseEvent, IS_REACT_ACT_ENVIRONMENT: true,
  CustomEvent: dom.CustomEvent, PointerEvent: dom.PointerEvent, KeyboardEvent: dom.KeyboardEvent,
  MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
  localStorage: dom.localStorage,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  getComputedStyle: dom.getComputedStyle.bind(dom),
});
const scheduledChecks: Array<() => void> = [];
const realSetTimeout = dom.setTimeout.bind(dom);
let answer: () => Response;
const requests: string[] = [];
Object.assign(dom, {
  __OPENCHAMBER_ELECTRON__: { runtime: 'electron', invoke: async () => null },
  setTimeout: (run: () => void, delay?: number) => delay === 3000 ? scheduledChecks.push(run) : realSetTimeout(run, delay),
});
globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
  const url = new URL(input instanceof Request ? input.url : String(input), dom.location.origin);
  if (url.pathname !== '/api/openchamber/update-check') return Response.json({}, { status: 404 });
  requests.push(url.search);
  return answer();
}, { preconnect: () => undefined });

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { formatMessage, useI18nStore } = await import('@/lib/i18n/store');
const { DesktopInstanceMenu } = await import('./DesktopInstanceMenu');

const t = (key: Parameters<typeof formatMessage>[1], params?: Parameters<typeof formatMessage>[2]) =>
  formatMessage(useI18nStore.getState().dictionary, key, params);
const upToDate = t('header.services.remoteUpdate.upToDate');

const container = document.createElement('div');
document.body.append(container);
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  scheduledChecks.length = 0;
  requests.length = 0;
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); });
afterAll(() => dom.close());

const checkRemote = async (response: () => Response) => {
  answer = response;
  await act(async () => { root.render(<I18nProvider><DesktopInstanceMenu /></I18nProvider>); });
  await act(async () => { container.querySelector('button')?.click(); });
  await act(async () => { scheduledChecks.at(-1)?.(); });
  expect(requests).toEqual(['?appType=web&instanceMode=remote&reportUsage=false']);
};

test('a current remote machine reads as up to date', async () => {
  await checkRemote(() => Response.json({ available: false, currentVersion: '2.11.1' }));
  expect(document.body.textContent).toContain(upToDate);
});

test('the machine button names the local machine in the app language', async () => {
  const { dict: german } = await import('@/lib/i18n/messages/de');
  const { locale, dictionary } = useI18nStore.getState();
  Object.assign(dom, { __OPENCHAMBER_LOCAL_ORIGIN__: dom.location.origin });
  useI18nStore.setState({ locale: 'de', dictionary: german });
  try {
    await act(async () => { root.render(<I18nProvider><DesktopInstanceMenu /></I18nProvider>); });
    const button = container.querySelector('button');
    expect(button?.textContent).toContain('Lokal');
    expect(button?.getAttribute('aria-label')).toBe(t('header.services.openWithCurrent', { current: 'Lokal' }));
  } finally {
    Reflect.deleteProperty(dom, '__OPENCHAMBER_LOCAL_ORIGIN__');
    await act(async () => { useI18nStore.setState({ locale, dictionary }); });
  }
});

for (const [name, response, message] of [
  ['an error in a 200 answer', () => Response.json({ available: false, error: 'Unable to read the latest version from the npm registry (HTTP 503)' }), t('updateDialog.error.checkRegistry', { detail: 'HTTP 503' })],
  ['malformed JSON', () => new Response('<html>Sign in</html>'), t('updateDialog.error.checkInvalidAnswer')],
  ['an answer without a result', () => Response.json({}), t('updateDialog.error.checkInvalidAnswer')],
] as const) {
  test(`${name} shows the failure, never up to date`, async () => {
    await checkRemote(response);
    expect(document.body.textContent).toContain(message);
    expect(document.body.textContent).not.toContain(upToDate);
  });
}
